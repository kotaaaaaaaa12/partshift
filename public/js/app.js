"use strict";

/* ============================================================
   UI
   ============================================================ */
function fillInstrumentSelect(sel){
  var groups={};
  INSTRUMENTS.forEach(function(i){ (groups[i.group]=groups[i.group]||[]).push(i); });
  Object.keys(groups).forEach(function(g){
    var og=document.createElement("optgroup"); og.label=g;
    groups[g].forEach(function(i){
      var o=document.createElement("option"); o.value=i.id; o.textContent=i.name;
      og.appendChild(o);
    });
    sel.appendChild(og);
  });
}
function fillKeySelect(){
  var sel=$("keySel");
  var auto=document.createElement("option");
  auto.value="auto"; auto.textContent="自動";
  sel.appendChild(auto);
  [false,true].forEach(function(minor){
    var og=document.createElement("optgroup");
    og.label=minor?"短調":"長調";
    for(var f=-7;f<=7;f++){
      var k=keyName(f,minor);
      var o=document.createElement("option");
      o.value=f+","+(minor?1:0);
      o.textContent=k.jp+(f>0?" ♯"+f:f<0?" ♭"+(-f):"");
      og.appendChild(o);
    }
    sel.appendChild(og);
  });
}
function instTitle(inst){
  return inst.name+"／"+CLEF_NAME[inst.clef]+"／音域 "
    +rangeName(inst.low)+"〜"+rangeName(inst.high)
    +(inst.note?"／"+inst.note:"");
}
function showError(msg){
  var e=$("errorBox");
  if(msg){
    e.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5 22 20H2z"/><path d="M12 10v4.5"/></svg>'+esc(msg);
    e.classList.add("show");
  }else{ e.textContent=""; e.classList.remove("show"); }
}

function loadSong(song){
  stopPlayback();
  document.body.classList.remove("no-song");
  state.song=song;
  state.keyOverride=null; $("keySel").value="auto";
  state.octaveShift=0; state.selectedMeasure=0; state.staffFilter=-1;
  state.staffInst={};
  var idx=song.tracks.findIndex(function(t){return !t.isDrum && t.notes.length>0;});
  if(idx<0) idx=0;
  /* 初期選択：最初のトラックと同じ推測楽器のトラックをまとめて含める
     （ピアノ右手＋左手など。吹奏楽の全パート入りなら同楽器だけ） */
  var guessed=song.tracks[idx]?song.tracks[idx].guessedId:null;
  state.includedTracks=song.tracks
    .map(function(t,i){return i;})
    .filter(function(i){
      var t=song.tracks[i];
      return !t.isDrum && t.notes.length>0 && t.guessedId===guessed;
    });
  if(!state.includedTracks.length) state.includedTracks=[idx];
  if(song.tracks[idx]) state.srcId=song.tracks[idx].guessedId;
  $("tempo").value=song.bpm;
  $("bpmVal").textContent="BPM "+song.bpm;
  var fn=$("fileName");
  fn.textContent=song.name;
  fn.title=song.name+"／BPM "+song.bpm+"／"+song.timeSig.num+"/"+song.timeSig.den
    +"／"+(song.key?keyName(song.key.fifths,song.key.minor).jp:"調号なし");
  renderAll();
}

