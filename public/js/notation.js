"use strict";

/* ============================================================
   楽譜描画（VexFlow）
   ============================================================ */
var CLEF_NAME={treble:"ト音記号", bass:"ヘ音記号", alto:"ハ音記号"};
var MAX_MEASURES_DRAWN=64;
var measureRects=[];

function quantize(b){ return Math.round(b*4)/4; }
function keySpec(fifths, minor){
  var t=tonicOf(fifths, minor);
  var acc=t.acc>0?"#".repeat(t.acc):t.acc<0?"b".repeat(-t.acc):"";
  return LETTER_EN[t.letter]+acc+(minor?"m":"");
}
function beatUnitOf(ts){
  if(ts.den===8 && ts.num%3===0 && ts.num>3) return 1.5;
  return 4/ts.den;
}
/* 音価を記譜できる単位に分解（拍・小節中央をまたぐ場合はタイ前提で分割） */
var DUR_TABLE=[[4,"w",0],[3,"h",1],[2,"h",0],[1.5,"q",1],[1,"q",0],
               [0.75,"8",1],[0.5,"8",0],[0.375,"16",1],[0.25,"16",0]];
function decomposeDur(dur, startOffset, bpm, beatUnit){
  var pieces=[], pos=startOffset, rem=Math.round(dur*1000)/1000, guard=0;
  while(rem>0.001 && guard++<32){
    var chosen=null;
    for(var i=0;i<DUR_TABLE.length;i++){
      var d=DUR_TABLE[i][0];
      if(d>rem+0.001) continue;
      var end=pos+d, ok=false;
      if(Math.abs(rem-bpm)<0.001 && pos<0.001) ok=true;                    // 小節いっぱい
      else if(end<=Math.ceil((pos+0.001)/beatUnit)*beatUnit+0.001) ok=true; // 拍の中で完結
      else if(d===3 && pos<0.001) ok=true;                                  // 付点二分（頭から）
      else if(d===2 && Math.abs(pos%2)<0.001) ok=true;                      // 二分（偶数拍から）
      else if(d===1.5 && Math.abs(pos%1.5)<0.001) ok=true;                  // 付点四分
      else if(d===1 && Math.abs(pos%1)<0.001) ok=true;                      // 四分（拍頭から）
      if(ok){ chosen=DUR_TABLE[i]; break; }
    }
    if(!chosen) chosen=[0.25,"16",0];
    pieces.push({beats:chosen[0], code:chosen[1], dots:chosen[2]});
    pos+=chosen[0]; rem=Math.round((rem-chosen[0])*1000)/1000;
  }
  return pieces;
}

/* 小節ごとの音符セグメント（小節をまたぐ音はタイで分割） */
function measureSegments(conv){
  var bpm=conv.beatsPerMeasure, segs=[];
  for(var m=0;m<conv.measures;m++) segs.push([]);
  conv.notes.forEach(function(n,idx){
    n._id=idx;
    var qs=quantize(n.startBeat);
    var qe=Math.max(qs+0.25, quantize(n.endBeat));
    var cur=qs, first=true;
    while(cur<qe-0.001){
      var mi=Math.floor(cur/bpm+1e-6);
      if(mi>=conv.measures) break;
      var segEnd=Math.min(qe,(mi+1)*bpm);
      segs[mi].push({
        note:n, offset:Math.round((cur-mi*bpm)*1000)/1000,
        end:Math.round((segEnd-mi*bpm)*1000)/1000,
        tieFromPrev:!first, tieToNext:segEnd<qe-0.001
      });
      first=false; cur=segEnd;
    }
  });
  return segs;
}

/* 小節の理想幅：音符の数＋段頭の音部記号・調号・拍子の分 */
function measureIdealWidth(mi, segs, conv, isSystemStart){
  var offs={}, notes=0;
  segs[mi].forEach(function(sg){ offs[sg.offset]=1; notes++; });
  var onsets=Math.max(1, Object.keys(offs).length);
  var content=Math.max(110, Math.min(420, 30+onsets*30+Math.max(0,notes-onsets)*6));
  var header=0;
  if(isSystemStart){
    header=38; /* 音部記号 */
    var f=Math.abs(conv.dstKey.fifths);
    if(f) header+=8+f*11; /* 調号 */
    if(mi===0) header+=34; /* 拍子 */
  }
  return header+content;
}
/* 幅に収まるよう小節を段に詰める。各段は横幅いっぱいに伸ばす（最後の段は伸ばしすぎない） */
function layoutSystems(start, count, width, segs, conv){
  var systems=[], cur=[], curW=0;
  for(var i=0;i<count;i++){
    var mi=start+i;
    var w=measureIdealWidth(mi, segs, conv, cur.length===0);
    if(cur.length && curW+w>width){
      systems.push(cur); cur=[]; curW=0;
      w=measureIdealWidth(mi, segs, conv, true);
    }
    cur.push({measure:mi, w:w}); curW+=w;
  }
  if(cur.length) systems.push(cur);
  systems.forEach(function(sys, si){
    var sum=sys.reduce(function(a,m){return a+m.w;},0);
    var factor=width/sum;
    if(si===systems.length-1 && systems.length>1) factor=Math.min(factor,1.35);
    var x=0;
    sys.forEach(function(m){ m.w*=factor; m.x=x; x+=m.w; });
  });
  return systems;
}

