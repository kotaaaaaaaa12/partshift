"use strict";

/* ============================================================
   再生（Web Audioシンセ）
   ============================================================ */
var audioCtx=null, playState=null, playToken=0;
state.playingMeasure=-1;

function ensureAudio(){
  if(!audioCtx || audioCtx.state==="closed"){
    var AC=window.AudioContext||window.webkitAudioContext;
    audioCtx=new AC();
  }
  return audioCtx;
}
/* iOS等で suspended / interrupted のまま鳴らない対策：再開を待ってから鳴らす */
function resumeAudio(){
  ensureAudio();
  if(audioCtx.state==="running") return Promise.resolve(audioCtx);
  return audioCtx.resume().then(function(){ return audioCtx; })
    .catch(function(){ return audioCtx; });
}
/* 最初のタップで音声を解錠しておく */
window.addEventListener("pointerdown",function unlock(){
  resumeAudio();
},{once:true});
document.addEventListener("visibilitychange",function(){
  if(!document.hidden && playState) resumeAudio();
});

/* ---------- SoundFont（FluidR3 GM）音色 ----------
   楽器ごとに必要なファイルだけCDNから読み込む。失敗時はシンセ音にフォールバック */
var sfPlayer=null, sfCache={}, sfLoading={};
function loadScriptOnce(src){
  if(sfLoading[src]) return sfLoading[src];
  sfLoading[src]=new Promise(function(resolve,reject){
    var el=document.createElement("script");
    el.src=src; el.onload=resolve; el.onerror=reject;
    document.head.appendChild(el);
  });
  return sfLoading[src];
}
function preloadPreset(gm){
  var code=String(gm).padStart(3,"0")+"0";
  loadScriptOnce("https://surikov.github.io/webaudiofont/npm/dist/WebAudioFontPlayer.js")
    .then(function(){
      return loadScriptOnce("https://surikov.github.io/webaudiofontdata/sound/"
        +code+"_FluidR3_GM_sf2_file.js");
    }).catch(function(){});
}
function loadPreset(gm){
  if(sfCache[gm]) return Promise.resolve(sfCache[gm]);
  var code=String(gm).padStart(3,"0")+"0";
  var varName="_tone_"+code+"_FluidR3_GM_sf2_file";
  return loadScriptOnce("https://surikov.github.io/webaudiofont/npm/dist/WebAudioFontPlayer.js")
    .then(function(){
      return loadScriptOnce("https://surikov.github.io/webaudiofontdata/sound/"
        +code+"_FluidR3_GM_sf2_file.js");
    })
    .then(function(){
      if(!sfPlayer) sfPlayer=new WebAudioFontPlayer();
      var preset=window[varName];
      if(!preset) throw new Error("preset not found");
      /* サンプル音域外（フラジオ等）も端のゾーンを伸ばしてピッチシフトで鳴らす */
      if(preset.zones && preset.zones.length){
        var maxHigh=Math.max.apply(null,preset.zones.map(function(z){return z.keyRangeHigh;}));
        var minLow=Math.min.apply(null,preset.zones.map(function(z){return z.keyRangeLow;}));
        preset.zones.forEach(function(z){
          if(z.keyRangeHigh===maxHigh) z.keyRangeHigh=127;
          if(z.keyRangeLow===minLow) z.keyRangeLow=0;
        });
      }
      sfPlayer.loader.decodeAfterLoading(audioCtx, varName);
      return new Promise(function(resolve){
        var done=false;
        function finish(){ if(!done){ done=true; sfCache[gm]=preset; resolve(preset); } }
        if(sfPlayer.loader.waitLoad) sfPlayer.loader.waitLoad(finish);
        setTimeout(finish, 4000); /* 待ちすぎたらそのまま使う */
      });
    })
    .catch(function(){ return null; });
}
function playVoice(dest, midi, time, durSec, velocity, family){
  var freq=440*Math.pow(2,(midi-69)/12);
  var vel=0.25+0.75*(velocity/127);
  var gain=audioCtx.createGain();
  var filter=audioCtx.createBiquadFilter();
  filter.type="lowpass";
  var osc=audioCtx.createOscillator();
  var osc2=audioCtx.createOscillator();
  var g2=audioCtx.createGain();
  var attack=0.01, release=0.08, peak=0.22*vel, sustainLevel=0.7;
  if(family==="piano"){ osc.type="triangle"; osc2.type="sine"; osc2.frequency.value=freq*2; g2.gain.value=0.35;
    filter.frequency.value=3200; attack=0.004; sustainLevel=0.25; release=0.25; }
  else if(family==="pluck"){ osc.type="triangle"; osc2.type="sine"; osc2.frequency.value=freq*3; g2.gain.value=0.15;
    filter.frequency.value=2400; attack=0.003; sustainLevel=0.2; release=0.15; }
  else if(family==="strings"){ osc.type="sawtooth"; osc2.type="sawtooth"; osc2.frequency.value=freq*1.003; g2.gain.value=0.5;
    filter.frequency.value=1800; attack=0.09; sustainLevel=0.8; release=0.12; peak=0.13*vel; }
  else if(family==="brass"){ osc.type="sawtooth"; osc2.type="square"; osc2.frequency.value=freq; g2.gain.value=0.18;
    filter.frequency.value=1600; attack=0.045; sustainLevel=0.85; release=0.08; peak=0.15*vel; }
  else if(family==="sax"){ osc.type="sawtooth"; osc2.type="sine"; osc2.frequency.value=freq*2; g2.gain.value=0.3;
    filter.frequency.value=1400; attack=0.03; sustainLevel=0.85; release=0.07; peak=0.16*vel; }
  else{ osc.type="sine"; osc2.type="triangle"; osc2.frequency.value=freq*2; g2.gain.value=0.25;
    filter.frequency.value=2600; attack=0.03; sustainLevel=0.85; release=0.07; peak=0.2*vel; }
  osc.frequency.value=freq;
  osc.connect(filter); osc2.connect(g2); g2.connect(filter);
  filter.connect(gain); gain.connect(dest);
  var end=time+Math.max(durSec,0.08);
  gain.gain.setValueAtTime(0.0001,time);
  gain.gain.exponentialRampToValueAtTime(Math.max(peak,0.0002), time+attack);
  gain.gain.exponentialRampToValueAtTime(Math.max(peak*sustainLevel,0.0002),
    Math.min(end, time+attack+Math.max(durSec*0.7,0.12)));
  gain.gain.setValueAtTime(Math.max(peak*sustainLevel,0.0002), Math.max(time+attack, end-release));
  gain.gain.exponentialRampToValueAtTime(0.0001, end+release);
  osc.start(time); osc2.start(time);
  osc.stop(end+release+0.05); osc2.stop(end+release+0.05);
}
function playClick(dest,time,accent){
  var osc=audioCtx.createOscillator(), g=audioCtx.createGain();
  osc.type="sine"; osc.frequency.value=accent?1568:1046;
  g.gain.setValueAtTime(accent?0.16:0.09,time);
  g.gain.exponentialRampToValueAtTime(0.0001,time+0.07);
  osc.connect(g); g.connect(dest); osc.start(time); osc.stop(time+0.09);
}