function renderTracks(){
  var list=$("trackList"); list.innerHTML="";
  if(state.song.tracks.length<2) return;
  state.song.tracks.forEach(function(tr,i){
    var included=state.includedTracks.indexOf(i)>=0;
    var b=document.createElement("button");
    b.type="button"; b.className="track"+(included?" sel":"");
    b.setAttribute("aria-pressed",String(included));
    b.title=tr.isDrum?"ドラムは対象外":"タップで変換に含める／外す";
    var badge="";
    if(tr.isDrum) badge='<span class="badge drum">対象外</span>';
    else if(included) badge='<span class="badge">変換中</span>';
    b.innerHTML='<span class="tname">'+esc(tr.name)+"</span>"
      +'<span class="tmeta">'+(tr.isDrum?"ドラム "+tr.drumCount+"音":"音符 "+tr.notes.length+"音")
      +(!tr.isDrum&&tr.notes.length?" ・ 推測："+esc(INST[tr.guessedId].name):"")
      +"</span>"+badge;
    b.disabled=tr.isDrum||tr.notes.length===0;
    b.addEventListener("click",function(){
      var pos=state.includedTracks.indexOf(i);
      if(pos>=0){
        if(state.includedTracks.length<=1) return; // 最低1トラックは残す
        state.includedTracks.splice(pos,1);
      }else{
        state.includedTracks.push(i);
        state.includedTracks.sort(function(a,b2){return a-b2;});
      }
      stopPlayback();
      var first=state.song.tracks[state.includedTracks[0]];
      if(first) state.srcId=first.guessedId;
      state.octaveShift=0; state.selectedMeasure=0; state.staffFilter=-1;
      state.staffInst={};
      renderAll();
    });
    list.appendChild(b);
  });
}

function renderAll(){
  if(!state.song) return;
  renderTracks();
  $("srcSel").value=state.srcId; $("dstSel").value=state.dstId;
  $("srcSel").title=instTitle(INST[state.srcId]);
  $("dstSel").title=instTitle(INST[state.dstId]);
  var conv=computeConversion();
  state.converted=conv;
  /* 状態を一行で */
  var wp=28+conv.stepShift+state.octaveShift*7;
  var wm=60+conv.semiShift+state.octaveShift*12;
  var dstK=keyName(conv.dstKey.fifths,conv.dstKey.minor);
  $("status").innerHTML="ド4 → <b>"+esc(noteNameFromP(wp,wm))+"</b> ・ <b>"+esc(dstK.jp)
    +(conv.dstKey.fifths?" "+(conv.dstKey.fifths>0?"♯"+conv.dstKey.fifths:"♭"+(-conv.dstKey.fifths)):"")
    +"</b> ・ 全"+conv.measures+"小節 ・ "
    +(conv.outCount>0?'<span class="bad">音域外 '+conv.outCount+"音</span>":"音域外なし");
  $("octVal").textContent=state.octaveShift===0?"±0"
    :(state.octaveShift>0?"+"+state.octaveShift:String(state.octaveShift));
  /* 音域警告 */
  var warn=$("rangeWarn");
  if(conv.outCount>0){
    var lowCount=conv.notes.filter(function(n){
      var st=conv.staves[n.staffIdx||0];
      return n.writtenMidi<((st&&st.inst)||conv.dst).low;
    }).length;
    var dir=lowCount>=conv.outCount-lowCount?1:-1;
    warn.innerHTML="<span><b>音域外 "+conv.outCount+"音</b></span>"
      +'<button class="btn" type="button" id="octWhole" title="全部の音をオクターブ移動します">全体を'
      +(dir>0?"+1":"-1")+"オクターブ</button>";
    warn.classList.add("show");
    $("octWhole").addEventListener("click",function(){
      state.octaveShift+=dir; stopPlayback(); renderAll();
    });
  }else{
    warn.classList.remove("show"); warn.innerHTML="";
  }
  $("hintRange").innerHTML=conv.outCount>0?' ・ <span class="red">赤</span>=音域外':"";
  renderStaffSel(conv);
  conv.staves.forEach(function(st){
    preloadPreset((st.inst||conv.dst).gm);
  });
  renderScore();
}