function renderScoreInto(container, opts){
  /* opts: width, startMeasure, count, systemH, scale */
  var conv=state.converted, song=state.song, VF=window.Vex && window.Vex.Flow;
  container.innerHTML="";
  if(!VF){
    container.innerHTML='<p class="more">楽譜を表示できませんでした</p>';
    return {rects:[], height:60};
  }
  var bpm=conv.beatsPerMeasure, beatUnit=beatUnitOf(song.timeSig);
  var segs=measureSegments(conv);
  var start=opts.startMeasure, count=opts.count;
  var scale=opts.scale||1;
  var layout=layoutSystems(start, count, opts.width, segs, conv);
  var systems=layout.length;
  var height=systems*opts.systemH+16;
  var renderer=new VF.Renderer(container, VF.Renderer.Backends.SVG);
  renderer.resize(opts.width*scale, height*scale);
  var ctx=renderer.getContext();
  if(scale!==1 && ctx.scale) ctx.scale(scale,scale);
  var rects=[], ties=[], prevPieceById={};
  var kacc=keyAccidentals(conv.dstKey.fifths);
  var restKey=conv.dst.clef==="bass"?"d/3":conv.dst.clef==="alto"?"c/4":"b/4";

  for(var s=0;s<systems;s++){
    var sys=layout[s], sysFirst=sys[0].measure;
    var staveY=8+s*opts.systemH;
    for(var k=0;k<sys.length;k++){
      var mi=sys[k].measure, x=sys[k].x, measureW=sys[k].w;
      var stave=new VF.Stave(x, staveY, measureW);
      if(mi===sysFirst){
        stave.addClef(conv.dst.clef);
        stave.addKeySignature(keySpec(conv.dstKey.fifths, conv.dstKey.minor));
        if(mi===0) stave.addTimeSignature(song.timeSig.num+"/"+song.timeSig.den);
      }
      if(mi===conv.measures-1 && VF.Barline) stave.setEndBarType(VF.Barline.type.END);
      stave.setContext(ctx).draw();
      rects.push({measure:mi, x:x, y:stave.getTopLineTopY()-16,
                  w:measureW, h:(stave.getBottomLineBottomY()-stave.getTopLineTopY())+34,
                  systemStart:mi===sysFirst});

      /* --- この小節の音符・休符 --- */
      var groups={}, order=[];
      segs[mi].forEach(function(sg){
        var k=String(sg.offset);
        if(!groups[k]){ groups[k]={offset:sg.offset, segs:[], end:0}; order.push(groups[k]); }
        groups[k].segs.push(sg);
        groups[k].end=Math.max(groups[k].end, sg.end);
      });
      order.sort(function(a,b){return a.offset-b.offset;});
      var seenAcc={}, items=[], beamables=[], cursor=0;

      function addRests(from,to){
        if(to-from<0.001) return;
        if(from<0.001 && Math.abs(to-bpm)<0.001){
          var wr=new VF.StaveNote({clef:conv.dst.clef, keys:[restKey], duration:"wr"});
          items.push(wr); return;
        }
        decomposeDur(to-from, from, bpm, beatUnit).forEach(function(p){
          var r=new VF.StaveNote({clef:conv.dst.clef, keys:[restKey], duration:p.code+"r"});
          if(p.dots && VF.Dot) VF.Dot.buildAndAttach([r],{all:true});
          items.push(r);
        });
      }

      order.forEach(function(g,gi){
        if(g.offset>cursor+0.001) addRests(cursor, Math.min(g.offset,bpm));
        var nextOffset=(gi+1<order.length)?order[gi+1].offset:bpm;
        var dur=Math.min(g.end, Math.max(nextOffset,g.offset+0.25))-g.offset;
        dur=Math.max(0.25, Math.round(dur*1000)/1000);
        var sorted=g.segs.slice().sort(function(a,b){return a.note.p-b.note.p;});
        var keys=sorted.map(function(sg){
          var n=sg.note;
          var acc=n.acc>0?"#".repeat(n.acc):n.acc<0?"b".repeat(-n.acc):"";
          return LETTER_EN[n.letter]+acc+"/"+n.octave;
        });
        var pieces=decomposeDur(dur, g.offset, bpm, beatUnit);
        var prevNote=null, prevSorted=null;
        pieces.forEach(function(p,pi){
          var note=new VF.StaveNote({clef:conv.dst.clef, keys:keys,
                                     duration:p.code, auto_stem:true});
          if(p.dots && VF.Dot) VF.Dot.buildAndAttach([note],{all:true});
          sorted.forEach(function(sg,ki){
            var n=sg.note, akey=n.letter+"_"+n.octave;
            if(pi===0 && !sg.tieFromPrev){
              var effective=(akey in seenAcc)?seenAcc[akey]:kacc[n.letter];
              if(n.acc!==effective){
                var sym=n.acc===0?"n":n.acc>0?"#".repeat(n.acc):"b".repeat(-n.acc);
                var mod=new VF.Accidental(sym);
                if(n.outOfRange) mod.setStyle({fillStyle:"#dc2626",strokeStyle:"#dc2626"});
                note.addModifier(mod, ki);
              }
            }
            seenAcc[akey]=n.acc;
            if(n.outOfRange && note.setKeyStyle)
              note.setKeyStyle(ki,{fillStyle:"#dc2626",strokeStyle:"#dc2626"});
          });
          /* タイ：分解した続き／前小節からの続き */
          if(prevNote){
            ties.push(new VF.StaveTie({first_note:prevNote, last_note:note,
              first_indexes:prevSorted.map(function(_,i){return i;}),
              last_indexes:sorted.map(function(_,i){return i;})}));
          }else{
            sorted.forEach(function(sg,ki){
              if(sg.tieFromPrev && prevPieceById[sg.note._id]){
                var prev=prevPieceById[sg.note._id];
                ties.push(new VF.StaveTie({first_note:prev.note, last_note:note,
                  first_indexes:[prev.index], last_indexes:[ki]}));
              }
            });
          }
          sorted.forEach(function(sg,ki){
            prevPieceById[sg.note._id]={note:note, index:ki};
          });
          items.push(note);
          if(p.code==="8"||p.code==="16") beamables.push(note);
          prevNote=note; prevSorted=sorted;
        });
        cursor=Math.max(cursor, g.offset+dur);
      });
      if(cursor<bpm-0.001) addRests(cursor,bpm);
      if(!items.length) addRests(0,bpm);

      var voice=new VF.Voice({numBeats:song.timeSig.num, beatValue:song.timeSig.den})
        .setStrict(false).addTickables(items);
      var justify=Math.max(40, stave.getNoteEndX()-stave.getNoteStartX()-8);
      new VF.Formatter().joinVoices([voice]).format([voice], justify);
      var beams=[];
      try{
        var groupFrac=(song.timeSig.den===8 && song.timeSig.num%3===0 && song.timeSig.num>3)
          ? new VF.Fraction(3,8) : new VF.Fraction(1,song.timeSig.den);
        beams=VF.Beam.generateBeams(beamables,{groups:[groupFrac]})||[];
      }catch(e){ beams=[]; }
      voice.draw(ctx, stave);
      beams.forEach(function(b){ b.setContext(ctx).draw(); });
    }
  }
  ties.forEach(function(t){ try{ t.setContext(ctx).draw(); }catch(e){} });

  /* 小節番号（段の頭） */
  var svg=container.querySelector("svg");
  if(svg){
    svg.setAttribute("role","img");
    svg.setAttribute("aria-label","変換後の楽譜");
    var NS="http://www.w3.org/2000/svg";
    rects.forEach(function(r){
      if(!r.systemStart) return;
      var t=document.createElementNS(NS,"text");
      t.setAttribute("x",(r.x+2)*scale); t.setAttribute("y",(r.y+10)*scale);
      t.setAttribute("font-size",String(11*scale)); t.setAttribute("fill","#8a8a8a");
      t.setAttribute("font-family","sans-serif");
      t.textContent=String(r.measure+1);
      svg.appendChild(t);
    });
  }
  return {rects:rects, height:height, systems:systems};
}

