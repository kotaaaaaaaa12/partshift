"use strict";

/* ============================================================
   変換ロジック
   実音維持: 元の楽譜の音 → 実音 → 変換先の楽譜の音
   複数トラック／大譜表は conv.staves（段ごと）に分ける
   ============================================================ */
/* 楽器名の短縮形（「アルトサックス（E♭管）」→「アルトサックス」） */
function shortInstName(inst){
  return inst.name.replace(/（[^）]*）\s*$/,"");
}
function computeConversion(){
  var song=state.song;
  var src=INST[state.srcId], dst=INST[state.dstId];
  var origKey = state.keyOverride || song.key || {fifths:0, minor:false};

  // 変換に含めるトラック（無効な指定は除外し、最低1つは確保）
  var included=(state.includedTracks||[]).filter(function(i){
    var t=song.tracks[i];
    return t && !t.isDrum && t.notes.length>0;
  });
  if(!included.length){
    var first=song.tracks.findIndex(function(t){return !t.isDrum && t.notes.length>0;});
    included=[first>=0?first:0];
  }
  included.sort(function(a,b){return a-b;});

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
  function convertNote(n){
    var spelled=spellNote(n.midi, origKey.fifths);
    var writtenMidi=n.midi+semiShift+octSemi;
    var p=spelled.p+stepShift+octSteps;
    var letter=mod(p,7), oct=Math.floor(p/7);
    var acc=writtenMidi-((oct+1)*12+LETTER_SEMI[letter]);
    /* ダブルシャープ／ダブルフラットは異名同音に書き換える（F𝄪→G♮等） */
    while(acc>1){ p++; letter=mod(p,7); oct=Math.floor(p/7);
      acc=writtenMidi-((oct+1)*12+LETTER_SEMI[letter]); }
    while(acc<-1){ p--; letter=mod(p,7); oct=Math.floor(p/7);
      acc=writtenMidi-((oct+1)*12+LETTER_SEMI[letter]); }
    return {
      origMidi:n.midi, writtenMidi:writtenMidi,
      concertMidi:writtenMidi+dst.semi,
      p:p, letter:letter, octave:oct, acc:acc,
      startBeat:n.startBeat, endBeat:n.endBeat, velocity:n.velocity,
      outOfRange: writtenMidi<dst.low || writtenMidi>dst.high
    };
  }
  var perTrack=included.map(function(i){
    return song.tracks[i].notes.map(convertNote);
  });

  /* --- 段（staves）の決定 --- */
  var staves=[], grand=false;
  var shortName=shortInstName(dst);
  if(included.length>=2){
    if(dst.grand && included.length===2){
      // 大譜表：右手=ト音、左手=ヘ音、ラベルなし
      grand=true;
      staves=[
        {label:null, clef:"treble", notes:perTrack[0]},
        {label:null, clef:"bass",   notes:perTrack[1]}
      ];
    }else{
      // トラックごとに1段（例：アルトサックス 1 / 2）
      staves=perTrack.map(function(notes,i){
        return {label:shortName+" "+(i+1), clef:dst.clef, notes:notes};
      });
    }
  }else if(dst.grand){
    // 1トラック→大譜表：楽譜上の中央のドで右手／左手に振り分け
    grand=true;
    var rh=[], lh=[];
    perTrack[0].forEach(function(n){
      (n.writtenMidi>=60?rh:lh).push(n);
    });
    staves=[
      {label:null, clef:"treble", notes:rh},
      {label:null, clef:"bass",   notes:lh}
    ];
  }else if(src.grand && perTrack[0].length){
    // 1トラックの大譜表（両手入り）→単旋律楽器：元の高さで2段に分ける
    var notes0=perTrack[0];
    var hi=notes0.filter(function(n){return n.origMidi>=60;});
    var lo=notes0.filter(function(n){return n.origMidi<60;});
    if(hi.length>=notes0.length*0.1 && lo.length>=notes0.length*0.1){
      staves=[
        {label:shortName+" 1", clef:dst.clef, notes:hi},
        {label:shortName+" 2", clef:dst.clef, notes:lo}
      ];
    }
  }
  if(!staves.length){
    staves=[{label:null, clef:dst.clef, notes:perTrack[0]}];
  }

  var notes=[];
  staves.forEach(function(st){ notes=notes.concat(st.notes); });
  var beatsPerMeasure=song.timeSig.num*(4/song.timeSig.den);
  var maxEnd=notes.reduce(function(m,n){return Math.max(m,n.endBeat);},0);
  var measures=Math.max(1, Math.ceil(maxEnd/beatsPerMeasure-1e-6));
  return {
    src:src, dst:dst, track:song.tracks[included[0]],
    tracks:included.map(function(i){return song.tracks[i];}),
    includedTracks:included.slice(),
    staves:staves, grand:grand, origKey:origKey,
    dstKey:{fifths:dstFifths, minor:origKey.minor},
    concertKey:{fifths:concertFifths, minor:origKey.minor},
    semiShift:semiShift, stepShift:stepShift,
    notes:notes, beatsPerMeasure:beatsPerMeasure, measures:measures,
    outCount:notes.filter(function(n){return n.outOfRange;}).length
  };
}

/* パート選択を反映した変換結果（-1=全パート） */
function partLabel(conv){
  if(state.staffFilter<0 || !conv.staves || !conv.staves[state.staffFilter])
    return null;
  var st=conv.staves[state.staffFilter];
  return st.label || (conv.dst.name+" "+(state.staffFilter+1));
}
function viewConv(){
  var conv=state.converted;
  if(!conv || state.staffFilter<0 || !conv.staves ||
     !conv.staves[state.staffFilter]) return conv;
  var st=conv.staves[state.staffFilter];
  var view=Object.assign({},conv);
  view.staves=[st];
  view.notes=st.notes;
  view.outCount=st.notes.filter(function(n){return n.outOfRange;}).length;
  return view;
}
