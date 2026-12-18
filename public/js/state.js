"use strict";

/* ---------- 状態 ---------- */
var state = {
  song:null, trackIdx:0,
  srcId:"piano", dstId:"sax-alto",
  mode:"concert",           // concert=実音 / written=元の楽器の楽譜通り
  keyOverride:null,         // null=自動 / {fifths,minor}
  octaveShift:0,
  selectedMeasure:0,
  loop:false, metronome:false, timbre:"dst",
  converted:null
};
var $ = function(id){ return document.getElementById(id); };
function esc(s){ return String(s).replace(/[&<>"']/g,function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }
