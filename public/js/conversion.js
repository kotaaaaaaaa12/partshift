"use strict";

/* ============================================================
   変換ロジック
   実音維持: 元の楽譜の音 → 実音 → 変換先の楽譜の音
   ============================================================ */
function computeConversion(){
  var song=state.song, track=song.tracks[state.trackIdx];
  var src=INST[state.srcId], dst=INST[state.dstId];
  var origKey = state.keyOverride || song.key || {fifths:0, minor:false};

  // 元の音 → 変換先の楽譜の音 へのシフト
  var semiShift, stepShift;
  if(state.mode==="concert"){ semiShift=-dst.semi; stepShift=-dst.steps; }
  else{ semiShift=src.semi-dst.semi; stepShift=src.steps-dst.steps; }

  // 変換後の調（主音を同じだけ移調）。調号が±7を超えたら異名同音に読み替える
  var tonic=tonicOf(origKey.fifths, origKey.minor);
  var tP=(4*7+tonic.letter)+stepShift;
  var tLetter=mod(tP,7), tOct=Math.floor(tP/7);
  var tMidi=(5*12+LETTER_SEMI[tonic.letter]+tonic.acc)+semiShift;
  var tAcc=tMidi-((tOct+1)*12+LETTER_SEMI[tLetter]);
  var dstFifths=fifthsOf(tLetter,tAcc,origKey.minor);
  var guard=0;
  while(dstFifths>7 && guard++<3){ stepShift+=1; dstFifths-=12; }
  while(dstFifths<-7 && guard++<6){ stepShift-=1; dstFifths+=12; }

  // 実音の調（実音用MIDIの調号用）
  var concertFifths;
  if(state.mode==="concert"){ concertFifths=origKey.fifths; }
  else{
    var cP=(4*7+tonic.letter)+src.steps;
    var cLetter=mod(cP,7), cOct=Math.floor(cP/7);
    var cMidi=(5*12+LETTER_SEMI[tonic.letter]+tonic.acc)+src.semi;
    var cAcc=cMidi-((cOct+1)*12+LETTER_SEMI[cLetter]);
    concertFifths=fifthsOf(cLetter,cAcc,origKey.minor);
    while(concertFifths>7) concertFifths-=12;
    while(concertFifths<-7) concertFifths+=12;
  }

  var octSemi=state.octaveShift*12, octSteps=state.octaveShift*7;
  var notes=track.notes.map(function(n){
    var spelled=spellNote(n.midi, origKey.fifths);
    var writtenMidi=n.midi+semiShift+octSemi;
    var p=spelled.p+stepShift+octSteps;
    var letter=mod(p,7), oct=Math.floor(p/7);
    var acc=writtenMidi-((oct+1)*12+LETTER_SEMI[letter]);
    return {
      origMidi:n.midi, writtenMidi:writtenMidi,
      concertMidi:writtenMidi+dst.semi,
      p:p, letter:letter, octave:oct, acc:acc,
      startBeat:n.startBeat, endBeat:n.endBeat, velocity:n.velocity,
      outOfRange: writtenMidi<dst.low || writtenMidi>dst.high
    };
  });
  var beatsPerMeasure=song.timeSig.num*(4/song.timeSig.den);
  var maxEnd=notes.reduce(function(m,n){return Math.max(m,n.endBeat);},0);
  var measures=Math.max(1, Math.ceil(maxEnd/beatsPerMeasure-1e-6));
  return {
    src:src, dst:dst, track:track, origKey:origKey,
    dstKey:{fifths:dstFifths, minor:origKey.minor},
    concertKey:{fifths:concertFifths, minor:origKey.minor},
    semiShift:semiShift, stepShift:stepShift,
    notes:notes, beatsPerMeasure:beatsPerMeasure, measures:measures,
    outCount:notes.filter(function(n){return n.outOfRange;}).length
  };
}
