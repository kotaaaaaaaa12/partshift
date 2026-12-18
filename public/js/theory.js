"use strict";

/* ---------- 音楽理論ユーティリティ ---------- */
var LETTER_SEMI = [0,2,4,5,7,9,11];            // C D E F G A B
var LETTER_JP   = ["ド","レ","ミ","ファ","ソ","ラ","シ"];
var LETTER_EN   = ["C","D","E","F","G","A","B"];
var KEY_LETTER_JP = ["ハ","ニ","ホ","ヘ","ト","イ","ロ"]; // 調名用
var FIFTHS_BASE = [0,2,4,-1,1,3,5];           // 各音名の調号（長調主音として）
var SHARP_ORDER = [3,0,4,1,5,2,6];            // F C G D A E B
var FLAT_ORDER  = [6,2,5,1,4,0,3];            // B E A D G C F

function mod(n,m){ return ((n%m)+m)%m; }
function accStr(a){ return a>0 ? "♯".repeat(a) : a<0 ? "♭".repeat(-a) : ""; }

/* 調号(fifths)から各音名の臨時記号を求める */
function keyAccidentals(fifths){
  var acc=[0,0,0,0,0,0,0], i;
  if(fifths>0) for(i=0;i<Math.min(fifths,7);i++) acc[SHARP_ORDER[i]]=1;
  if(fifths<0) for(i=0;i<Math.min(-fifths,7);i++) acc[FLAT_ORDER[i]]=-1;
  return acc;
}
/* fifths+長短 → 主音の音名(letter)と臨時記号 */
function tonicOf(fifths, minor){
  var letter = minor ? mod(5 + fifths*4, 7) : mod(fifths*4, 7);
  var acc = Math.round(((minor ? fifths+3 : fifths) - FIFTHS_BASE[letter]) / 7);
  return {letter:letter, acc:acc};
}
function fifthsOf(letter, acc, minor){
  return FIFTHS_BASE[letter] + 7*acc - (minor?3:0);
}
function keyName(fifths, minor){
  var t = tonicOf(fifths, minor);
  var jp = (t.acc>0?"嬰":t.acc<0?"変":"") + KEY_LETTER_JP[t.letter] + (minor?"短調":"長調");
  var en = LETTER_EN[t.letter] + accStr(t.acc) + (minor?" minor":" major");
  var sig = fifths===0 ? "調号なし" : (fifths>0 ? "♯"+fifths+"つ" : "♭"+(-fifths)+"つ");
  return {jp:jp, en:en, sig:sig};
}
/* MIDIノート番号 → 音名表記を調から推測。p = 音名位置(オクターブ*7+letter) */
function spellNote(midi, fifths){
  var kacc = keyAccidentals(fifths);
  var best=null;
  for(var letter=0; letter<7; letter++){
    // この音名で midi に最も近いオクターブ
    var oct = Math.round((midi - LETTER_SEMI[letter]) / 12) - 1; // MIDI60=中央のド(C4)
    var acc = midi - ((oct+1)*12 + LETTER_SEMI[letter]);
    if(acc<-2 || acc>2) continue;
    var cost = 0;
    if(acc !== kacc[letter]) cost += 3 + Math.abs(acc - kacc[letter]);
    cost += Math.abs(acc) * 1.2;
    if(acc!==0 && fifths>0 && acc<0) cost += 1.5;   // ♯の調では♭表記を避ける
    if(acc!==0 && fifths<0 && acc>0) cost += 1.5;   // ♭の調では♯表記を避ける
    if(acc!==0 && fifths===0 && acc<0) cost += 0.4; // 調号なしは♯寄り
    if(!best || cost < best.cost) best = {letter:letter, octave:oct, acc:acc, cost:cost, p:oct*7+letter};
  }
  return best;
}
function noteNameFromP(p, midi){
  var letter = mod(p,7), oct = Math.floor(p/7);
  var acc = midi - ((oct+1)*12 + LETTER_SEMI[letter]);
  return LETTER_JP[letter] + accStr(acc) + oct;
}
function rangeName(midi){
  // 音域表示用：シ♭・ファ♯など楽器の慣用表記に寄せる
  var pc=mod(midi,12);
  var fifths=(pc===10)?-2:(pc===6)?2:0;
  return noteNameFromP(spellNote(midi,fifths).p, midi);
}
function intervalName(steps, semi){
  if(steps===0 && semi===0) return "同じ高さ";
  var dir = semi>0 ? "上" : semi<0 ? "下" : "";
  var aSteps=Math.abs(steps), aSemi=Math.abs(semi);
  var number=aSteps+1;
  var simpleNumber=mod(number-1,7)+1;
  var simpleSemi=aSemi - 12*Math.floor((number-1)/7);
  var base={1:0,2:2,3:4,4:5,5:7,6:9,7:11}[simpleNumber];
  var diff=simpleSemi-base, quality;
  if(simpleNumber===1||simpleNumber===4||simpleNumber===5){
    quality = diff===0?"完全":diff===1?"増":diff===-1?"減":"";
  }else{
    quality = diff===0?"長":diff===-1?"短":diff===1?"増":diff===-2?"減":"";
  }
  if(number===8 && quality==="完全") return "1オクターブ"+dir;
  return quality+number+"度"+dir;
}
