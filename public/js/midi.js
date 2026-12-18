"use strict";

/* ============================================================
   MIDIパーサー
   ============================================================ */
function parseMidi(buf, fileName){
  var bytes = new Uint8Array(buf);
  var pos = 0;
  function u32(){ var v=(bytes[pos]<<24)|(bytes[pos+1]<<16)|(bytes[pos+2]<<8)|bytes[pos+3]; pos+=4; return v>>>0; }
  function u16(){ var v=(bytes[pos]<<8)|bytes[pos+1]; pos+=2; return v; }
  function str(n){ var s=""; for(var i=0;i<n;i++) s+=String.fromCharCode(bytes[pos+i]); pos+=n; return s; }
  function vlq(end){
    var v=0, c;
    do{ if(pos>=end) throw new Error("ファイルが途中で終わっています"); c=bytes[pos++]; v=(v<<7)|(c&0x7f); }while(c&0x80);
    return v;
  }
  if(bytes.length<14 || str(4)!=="MThd") throw new Error("MIDIファイルではないようです（MThdヘッダーが見つかりません）");
  var hlen=u32(); var format=u16(); var ntrks=u16(); var division=u16();
  pos += hlen-6;
  var ppq=480, smpteSecPerTick=null;
  if(division & 0x8000){
    var fps = 256 - ((division>>8)&0xff), tpf = division & 0xff;
    if(fps===29) fps=29.97;
    smpteSecPerTick = 1/(fps*tpf);
  }else{
    ppq = division || 480;
  }

  var tracks=[], tempos=[], timeSigs=[], keySigs=[];
  for(var ti=0; ti<ntrks && pos<bytes.length; ti++){
    if(str(4)!=="MTrk"){ break; }
    var tlen=u32(), tend=Math.min(pos+tlen, bytes.length);
    var tick=0, running=0;
    var name="", instName="", programs={}, channels={};
    var active={}, notes=[];
    function noteOff(ch,pitch,t){
      var k=ch*128+pitch, q=active[k];
      if(q && q.length){
        var n=q.shift();
        n.endTick=t;
        if(n.endTick>n.startTick) notes.push(n);
      }
    }
    while(pos<tend){
      tick += vlq(tend);
      if(pos>=tend) break;
      var status=bytes[pos];
      if(status & 0x80){ pos++; running = (status<0xf0)?status:0; }
      else{
        if(!running) throw new Error("MIDIデータが壊れている可能性があります");
        status=running;
      }
      if(status===0xff){
        var type=bytes[pos++]; var len=vlq(tend);
        var data=bytes.subarray(pos,pos+len);
        if(type===0x03||type===0x04){
          var txt=""; try{ txt=new TextDecoder("utf-8").decode(data); }
          catch(e){ txt=Array.prototype.map.call(data,function(b){return String.fromCharCode(b);}).join(""); }
          txt=txt.replace(/\0.*$/,"").trim();
          if(type===0x03 && txt) name=txt;
          if(type===0x04 && txt) instName=txt;
        }
        else if(type===0x51 && len===3) tempos.push({tick:tick, us:(data[0]<<16)|(data[1]<<8)|data[2]});
        else if(type===0x58 && len>=2) timeSigs.push({tick:tick, num:data[0], den:Math.pow(2,data[1])});
        else if(type===0x59 && len>=2) keySigs.push({tick:tick, fifths:data[0]>127?data[0]-256:data[0], minor:data[1]===1});
        pos+=len; running=0;
      }else if(status===0xf0||status===0xf7){
        var slen=vlq(tend); pos+=slen; running=0;
      }else{
        var hi=status&0xf0, ch=status&0x0f;
        var d1=bytes[pos++], d2=(hi===0xc0||hi===0xd0)?0:bytes[pos++];
        channels[ch]=true;
        if(hi===0x90 && d2>0){
          var k=ch*128+d1;
          (active[k]=active[k]||[]).push({midi:d1, startTick:tick, endTick:tick, velocity:d2, channel:ch});
        }else if(hi===0x80 || (hi===0x90 && d2===0)){
          noteOff(ch,d1,tick);
        }else if(hi===0xc0){
          if(!(ch in programs)) programs[ch]=d1;
        }
      }
    }
    Object.keys(active).forEach(function(k){
      active[k].forEach(function(n){ n.endTick=Math.max(tick,n.startTick+ppq/4); notes.push(n); });
    });
    pos=tend;
    notes.sort(function(a,b){ return a.startTick-b.startTick || a.midi-b.midi; });
    var chList=Object.keys(channels).map(Number);
    var melodic=notes.filter(function(n){ return n.channel!==9; });
    var drumNotes=notes.length-melodic.length;
    tracks.push({
      name:name||instName||("トラック "+(ti+1)),
      instName:instName, channels:chList, programs:programs,
      notes:melodic, drumCount:drumNotes,
      isDrum: melodic.length===0 && drumNotes>0,
      guessedId: guessInstrument(name+" "+instName, programs, melodic)
    });
  }
  tempos.sort(function(a,b){return a.tick-b.tick;});
  timeSigs.sort(function(a,b){return a.tick-b.tick;});
  keySigs.sort(function(a,b){return a.tick-b.tick;});
  var bpm = tempos.length? Math.round(60000000/tempos[0].us) : 120;
  bpm=Math.max(20,Math.min(300,bpm));
  // tick → 拍（四分音符=1）
  tracks.forEach(function(tr){
    tr.notes.forEach(function(n){
      if(smpteSecPerTick){
        n.startBeat=n.startTick*smpteSecPerTick*bpm/60;
        n.endBeat=n.endTick*smpteSecPerTick*bpm/60;
      }else{
        n.startBeat=n.startTick/ppq;
        n.endBeat=n.endTick/ppq;
      }
      if(n.endBeat<=n.startBeat) n.endBeat=n.startBeat+0.25;
    });
  });
  return {
    name:fileName, format:format, bpm:bpm,
    timeSig: timeSigs.length? {num:timeSigs[0].num, den:timeSigs[0].den} : {num:4,den:4},
    key: keySigs.length? {fifths:keySigs[0].fifths, minor:keySigs[0].minor} : null,
    tracks:tracks
  };
}

