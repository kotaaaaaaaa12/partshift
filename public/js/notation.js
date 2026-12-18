"use strict";

/* ============================================================
   楽譜描画（VexFlow）
   ============================================================ */
var CLEF_NAME={treble:"ト音記号", bass:"ヘ音記号", alto:"ハ音記号"};
var MAX_MEASURES_DRAWN=512;  // 性能保護の上限（通常は全小節描画）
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
function measureSegments(conv, notes){
  var bpm=conv.beatsPerMeasure, segs=[];
  for(var m=0;m<conv.measures;m++) segs.push([]);
  (notes||conv.notes).forEach(function(n,idx){
    if(n._id===undefined) n._id=idx;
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

/* 段ごとのセグメント（staffSegs[段][小節]） */
function staffSegments(conv){
  conv.notes.forEach(function(n,idx){ n._id=idx; });
  var staves=conv.staves&&conv.staves.length?conv.staves
    :[{label:null, clef:conv.dst.clef, notes:conv.notes}];
  return staves.map(function(st){ return measureSegments(conv, st.notes); });
}
/* 段ラベル用に左へ確保する幅（ラベルなしなら0） */
function scoreLabelWidth(conv){
  var staves=conv.staves||[];
  var maxW=0;
  staves.forEach(function(st){
    if(!st.label) return;
    var w=0;
    for(var i=0;i<st.label.length;i++)
      w+=st.label.charCodeAt(i)>0x2000?14:8;
    maxW=Math.max(maxW,w);
  });
  return maxW?Math.min(160, Math.ceil(maxW)+18):0;
}

/* 小節の理想幅：全段で最も音符が多い段に合わせる＋段頭の音部記号・調号・拍子の分
   staffSegs は段ごとのセグメント配列（単段の segs も可） */
function measureIdealWidth(mi, staffSegs, conv, isSystemStart){
  if(!Array.isArray(staffSegs[0]&&staffSegs[0][0])) staffSegs=[staffSegs];
  var content=84;
  staffSegs.forEach(function(segs,si){
    var stKey=(conv.staves&&conv.staves[si]&&conv.staves[si].dstKey)
      ||conv.dstKey;
    var kacc=keyAccidentals(stKey.fifths);
    var offs={}, notes=0, accs=0;
    (segs[mi]||[]).forEach(function(sg){
      offs[sg.offset]=1; notes++;
      if(sg.note.acc!==kacc[sg.note.letter]) accs++;
    });
    var onsets=Math.max(1, Object.keys(offs).length);
    content=Math.max(content,
      Math.min(560, 24+onsets*30+Math.max(0,notes-onsets)*6+accs*18));
  });
  var header=0;
  if(isSystemStart){
    header=36; /* 音部記号 */
    var f=Math.abs(conv.dstKey.fifths);
    if(conv.staves) conv.staves.forEach(function(st){
      if(st.dstKey) f=Math.max(f,Math.abs(st.dstKey.fifths));
    });
    if(f) header+=8+f*11; /* 調号 */
    if(mi===0) header+=32; /* 拍子 */
  }
  return header+content;
}
/* 1段3〜5小節で自動調整：音符が濃い段は小節数を減らす。
   小節幅は音符の濃さで配分し、段幅いっぱいに合わせる（最後の段は伸ばしすぎない） */
function layoutSystems(start, count, width, segs, conv){
  var systems=[], cur=[], curW=0;
  for(var i=0;i<count;i++){
    var mi=start+i;
    var w=measureIdealWidth(mi, segs, conv, cur.length===0);
    if(cur.length>=3 && (cur.length>=5 || curW+w>width*1.05)){
      systems.push(cur); cur=[]; curW=0;
      w=measureIdealWidth(mi, segs, conv, true);
    }
    cur.push({measure:mi, w:w}); curW+=w;
  }
  if(cur.length) systems.push(cur);
  systems.forEach(function(sys, si){
    var sum=sys.reduce(function(a,m){return a+m.w;},0);
    var isLast=si===systems.length-1 && systems.length>1;
    var factor=isLast?Math.min(width/sum,1.3):width/sum;
    var x=0;
    sys.forEach(function(m){ m.w*=factor; m.x=x; x+=m.w; });
  });
  return systems;
}

function renderScoreInto(container, opts){
  /* opts: width, startMeasure, count, systemH, scale */
  var conv=opts.conv||state.converted, song=state.song, VF=window.Vex && window.Vex.Flow;
  container.innerHTML="";
  if(!VF){
    container.innerHTML='<p class="more">楽譜を表示できませんでした</p>';
    return {rects:[], height:60};
  }
  var bpm=conv.beatsPerMeasure, beatUnit=beatUnitOf(song.timeSig);
  var staves=conv.staves&&conv.staves.length?conv.staves
    :[{label:null, clef:conv.dst.clef, notes:conv.notes}];
  var staffSegs=staffSegments(conv);
  var start=opts.startMeasure, count=opts.count;
  var scale=opts.scale||1;
  var labelW=scoreLabelWidth(conv);
  var layoutW=Math.max(160, opts.width-labelW-14); /* 右端の小節線が切れないよう余白 */
  var layout=layoutSystems(start, count, layoutW, staffSegs, conv);
  var systems=layout.length;
  var perStaffH=opts.systemH;               // 1段分の高さ
  var sysH=perStaffH*staves.length;         // 1システム（全段）の高さ
  var height=systems*sysH+16;
  var renderer=new VF.Renderer(container, VF.Renderer.Backends.SVG);
  renderer.resize(opts.width*scale, height*scale);
  var ctx=renderer.getContext();
  if(scale!==1 && ctx.scale) ctx.scale(scale,scale);
  var rects=[], ties=[], prevPieceById={}, currentSystem=0;
  var firstSystemStaves=[];

  /* 1段・1小節分の音符と休符を描く */
  function drawMeasureNotes(stave, clef, segsMi, staffIdx){
    var restKey=clef==="bass"?"d/3":clef==="alto"?"c/4":"b/4";
    var stKey=(staves[staffIdx]&&staves[staffIdx].dstKey)||conv.dstKey;
    var kacc=keyAccidentals(stKey.fifths);

      /* --- この小節の音符・休符 --- */
      var groups={}, order=[];
      segsMi.forEach(function(sg){
        var k=String(sg.offset);
        if(!groups[k]){ groups[k]={offset:sg.offset, segs:[], end:0}; order.push(groups[k]); }
        groups[k].segs.push(sg);
        groups[k].end=Math.max(groups[k].end, sg.end);
      });
      order.sort(function(a,b){return a.offset-b.offset;});
      var seenAcc={}, items=[], beamGroups=[], beamCur=[], cursor=0;
      function flushBeam(){ if(beamCur.length) beamGroups.push(beamCur); beamCur=[]; }

      function addRests(from,to){
        if(to-from<0.001) return;
        if(from<0.001 && Math.abs(to-bpm)<0.001){
          var wr=new VF.StaveNote({clef:clef, keys:[restKey], duration:"wr"});
          items.push(wr); return;
        }
        flushBeam();
        decomposeDur(to-from, from, bpm, beatUnit).forEach(function(p){
          var r=new VF.StaveNote({clef:clef, keys:[restKey], duration:p.code+"r"});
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
          var note=new VF.StaveNote({clef:clef, keys:keys,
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
          /* タイ：分解した続き／前小節からの続き。向きは音高で決める */
          var tieDir=(sorted[0] && sorted[0].note.writtenMidi>=(clef==="bass"?50:71))?1:-1;
          if(prevNote){
            var tie1=new VF.StaveTie({first_note:prevNote, last_note:note,
              first_indexes:prevSorted.map(function(_,i){return i;}),
              last_indexes:sorted.map(function(_,i){return i;})});
            if(tie1.setDirection) tie1.setDirection(tieDir);
            ties.push(tie1);
          }else{
            sorted.forEach(function(sg,ki){
              if(sg.tieFromPrev && prevPieceById[staffIdx+":"+sg.note._id]){
                var prev=prevPieceById[staffIdx+":"+sg.note._id];
                if(prev.sys!==currentSystem) return; /* 段をまたぐタイは描かない */
                var tie2=new VF.StaveTie({first_note:prev.note, last_note:note,
                  first_indexes:[prev.index], last_indexes:[ki]});
                if(tie2.setDirection) tie2.setDirection(tieDir);
                ties.push(tie2);
              }
            });
          }
          sorted.forEach(function(sg,ki){
            prevPieceById[staffIdx+":"+sg.note._id]={note:note, index:ki, sys:currentSystem};
          });
          items.push(note);
          if(p.code==="8"||p.code==="16") beamCur.push(note);
          else flushBeam();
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
        flushBeam();
        beamGroups.forEach(function(bg){
          beams=beams.concat(VF.Beam.generateBeams(bg,{groups:[groupFrac]})||[]);
        });
      }catch(e){ beams=[]; }
      voice.draw(ctx, stave);
      beams.forEach(function(b){ b.setContext(ctx).draw(); });
  }

  for(var s=0;s<systems;s++){
    currentSystem=s;
    var sys=layout[s], sysFirst=sys[0].measure;
    var sysFirstStaves=[];
    for(var k=0;k<sys.length;k++){
      var mi=sys[k].measure, x=labelW+sys[k].x, measureW=sys[k].w;
      var topStave=null, bottomStave=null;
      for(var staffIdx=0;staffIdx<staves.length;staffIdx++){
        var staveY=8+s*sysH+staffIdx*perStaffH;
        var stave=new VF.Stave(x, staveY, measureW);
        if(mi===sysFirst){
          stave.addClef(staves[staffIdx].clef);
          var sk=staves[staffIdx].dstKey||conv.dstKey;
          stave.addKeySignature(keySpec(sk.fifths, sk.minor));
          if(mi===0) stave.addTimeSignature(song.timeSig.num+"/"+song.timeSig.den);
        }
        if(VF.Barline) stave.setEndBarType(mi===conv.measures-1
          ? VF.Barline.type.END : VF.Barline.type.SINGLE);
        stave.setContext(ctx).draw();
        if(k===0) sysFirstStaves.push(stave);
        if(!topStave) topStave=stave;
        bottomStave=stave;
        drawMeasureNotes(stave, staves[staffIdx].clef,
                         staffSegs[staffIdx][mi]||[], staffIdx);
      }
      /* クリック／ハイライトは全段ぶんの高さ */
      rects.push({measure:mi, x:x, y:topStave.getTopLineTopY()-16,
                  w:measureW,
                  h:(bottomStave.getBottomLineBottomY()-topStave.getTopLineTopY())+34,
                  systemStart:mi===sysFirst});
    }
    if(s===0) firstSystemStaves=sysFirstStaves;
    /* 段を繋ぐ左の線（大譜表は波括弧も） */
    if(staves.length>1 && VF.StaveConnector){
      try{
        var top=sysFirstStaves[0], bottom=sysFirstStaves[sysFirstStaves.length-1];
        new VF.StaveConnector(top,bottom)
          .setType(VF.StaveConnector.type.SINGLE_LEFT)
          .setContext(ctx).draw();
        if(conv.grand){
          new VF.StaveConnector(top,bottom)
            .setType(VF.StaveConnector.type.BRACE)
            .setContext(ctx).draw();
        }
      }catch(e){}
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
      t.setAttribute("x",r.x*scale); t.setAttribute("y",(r.y-2)*scale);
      t.setAttribute("font-size",String(13*scale)); t.setAttribute("fill","#8a8a8a");
      t.setAttribute("font-family","sans-serif");
      t.textContent=String(r.measure+1);
      svg.appendChild(t);
    });
    /* 段ラベル（最初のシステムの左） */
    if(labelW>0){
      staves.forEach(function(st,staffIdx){
        if(!st.label || !firstSystemStaves[staffIdx]) return;
        var label=st.label;
        function estW(str){
          var w=0;
          for(var i=0;i<str.length;i++) w+=str.charCodeAt(i)>0x2000?14:8;
          return w;
        }
        while(label.length>2 && estW(label)>labelW-18)
          label=label.slice(0,-2)+"…";
        var lt=document.createElementNS(NS,"text");
        lt.setAttribute("x",(labelW-14)*scale);
        lt.setAttribute("y",(firstSystemStaves[staffIdx].getTopLineTopY()+30)*scale);
        lt.setAttribute("font-size",String(14*scale));
        lt.setAttribute("fill","#404040");
        lt.setAttribute("font-family","sans-serif");
        lt.setAttribute("text-anchor","end");
        lt.textContent=label;
        svg.appendChild(lt);
      });
    }
  }
  return {rects:rects, height:height, systems:systems};
}

/* 譜面ヘッダー（曲名／変換先と調）。PDFは独自ヘッダーを持つため重複しない */
function scoreTitleText(song){
  return (song&&song.name?song.name:"").replace(/\.(mid|midi)$/i,"");
}
function scoreSubtitleText(conv){
  var k=keyName(conv.dstKey.fifths, conv.dstKey.minor);
  return shortInstName(conv.dst)+" ・ "+k.jp
    +(conv.dstKey.fifths
      ? "（"+(conv.dstKey.fifths>0?"♯"+conv.dstKey.fifths:"♭"+(-conv.dstKey.fifths))+"）"
      : "");
}
function updateScoreHead(){
  var conv=state.converted;
  var pl=conv?partLabel(conv):null;
  if(!conv) return;
  var t=$("scoreTitle"), sub=$("scoreSub");
  if(t) t.textContent=scoreTitleText(state.song);
  if(sub){
    if(!pl && hasMixedInst(conv)){
      sub.textContent=conv.staves.map(function(st){return st.label;}).join(" ・ ");
    }else{
      sub.textContent=(pl?pl+" ・ ":"")+scoreSubtitleText(viewConv());
    }
  }
}
/* ズーム時の小節クリック領域（SVGの実寸に合わせる） */
function zoomRect(r, zoom){
  return {x:r.x*zoom, y:r.y*zoom, w:r.w*zoom, h:r.h*zoom};
}

/* 音符の濃さで縮小率を決める（濃い曲ほど小さく描いて詰まりを防ぐ） */
function densityFactor(conv){
  var staves=conv.staves?conv.staves.length:1;
  var perMeasure=conv.notes.length/Math.max(1,conv.measures)/staves;
  if(perMeasure>14) return 0.52;
  if(perMeasure>9) return 0.66;
  if(perMeasure>5) return 0.82;
  return 1;
}
function renderScore(){
  var conv=viewConv(), paper=$("paper"), score=$("score");
  var viewport=$("scoreViewport");
  var width=Math.max(280, (viewport?viewport.clientWidth:paper.clientWidth-12));
  var drawn=Math.min(conv.measures, MAX_MEASURES_DRAWN);
  var staffCount=conv.staves?conv.staves.length:1;
  var zoom=state.zoom||1;
  /* MuseScore風の比率：五線は小さめに、余白を広く */
  var baseScale=Math.min(0.95, Math.max(0.58, width/640))*0.62*densityFactor(conv);
  var effScale=baseScale*zoom;
  /* 段の縦ピッチは表示上およそ一定（単段64px・複数段52px/段） */
  var systemH=Math.round((staffCount>1?52:64)/effScale);
  updateScoreHead();
  var res=renderScoreInto(score,{width:width/baseScale, startMeasure:0, count:drawn,
                                 systemH:systemH, scale:effScale, conv:conv});
  measureRects=res.rects;
  score.style.width=(width*zoom)+"px";
  score.style.height=(res.height*effScale)+"px";
  /* 小節クリック領域 */
  res.rects.forEach(function(r){
    var z=zoomRect(r, effScale);
    var b=document.createElement("button");
    b.type="button"; b.className="measure-hit";
    b.setAttribute("data-measure",r.measure);
    b.setAttribute("aria-label",(r.measure+1)+"小節目を再生");
    b.title=(r.measure+1)+"小節目を再生";
    b.style.left=z.x+"px"; b.style.top=z.y+"px";
    b.style.width=z.w+"px"; b.style.height=z.h+"px";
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