function startPlayback(startMeasure, endMeasure){
  stopPlayback(true);
  var token=++playToken;
  var inst=state.timbre==="dst"?state.converted.dst:state.converted.src;
  if(!sfCache[inst.gm]) $("nowPlaying").textContent="音色読み込み中…";
  Promise.all([resumeAudio(), loadPreset(inst.gm)]).then(function(res){
    if(token!==playToken) return; /* 連打時は最後の再生だけ有効 */
    $("nowPlaying").textContent="";
    beginPlayback(startMeasure, endMeasure, res[1]);
  });
}
function beginPlayback(startMeasure, endMeasure, preset){
  var conv=state.converted;
  var bpmVal=Number($("tempo").value);
  var rangeStart=startMeasure*conv.beatsPerMeasure;
  var rangeEnd=endMeasure*conv.beatsPerMeasure;
  var notes=viewConv().notes.filter(function(n){
    return n.endBeat>rangeStart+1e-6 && n.startBeat<rangeEnd-1e-6;
  }).map(function(n){
    var c=Object.assign({},n);
    c.concertMidi=Math.max(0,Math.min(127,n.concertMidi));
    if(c.startBeat<rangeStart) c.startBeat=rangeStart;
    return c;
  }).sort(function(a,b){return a.startBeat-b.startBeat;});
  /* タイ／スラーが途切れないよう音を繋ぐ：
     同音の連続は1音にまとめ、次の音までの小さな隙間は伸ばして埋める */
  var merged=[];
  notes.forEach(function(n){
    var last=merged[merged.length-1];
    if(last && last.concertMidi===n.concertMidi &&
       n.startBeat-last.endBeat<=0.06){
      last.endBeat=Math.max(last.endBeat,n.endBeat);
    }else merged.push(n);
  });
  notes=merged;
  var onsets=[];
  notes.forEach(function(n){
    if(!onsets.length || n.startBeat>onsets[onsets.length-1]+1e-6)
      onsets.push(n.startBeat);
  });
  notes.forEach(function(n){
    for(var i=0;i<onsets.length;i++){
      if(onsets[i]>n.startBeat+1e-6){
        if(onsets[i]-n.endBeat>0 && onsets[i]-n.endBeat<=0.3)
          n.endBeat=onsets[i];
        break;
      }
    }
  });
  var master=audioCtx.createGain(); master.gain.value=0.9;
  var comp=audioCtx.createDynamicsCompressor();
  master.connect(comp); comp.connect(audioCtx.destination);
  playState={
    master:master, notes:notes, idx:0,
    rangeStart:rangeStart, rangeEnd:rangeEnd,
    startMeasure:startMeasure, endMeasure:endMeasure,
    anchorTime:audioCtx.currentTime+0.08, anchorBeat:rangeStart,
    secPerBeat:60/bpmVal, loop:state.loop,
    nextClickBeat:Math.ceil(rangeStart-1e-6),
    family:(state.timbre==="dst"?conv.dst:conv.src).family,
    preset:preset||null, envelopes:[],
    timer:null
  };
  $("stopBtn").disabled=false;
  schedulerTick();
  playState.timer=setInterval(schedulerTick,90);
}
function schedulerTick(){
  if(!playState) return;
  var ps=playState, horizon=audioCtx.currentTime+0.35;
  var rangeLen=ps.rangeEnd-ps.rangeStart;
  function beatToTime(beat){ return ps.anchorTime+(beat-ps.anchorBeat)*ps.secPerBeat; }
  var guard=0;
  while(guard++<4000){
    var progressed=false;
    while(ps.idx<ps.notes.length){
      var n=ps.notes[ps.idx];
      var t=beatToTime(n.startBeat);
      if(t>horizon) break;
      if(t<audioCtx.currentTime-0.3){ ps.idx++; progressed=true; continue; }
      var dur=Math.min(n.endBeat,ps.rangeEnd)-n.startBeat;
      var durSec=Math.max(dur*ps.secPerBeat,0.07);
      var when=Math.max(t,audioCtx.currentTime);
      if(ps.preset && sfPlayer){
        try{
          var env=sfPlayer.queueWaveTable(audioCtx,ps.master,ps.preset,when,
            n.concertMidi,durSec+0.04,0.25+0.75*(n.velocity/127));
          if(env) ps.envelopes.push(env);
        }catch(e){
          playVoice(ps.master,n.concertMidi,when,durSec,n.velocity,ps.family);
        }
      }else{
        playVoice(ps.master,n.concertMidi,when,durSec,n.velocity,ps.family);
      }
      ps.idx++; progressed=true;
    }
    if(state.metronome){
      while(ps.nextClickBeat<ps.rangeEnd-1e-6 && beatToTime(ps.nextClickBeat)<=horizon){
        var isAccent=Math.abs(mod(ps.nextClickBeat,state.converted.beatsPerMeasure))<1e-6;
        playClick(ps.master,Math.max(beatToTime(ps.nextClickBeat),audioCtx.currentTime),isAccent);
        ps.nextClickBeat+=1; progressed=true;
      }
    }
    var endTime=beatToTime(ps.rangeEnd);
    if(ps.idx>=ps.notes.length && endTime<=horizon){
      if(ps.loop && rangeLen>0){
        ps.anchorTime=endTime; ps.anchorBeat=ps.rangeStart;
        ps.idx=0; ps.nextClickBeat=Math.ceil(ps.rangeStart-1e-6);
        progressed=true;
      }else if(audioCtx.currentTime>=endTime){
        stopPlayback(); return;
      }
    }
    if(!progressed) break;
  }
  // 現在の小節ハイライト
  var nowBeat=ps.anchorBeat+(audioCtx.currentTime-ps.anchorTime)/ps.secPerBeat;
  if(nowBeat<ps.rangeStart) nowBeat=ps.rangeStart;
  var m=Math.floor(nowBeat/state.converted.beatsPerMeasure);
  m=Math.max(ps.startMeasure,Math.min(ps.endMeasure-1,m));
  if(m!==state.playingMeasure){
    state.playingMeasure=m;
    updateMeasureHighlights();
    $("nowPlaying").textContent=(m+1)+" / "+state.converted.measures+"小節"+(ps.loop?" ・ ループ":"");
  }
}
function stopPlayback(silent){
  playToken++;
  if(playState){
    clearInterval(playState.timer);
    (playState.envelopes||[]).forEach(function(env){
      try{ if(env.cancel) env.cancel(); }catch(e){}
    });
    try{ playState.master.disconnect(); }catch(e){}
    playState=null;
  }
  state.playingMeasure=-1;
  $("stopBtn").disabled=true;
  if(!silent) $("nowPlaying").textContent="";
  updateMeasureHighlights();
}