function guessInstrument(label, programs, notes){
  var s=(label||"").toLowerCase();
  var rules=[
    [/baritone|バリトン/, "sax-baritone"],
    [/tenor.*sax|テナーサックス|テナー・サックス/, "sax-tenor"],
    [/alto.*sax|アルトサックス|アルト・サックス/, "sax-alto"],
    [/soprano.*sax|ソプラノサックス/, "sax-soprano"],
    [/sax|サックス/, "sax-alto"],
    [/clarinet.*\bin a\b|a管|クラリネット.*a/, "clarinet-a"],
    [/clarinet|クラリネット/, "clarinet-bb"],
    [/trumpet.*\bin c\b|c管|トランペット.*c/, "trumpet-c"],
    [/trumpet|cornet|トランペット|コルネット/, "trumpet-bb"],
    [/horn|ホルン/, "horn-f"],
    [/euphonium|ユーフォ/, "euphonium"],
    [/tuba|チューバ/, "tuba"],
    [/trombone|トロンボーン/, "trombone"],
    [/bassoon|fagott|ファゴット/, "bassoon"],
    [/oboe|オーボエ/, "oboe"],
    [/flute|piccolo|フルート|ピッコロ/, "flute"],
    [/viola|ヴィオラ|ビオラ/, "viola"],
    [/cello|violoncello|チェロ/, "cello"],
    [/violin|ヴァイオリン|バイオリン/, "violin"],
    [/guitar|ギター/, "guitar"],
    [/electric bass|e\.?bass|エレキベース|ベース/, "bass"],
    [/piano|ピアノ/, "piano"]
  ];
  for(var i=0;i<rules.length;i++) if(rules[i][0].test(s)) return rules[i][1];
  // プログラムチェンジから推測（音符のあるチャンネル優先）
  var prog=null;
  if(notes && notes.length && (notes[0].channel in programs)) prog=programs[notes[0].channel];
  else { var ks=Object.keys(programs); if(ks.length) prog=programs[ks[0]]; }
  if(prog===null || prog===undefined) return "piano";
  if(prog<=7) return "piano";
  if(prog>=24 && prog<=31) return "guitar";
  if(prog>=32 && prog<=39) return "bass";
  var map={40:"violin",41:"viola",42:"cello",43:"bass",44:"strings",45:"violin",46:"violin",
    56:"trumpet-bb",57:"trombone",58:"tuba",59:"trumpet-bb",60:"horn-f",61:"trumpet-bb",
    64:"sax-soprano",65:"sax-alto",66:"sax-tenor",67:"sax-baritone",
    68:"oboe",69:"oboe",70:"bassoon",71:"clarinet-bb",72:"flute",73:"flute",74:"flute",75:"flute",76:"flute",77:"flute",78:"flute",79:"flute"};
  return map[prog] || "piano";
}

/* ============================================================
   サンプル曲
   ============================================================ */
function makeSample(kind){
  var seq, name;
  if(kind==="scale"){
    // ハ長調スケール 上行→下行（各四分音符、最後は二分音符）
    seq=[[60,1],[62,1],[64,1],[65,1],[67,1],[69,1],[71,1],[72,1],
         [71,1],[69,1],[67,1],[65,1],[64,1],[62,1],[60,2]];
    name="サンプル：ハ長調スケール";
  }else{
    var C=60,D=62,E=64,F=65,G=67,A=69;
    seq=[[C,1],[C,1],[G,1],[G,1],[A,1],[A,1],[G,2],[F,1],[F,1],[E,1],[E,1],[D,1],[D,1],[C,2],
         [G,1],[G,1],[F,1],[F,1],[E,1],[E,1],[D,2],[G,1],[G,1],[F,1],[F,1],[E,1],[E,1],[D,2],
         [C,1],[C,1],[G,1],[G,1],[A,1],[A,1],[G,2],[F,1],[F,1],[E,1],[E,1],[D,1],[D,1],[C,2]];
    name="サンプル：きらきら星";
  }
  var beat=0, notes=seq.map(function(s){
    var n={midi:s[0], startBeat:beat, endBeat:beat+s[1], velocity:96, channel:0};
    beat+=s[1]; return n;
  });
  return {
    name:name, format:1, bpm:100, timeSig:{num:4,den:4},
    key:{fifths:0, minor:false},
    tracks:[{name:"ピアノ", instName:"Piano", channels:[0], programs:{0:0},
             notes:notes, drumCount:0, isDrum:false, guessedId:"piano"}]
  };
}

