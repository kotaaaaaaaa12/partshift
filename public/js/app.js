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
  state.song=song;
  state.keyOverride=null; $("keySel").value="auto";
  state.octaveShift=0; state.selectedMeasure=0;
  var idx=song.tracks.findIndex(function(t){return !t.isDrum && t.notes.length>0;});
  state.trackIdx=idx>=0?idx:0;
  if(song.tracks[state.trackIdx]) state.srcId=song.tracks[state.trackIdx].guessedId;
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
    var b=document.createElement("button");
    b.type="button"; b.className="track"+(i===state.trackIdx?" sel":"");
    var badge="";
    if(tr.isDrum) badge='<span class="badge drum">対象外</span>';
    else if(i===state.trackIdx) badge='<span class="badge">変換中</span>';
    b.innerHTML='<span class="tname">'+esc(tr.name)+"</span>"
      +'<span class="tmeta">'+(tr.isDrum?"ドラム "+tr.drumCount+"音":"音符 "+tr.notes.length+"音")
      +(!tr.isDrum&&tr.notes.length?" ・ 推測："+esc(INST[tr.guessedId].name):"")
      +"</span>"+badge;
    b.disabled=tr.isDrum||tr.notes.length===0;
    b.addEventListener("click",function(){
      stopPlayback();
      state.trackIdx=i;
      state.srcId=tr.guessedId;
      state.octaveShift=0; state.selectedMeasure=0;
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
    var suggest=null;
    [1,-1,2,-2].forEach(function(d){
      if(suggest!==null) return;
      if(conv.notes.every(function(n){
        var m=n.writtenMidi+d*12; return m>=conv.dst.low&&m<=conv.dst.high;
      })) suggest=d;
    });
    warn.innerHTML="<span><b>音域外 "+conv.outCount+"音</b></span>"
      +(suggest!==null
        ? '<button class="btn" type="button" id="octSuggest">'
          +(suggest>0?"+"+suggest:suggest)+"オクターブで収める</button>"
        : "");
    warn.classList.add("show");
    var sb=$("octSuggest");
    if(sb) sb.addEventListener("click",function(){
      state.octaveShift+=suggest; stopPlayback(); renderAll();
    });
  }else{
    warn.classList.remove("show"); warn.innerHTML="";
  }
  $("hintRange").innerHTML=conv.outCount>0?' ・ <span class="red">赤</span>=音域外':"";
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
  $("sampleScale").addEventListener("click",function(){ showError(""); loadSong(makeSample("scale")); });
  $("sampleTwinkle").addEventListener("click",function(){ showError(""); loadSong(makeSample("twinkle")); });

  $("srcSel").addEventListener("change",function(){ state.srcId=this.value; stopPlayback(); renderAll(); });
  $("dstSel").addEventListener("change",function(){ state.dstId=this.value; stopPlayback(); renderAll(); });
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
    if(playState) playState.family=(t==="dst"?state.converted.dst:state.converted.src).family;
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
    startPlayback(m,m+1);
  });

  $("dlWritten").addEventListener("click",function(){ downloadMidi("written"); });
  $("dlConcert").addEventListener("click",function(){ downloadMidi("concert"); });
  $("dlPdf").addEventListener("click",downloadPdf);

  var resizeTimer=null, lastW=0;
  window.addEventListener("resize",function(){
    clearTimeout(resizeTimer);
    resizeTimer=setTimeout(function(){
      var w=$("paper").clientWidth;
      if(Math.abs(w-lastW)>24){ lastW=w; if(state.converted) renderScore(); }
    },180);
  });

  loadSong(makeSample("scale"));
  lastW=$("paper").clientWidth;
}
document.addEventListener("DOMContentLoaded",init);