function renderScore(){
  var conv=state.converted, paper=$("paper"), score=$("score");
  var width=Math.max(280, paper.clientWidth-12);
  var drawn=Math.min(conv.measures, MAX_MEASURES_DRAWN);
  var res=renderScoreInto(score,{width:width, startMeasure:0, count:drawn,
                                 systemH:134});
  measureRects=res.rects;
  score.style.height=res.height+"px";
  /* 小節クリック領域 */
  res.rects.forEach(function(r){
    var b=document.createElement("button");
    b.type="button"; b.className="measure-hit";
    b.setAttribute("data-measure",r.measure);
    b.setAttribute("aria-label",(r.measure+1)+"小節目を再生");
    b.title=(r.measure+1)+"小節目を再生";
    b.style.left=r.x+"px"; b.style.top=r.y+"px";
    b.style.width=r.w+"px"; b.style.height=r.h+"px";
    score.appendChild(b);
  });
  var old=paper.querySelector(".more"); if(old) old.remove();
  if(conv.measures>drawn){
    var p=document.createElement("p"); p.className="more";
    p.textContent="表示は"+drawn+"小節まで（全"+conv.measures+"小節）";
    paper.appendChild(p);
  }
  updateMeasureHighlights();
}
function updateMeasureHighlights(){
  document.querySelectorAll(".measure-hit").forEach(function(el){
    var m=Number(el.getAttribute("data-measure"));
    el.classList.toggle("playing", m===state.playingMeasure);
    el.classList.toggle("sel", m!==state.playingMeasure && m===state.selectedMeasure);
  });
}