/* ============================================================
   MIDI書き出し
   ============================================================ */
function vlqBytes(v){
  var bytes=[v&0x7f]; v>>=7;
  while(v>0){ bytes.unshift((v&0x7f)|0x80); v>>=7; }
  return bytes;
}
function buildMidi(conv, mode){ // mode: "written" | "concert"
  var PPQ=480, song=state.song;
  var key=(mode==="written")?conv.dstKey:conv.concertKey;
  function chunk(type,data){
    var len=data.length;
    return Array.prototype.map.call(type,function(c){return c.charCodeAt(0);})
      .concat([(len>>24)&255,(len>>16)&255,(len>>8)&255,len&255],data);
  }
  function trackBytes(events){
    events.sort(function(a,b){return a.tick-b.tick||a.order-b.order;});
    var out=[], last=0;
    events.forEach(function(e){
      out=out.concat(vlqBytes(Math.max(0,e.tick-last)),e.bytes);
      last=e.tick;
    });
    out=out.concat(vlqBytes(0),[0xff,0x2f,0x00]);
    return chunk("MTrk",out);
  }
  var usPerBeat=Math.round(60000000/song.bpm);
  var conductor=trackBytes([
    {tick:0,order:0,bytes:[0xff,0x58,0x04,song.timeSig.num,Math.round(Math.log2(song.timeSig.den)),24,8]},
    {tick:0,order:1,bytes:[0xff,0x59,0x02,key.fifths&0xff,key.minor?1:0]},
    {tick:0,order:2,bytes:[0xff,0x51,0x03,(usPerBeat>>16)&255,(usPerBeat>>8)&255,usPerBeat&255]}
  ]);
  /* 段ごとに1トラック（チャンネルはドラムの9を避けて割り当て） */
  var staves=conv.staves&&conv.staves.length?conv.staves
    :[{label:null, clef:conv.dst.clef, notes:conv.notes}];
  function nameBytesOf(text){
    if(typeof TextEncoder!=="undefined")
      return Array.prototype.slice.call(new TextEncoder().encode(text));
    return Array.prototype.map.call(text,function(c){return c.charCodeAt(0)&0x7f;});
  }
  var trackChunks=[];
  staves.forEach(function(st,si){
    var ch=si<9?si:si+1;
    if(ch>15) ch=15;
    var nameText;
    if(staves.length===1)
      nameText=conv.dst.en+(mode==="written"?" (written pitch)":" (concert pitch)");
    else
      nameText=st.label||(conv.dst.name+" "+(si+1));
    var nameBytes=nameBytesOf(nameText);
    var events=[
      {tick:0,order:0,bytes:[0xff,0x03].concat(vlqBytes(nameBytes.length),nameBytes)},
      {tick:0,order:1,bytes:[0xc0|ch,conv.dst.gm]}
    ];
    st.notes.forEach(function(n){
      var pitch=(mode==="written")?n.writtenMidi:n.concertMidi;
      if(pitch<0||pitch>127) return;
      var on=Math.round(n.startBeat*PPQ);
      var off=Math.max(on+1,Math.round(n.endBeat*PPQ));
      events.push({tick:on,order:3,bytes:[0x90|ch,pitch,Math.max(1,Math.min(127,n.velocity))]});
      events.push({tick:off,order:2,bytes:[0x80|ch,pitch,0]});
    });
    trackChunks.push(trackBytes(events));
  });
  var nTracks=1+trackChunks.length;
  var header=chunk("MThd",[0,1,(nTracks>>8)&255,nTracks&255,(PPQ>>8)&255,PPQ&255]);
  var out=header.concat(conductor);
  trackChunks.forEach(function(tc){ out=out.concat(tc); });
  return new Uint8Array(out);
}
function downloadMidi(mode){
  var conv=state.converted;
  var data=buildMidi(conv,mode);
  var blob=new Blob([data],{type:"audio/midi"});
  var base=state.song.name.replace(/\.(mid|midi)$/i,"").replace(/[\\/:*?"<>|]/g,"_");
  var a=document.createElement("a");
  a.href=URL.createObjectURL(blob);
  a.download=base+"_"+conv.dst.id+"_"+mode+".mid";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function(){ URL.revokeObjectURL(a.href); },4000);
}