/* ---------- イベント ---------- */
function init(){
  fillInstrumentSelect($("srcSel"));
  fillInstrumentSelect($("dstSel"));
  fillKeySelect();
  $("dstSel").value=state.dstId;

  var fileInput=$("fileInput");
  $("pickBtn").addEventListener("click",function(){ fileInput.click(); });
  $("emptyState").addEventListener("click",function(){ fileInput.click(); });
  fileInput.addEventListener("change",function(){
    if(fileInput.files.length) readFile(fileInput.files[0]);
    fileInput.value="";
  });
  var dragCount=0, veil=$("dropVeil");
  window.addEventListener("dragenter",function(e){
    e.preventDefault(); dragCount++; veil.classList.add("show");
  });
  window.addEventListener("dragover",function(e){ e.preventDefault(); });
  window.addEventListener("dragleave",function(){
    dragCount=Math.max(0,dragCount-1);
    if(!dragCount) veil.classList.remove("show");
  });
  window.addEventListener("drop",function(e){
    e.preventDefault(); dragCount=0; veil.classList.remove("show");
    var f=e.dataTransfer.files && e.dataTransfer.files[0];
    if(f) readFile(f);
  });
  function readFile(file){
    showError("");
    file.arrayBuffer().then(function(buf){
      try{
        var song=parseMidi(buf,file.name);
        if(!song.tracks.some(function(t){return !t.isDrum&&t.notes.length>0;})){
          showError("変換できるトラックがありません");
          return;
        }
        loadSong(song);
      }catch(err){
        showError("読み込めませんでした："+err.message);
      }
    }).catch(function(){ showError("読み込みに失敗しました"); });
  }

  $("srcSel").addEventListener("change",function(){ state.srcId=this.value; state.staffInst={}; stopPlayback(); renderAll(); });
  $("dstSel").addEventListener("change",function(){ state.dstId=this.value; state.staffInst={}; stopPlayback(); renderAll(); });
  $("modeConcert").addEventListener("click",function(){ setMode("concert"); });
  $("modeWritten").addEventListener("click",function(){ setMode("written"); });
  function setMode(m){
    state.mode=m;
    $("modeConcert").classList.toggle("on",m==="concert");
    $("modeWritten").classList.toggle("on",m==="written");
    stopPlayback(); renderAll();
  }
  $("keySel").addEventListener("change",function(){
    if(this.value==="auto") state.keyOverride=null;
    else{ var p=this.value.split(","); state.keyOverride={fifths:Number(p[0]),minor:p[1]==="1"}; }
    stopPlayback(); renderAll();
  });
  $("octDown").addEventListener("click",function(){
    if(state.octaveShift>-3){ state.octaveShift--; stopPlayback(); renderAll(); }
  });
  $("octUp").addEventListener("click",function(){
    if(state.octaveShift<3){ state.octaveShift++; stopPlayback(); renderAll(); }
  });

  $("playAll").addEventListener("click",function(){
    startPlayback(0,state.converted.measures);
  });
  $("stopBtn").addEventListener("click",function(){ stopPlayback(); });
  $("loopBtn").addEventListener("click",function(){
    state.loop=!state.loop;
    this.setAttribute("aria-pressed",String(state.loop));
    if(playState) playState.loop=state.loop;
  });
  $("metroBtn").addEventListener("click",function(){
    state.metronome=!state.metronome;
    this.setAttribute("aria-pressed",String(state.metronome));
  });
  $("timbreDst").addEventListener("click",function(){ setTimbre("dst"); });
  $("timbreSrc").addEventListener("click",function(){ setTimbre("src"); });
  function setTimbre(t){
    state.timbre=t;
    $("timbreDst").classList.toggle("on",t==="dst");
    $("timbreSrc").classList.toggle("on",t==="src");
    if(playState){
      var insts=playbackInsts();
      Promise.all(insts.map(function(i){ return loadPreset(i.gm); }))
        .then(function(presets){
          if(!playState) return;
          playState.presetMap={};
          insts.forEach(function(inst,i){
            playState.presetMap[inst.gm]=presets[i];
          });
          playState.notes.forEach(function(n){
            var inst=playbackInstOf(n);
            n._gm=inst.gm; n._family=inst.family;
          });
        });
    }
  }
  $("tempo").addEventListener("input",function(){
    $("bpmVal").textContent="BPM "+this.value;
  });
  $("tempo").addEventListener("change",function(){
    if(playState){
      var m=Math.max(playState.startMeasure,state.playingMeasure);
      startPlayback(m,playState.endMeasure);
    }
  });

  $("paper").addEventListener("click",function(e){
    var g=e.target.closest?e.target.closest("[data-measure]"):null;
    if(!g) return;
    var m=Number(g.getAttribute("data-measure"));
    state.selectedMeasure=m;
    updateMeasureHighlights();
    startPlayback(m,state.converted.measures);
  });

  /* ズーム／全画面 */
  var ZOOM_LEVELS=[0.5,0.75,1,1.25,1.5,2];
  function setZoom(z){
    state.zoom=z;
    $("zoomVal").textContent=Math.round(z*100)+"%";
    $("zoomOut").disabled=z<=ZOOM_LEVELS[0];
    $("zoomIn").disabled=z>=ZOOM_LEVELS[ZOOM_LEVELS.length-1];
    if(state.converted) renderScore();
  }
  $("zoomIn").addEventListener("click",function(){
    var next=ZOOM_LEVELS.filter(function(z){return z>state.zoom+1e-9;})[0];
    if(next) setZoom(next);
  });
  $("zoomOut").addEventListener("click",function(){
    var prev=ZOOM_LEVELS.filter(function(z){return z<state.zoom-1e-9;});
    if(prev.length) setZoom(prev[prev.length-1]);
  });
  $("fullscreenBtn").addEventListener("click",function(){
    var paper=$("paper");
    if(document.fullscreenElement){
      if(document.exitFullscreen) document.exitFullscreen();
    }else if(paper.requestFullscreen){
      paper.requestFullscreen();
    }
  });
  document.addEventListener("fullscreenchange",function(){
    if(state.converted) renderScore();
  });

  $("dlWritten").addEventListener("click",function(){ downloadMidi("written"); });
  $("dlConcert").addEventListener("click",function(){ downloadMidi("concert"); });
  $("dlPdf").addEventListener("click",downloadPdf);
  $("dlMusicXml").addEventListener("click",downloadMusicXml);
  $("dlWav").addEventListener("click",downloadWav);

  var resizeTimer=null, lastW=0;
  window.addEventListener("resize",function(){
    clearTimeout(resizeTimer);
    resizeTimer=setTimeout(function(){
      var w=$("paper").clientWidth;
      if(Math.abs(w-lastW)>24){ lastW=w; if(state.converted) renderScore(); }
    },180);
  });

  lastW=$("paper").clientWidth;
}
document.addEventListener("DOMContentLoaded",init);

/* パート選択（複数段のときだけ表示） */
function renderStaffSel(conv){
  var box=$("staffSel");
  if(!box) return;
  var staves=conv.staves||[];
  if(state.staffFilter>=staves.length) state.staffFilter=-1;
  box.innerHTML="";
  if(staves.length<2){ box.classList.remove("show"); return; }
  box.classList.add("show");
  var items=[{idx:-1,label:"全パート"}].concat(staves.map(function(st,i){
    return {idx:i, label:st.label||("パート"+(i+1))};
  }));
  items.forEach(function(it){
    var b=document.createElement("button");
    b.type="button";
    b.className="staff-chip"+(state.staffFilter===it.idx?" sel":"");
    b.setAttribute("aria-pressed",String(state.staffFilter===it.idx));
    b.title=it.idx<0?"全パートを表示・再生":"このパートだけ表示・再生・保存";
    b.textContent=it.label;
    b.addEventListener("click",function(){
      if(state.staffFilter===it.idx) return;
      state.staffFilter=it.idx;
      stopPlayback(); renderAll();
    });
    box.appendChild(b);
  });
  /* 選択中パートの楽器セレクト（大譜表では出さない） */
  if(state.staffFilter>=0 && !conv.grand && staves[state.staffFilter]){
    var wrap=document.createElement("label");
    wrap.className="staff-inst";
    wrap.textContent="楽器";
    var sel=document.createElement("select");
    sel.title="このパートの変換先楽器";
    sel.setAttribute("aria-label","このパートの変換先楽器");
    fillInstrumentSelect(sel);
    Array.prototype.forEach.call(sel.querySelectorAll("option"),
      function(o){
        if(INST[o.value] && INST[o.value].grand) o.remove();
      });
    var cur=staves[state.staffFilter].inst||conv.dst;
    sel.value=cur.id;
    sel.addEventListener("change",function(){
      state.staffInst[state.staffFilter]=sel.value;
      stopPlayback(); renderAll();
    });
    wrap.appendChild(sel);
    box.appendChild(wrap);
  }
}
