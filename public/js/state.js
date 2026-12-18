"use strict";

/* ---------- 状態 ---------- */
var state = {
  song:null, includedTracks:[],  // 変換に含めるトラック番号（複数可）
  srcId:"piano", dstId:"sax-alto",
  mode:"concert",           // concert=実音 / written=元の楽器の楽譜通り
  keyOverride:null,         // null=自動 / {fifths,minor}
  octaveShift:0, foldRange:false,
  selectedMeasure:0, zoom:1,
  loop:false, metronome:false, timbre:"dst",
  converted:null
};
var $ = function(id){ return document.getElementById(id); };
function esc(s){ return String(s).replace(/[&<>"']/g,function(c){
  return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]; }); }
