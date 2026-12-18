"use strict";

/* ============================================================
   MusicXML / WAV 書き出し
   ============================================================ */
function downloadBlob(blob, filename){
  var a=document.createElement("a");
  a.href=URL.createObjectURL(blob);
  a.download=filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function(){ URL.revokeObjectURL(a.href); },4000);
}
function exportBaseName(conv){
  var base=state.song.name.replace(/\.(mid|midi)$/i,"")
    .replace(/[\\/:*?"<>|]/g,"_");
  return base+"_"+conv.dst.id
    +(state.staffFilter>=0?"_part"+(state.staffFilter+1):"");
}

/* ---------- MusicXML ---------- */
function xmlEsc(s){
  return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;")
    .replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}
var MX_TYPE={w:"whole",h:"half",q:"quarter","8":"eighth","16":"16th"};
var MX_CLEF={treble:["G",2],bass:["F",4],alto:["C",3]};
var MX_DIVISIONS=8; /* 四分音符=8（付点16分=3まで整数） */

function buildMusicXml(conv){
  var song=state.song;
  var bpm=conv.beatsPerMeasure, beatUnit=beatUnitOf(song.timeSig);
  var staves=conv.staves&&conv.staves.length?conv.staves
    :[{label:null,clef:conv.dst.clef,notes:conv.notes,inst:conv.dst,
       dstKey:conv.dstKey}];
  var out=[];
  out.push('<?xml version="1.0" encoding="UTF-8"?>');
  out.push('<!DOCTYPE score-partwise PUBLIC '
    +'"-//Recordare//DTD MusicXML 3.1 Partwise//EN" '
    +'"http://www.musicxml.org/dtds/partwise.dtd">');
  out.push('<score-partwise version="3.1">');
  out.push('<work><work-title>'+xmlEsc(scoreTitleText(song))
    +'</work-title></work>');
  out.push('<identification><encoding><software>PartShift</software>'
    +'</encoding></identification>');
  out.push('<part-list>');
  staves.forEach(function(st,i){
    var inst=st.inst||conv.dst;
    var name=st.label||inst.name;
    out.push('<score-part id="P'+(i+1)+'">'
      +'<part-name>'+xmlEsc(name)+'</part-name>'
      +'<score-instrument id="P'+(i+1)+'-I1"><instrument-name>'
      +xmlEsc(inst.en)+'</instrument-name></score-instrument>'
      +'<midi-instrument id="P'+(i+1)+'-I1"><midi-channel>'
      +((i<9?i:i+1)+1)+'</midi-channel><midi-program>'
      +(inst.gm+1)+'</midi-program></midi-instrument>'
      +'</score-part>');
  });
  out.push('</part-list>');

  staves.forEach(function(st,si){
    var inst=st.inst||conv.dst;
    var stKey=st.dstKey||conv.dstKey;
    var kacc=keyAccidentals(stKey.fifths);
    var segs=measureSegments(conv, st.notes);
    out.push('<part id="P'+(si+1)+'">');
    for(var mi=0;mi<conv.measures;mi++){
      out.push('<measure number="'+(mi+1)+'">');
      if(mi===0){
        var clef=MX_CLEF[st.clef]||MX_CLEF.treble;
        var attr='<attributes><divisions>'+MX_DIVISIONS+'</divisions>'
          +'<key><fifths>'+stKey.fifths+'</fifths><mode>'
          +(stKey.minor?"minor":"major")+'</mode></key>'
          +'<time><beats>'+song.timeSig.num+'</beats><beat-type>'
          +song.timeSig.den+'</beat-type></time>'
          +'<clef><sign>'+clef[0]+'</sign><line>'+clef[1]+'</line></clef>';
        if(inst.semi!==0 || inst.steps!==0){
          if(inst.steps%7===0 && inst.semi%12===0){
            attr+='<transpose><diatonic>0</diatonic><chromatic>0</chromatic>'
              +'<octave-change>'+(inst.semi/12)+'</octave-change></transpose>';
          }else{
            attr+='<transpose><diatonic>'+inst.steps+'</diatonic>'
              +'<chromatic>'+inst.semi+'</chromatic></transpose>';
          }
        }
        attr+='</attributes>';
        out.push(attr);
        if(si===0){
          out.push('<direction placement="above"><direction-type>'
            +'<metronome><beat-unit>quarter</beat-unit><per-minute>'
            +song.bpm+'</per-minute></metronome></direction-type>'
            +'<sound tempo="'+song.bpm+'"/></direction>');
        }
      }
      /* 小節内の音符グループ（楽譜描画と同じ組み立て） */
      var groups={}, order=[];
      (segs[mi]||[]).forEach(function(sg){
        var k=String(sg.offset);
        if(!groups[k]){ groups[k]={offset:sg.offset,segs:[],end:0};
          order.push(groups[k]); }
        groups[k].segs.push(sg);
        groups[k].end=Math.max(groups[k].end,sg.end);
      });
      order.sort(function(a,b){return a.offset-b.offset;});
      var seenAcc={}, cursor=0;
      function restXml(from,to){
        if(to-from<0.001) return;
        if(from<0.001 && Math.abs(to-bpm)<0.001){
          out.push('<note><rest measure="yes"/><duration>'
            +Math.round(bpm*MX_DIVISIONS)+'</duration>'
            +'<type>whole</type></note>');
          return;
        }
        decomposeDur(to-from,from,bpm,beatUnit).forEach(function(p){
          out.push('<note><rest/><duration>'
            +Math.round(p.beats*MX_DIVISIONS)+'</duration><type>'
            +MX_TYPE[p.code]+'</type>'+(p.dots?"<dot/>":"")+'</note>');
        });
      }
      order.forEach(function(g,gi){
        if(g.offset>cursor+0.001) restXml(cursor,Math.min(g.offset,bpm));
        var nextOffset=(gi+1<order.length)?order[gi+1].offset:bpm;
        var dur=Math.min(g.end,Math.max(nextOffset,g.offset+0.25))-g.offset;
        dur=Math.max(0.25,Math.round(dur*1000)/1000);
        var sorted=g.segs.slice().sort(function(a,b){
          return a.note.p-b.note.p;
        });
        var pieces=decomposeDur(dur,g.offset,bpm,beatUnit);
        pieces.forEach(function(p,pi){
          sorted.forEach(function(sg,ki){
            var n=sg.note;
            var tieStop=(pi===0 && sg.tieFromPrev) || pi>0;
            var tieStart=pi<pieces.length-1
              || (pi===pieces.length-1 && sg.tieToNext);
            var x='<note>';
            if(ki>0) x+='<chord/>';
            x+='<pitch><step>'+LETTER_EN[n.letter]+'</step>';
            if(n.acc!==0) x+='<alter>'+n.acc+'</alter>';
            x+='<octave>'+n.octave+'</octave></pitch>';
            x+='<duration>'+Math.round(p.beats*MX_DIVISIONS)+'</duration>';
            if(tieStop) x+='<tie type="stop"/>';
            if(tieStart) x+='<tie type="start"/>';
            x+='<type>'+MX_TYPE[p.code]+'</type>';
            if(p.dots) x+='<dot/>';
            if(pi===0 && !sg.tieFromPrev){
              var akey=n.letter+"_"+n.octave;
              var effective=(akey in seenAcc)?seenAcc[akey]:kacc[n.letter];
              if(n.acc!==effective){
                x+='<accidental>'
                  +(n.acc===0?"natural":n.acc>0?"sharp":"flat")
                  +'</accidental>';
              }
              seenAcc[akey]=n.acc;
            }
            if(tieStop || tieStart){
              x+='<notations>';
              if(tieStop) x+='<tied type="stop"/>';
              if(tieStart) x+='<tied type="start"/>';
              x+='</notations>';
            }
            x+='</note>';
            out.push(x);
          });
        });
        cursor=Math.max(cursor,g.offset+dur);
      });
      if(cursor<bpm-0.001) restXml(cursor,bpm);
      if(!order.length && cursor<0.001) restXml(0,bpm);
      if(mi===conv.measures-1){
        out.push('<barline location="right"><bar-style>light-heavy'
          +'</bar-style></barline>');
      }
      out.push('</measure>');
    }
    out.push('</part>');
  });
  out.push('</score-partwise>');
  return out.join("\n");
}
function downloadMusicXml(){
  var conv=viewConv();
  try{
    var xml=buildMusicXml(conv);
    downloadBlob(new Blob([xml],
      {type:"application/vnd.recordare.musicxml+xml"}),
      exportBaseName(conv)+".musicxml");
  }catch(e){
    showError("MusicXMLを作成できませんでした");
  }
}

/* ---------- WAV ---------- */
var WAV_MAX_SEC=600; /* 10分上限 */
function encodeWav(buffer){
  var numCh=Math.min(2,buffer.numberOfChannels);
  var sampleRate=buffer.sampleRate;
  var len=buffer.length;
  var bytes=44+len*numCh*2;
  var ab=new ArrayBuffer(bytes);
  var v=new DataView(ab);
  function wstr(off,s){
    for(var i=0;i<s.length;i++) v.setUint8(off+i,s.charCodeAt(i));
  }
  wstr(0,"RIFF"); v.setUint32(4,bytes-8,true); wstr(8,"WAVE");
  wstr(12,"fmt "); v.setUint32(16,16,true);
  v.setUint16(20,1,true); v.setUint16(22,numCh,true);
  v.setUint32(24,sampleRate,true);
  v.setUint32(28,sampleRate*numCh*2,true);
  v.setUint16(32,numCh*2,true); v.setUint16(34,16,true);
  wstr(36,"data"); v.setUint32(40,len*numCh*2,true);
  var chans=[];
  for(var c=0;c<numCh;c++) chans.push(buffer.getChannelData(c));
  var off=44;
  for(var i=0;i<len;i++){
    for(var c2=0;c2<numCh;c2++){
      var s=Math.max(-1,Math.min(1,chans[c2][i]));
      v.setInt16(off, s<0?s*0x8000:s*0x7fff, true);
      off+=2;
    }
  }
  return new Blob([ab],{type:"audio/wav"});
}
function downloadWav(){
  var conv=viewConv(), btn=$("dlWav");
  var bpmVal=Number($("tempo").value)||state.song.bpm;
  var secPerBeat=60/bpmVal;
  var totalBeats=conv.measures*conv.beatsPerMeasure;
  var duration=totalBeats*secPerBeat+1.5;
  if(duration>WAV_MAX_SEC){
    showError("長すぎるためWAVを作成できません（上限10分）");
    return;
  }
  var origHtml=btn.innerHTML;
  btn.disabled=true; btn.textContent="作成中…";
  showError("");
  var insts=playbackInsts();
  resumeAudio().then(function(){
    return Promise.all(insts.map(function(i){ return loadPreset(i.gm); }));
  }).then(function(presets){
    var presetMap={};
    insts.forEach(function(inst,i){ presetMap[inst.gm]=presets[i]; });
    var sampleRate=44100;
    var offline=new OfflineAudioContext(2,
      Math.ceil(duration*sampleRate), sampleRate);
    var master=offline.createGain(); master.gain.value=0.9;
    var comp=offline.createDynamicsCompressor();
    master.connect(comp); comp.connect(offline.destination);
    var notes=prepareNotes(0,totalBeats);
    notes.forEach(function(n){
      var when=n.startBeat*secPerBeat+0.05;
      var durSec=Math.max((Math.min(n.endBeat,totalBeats)-n.startBeat)
        *secPerBeat,0.07);
      var preset=presetMap[n._gm];
      var done=false;
      if(preset && sfPlayer){
        try{
          sfPlayer.queueWaveTable(offline,master,preset,when,
            n.concertMidi,durSec+0.04,0.25+0.75*(n.velocity/127));
          done=true;
        }catch(e){ done=false; }
      }
      if(!done){
        playVoice(master,n.concertMidi,when,durSec,n.velocity,
          n._family,offline);
      }
    });
    return offline.startRendering();
  }).then(function(buffer){
    downloadBlob(encodeWav(buffer), exportBaseName(conv)+".wav");
  }).catch(function(){
    showError("WAVを作成できませんでした");
  }).then(function(){
    btn.disabled=false; btn.innerHTML=origHtml;
  });
}
