"use strict";

/* ============================================================
   変換ロジック
   実音維持: 元の楽譜の音 → 実音 → 変換先の楽譜の音
   複数トラック／大譜表は conv.staves（段ごと）に分ける。
   段ごとに変換先楽器を変えられる（state.staffInst で上書き。
   ピアノ大譜表のときは上書きなし＝従来通り）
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

  /* --- 段の元データ（変換前の音符列）の決定 --- */
  var rawStaves=[], grand=false;
  if(included.length>=2){
    if(dst.grand && included.length===2){
      // 大譜表：右手=ト音、左手=ヘ音、ラベルなし・楽器上書きなし
      grand=true;
      rawStaves=[
        {raw:song.tracks[included[0]].notes, clef:"treble"},
        {raw:song.tracks[included[1]].notes, clef:"bass"}
      ];
    }else{
      // トラックごとに1段（例：アルトサックス 1 / 2）
      rawStaves=included.map(function(i){
        return {raw:song.tracks[i].notes};
      });
    }
  }else if(dst.grand){
    // 1トラック→大譜表：元の高さで右手／左手に振り分け
    grand=true;
    var rh=[], lh=[];
    var splitAt=60-(state.mode==="written"?src.semi:0)-state.octaveShift*12;
    song.tracks[included[0]].notes.forEach(function(n){
      (n.midi>=splitAt?rh:lh).push(n);
    });
    rawStaves=[
      {raw:rh, clef:"treble"},
      {raw:lh, clef:"bass"}
    ];
  }else if(src.grand && song.tracks[included[0]].notes.length){
    // 1トラックの大譜表（両手入り）→単旋律楽器：元の高さで2段に分ける
    var notes0=song.tracks[included[0]].notes;
    var hi=notes0.filter(function(n){return n.midi>=60;});
    var lo=notes0.filter(function(n){return n.midi<60;});
    if(hi.length>=notes0.length*0.1 && lo.length>=notes0.length*0.1){
      rawStaves=[{raw:hi},{raw:lo}];
    }
  }
  if(!rawStaves.length){
    rawStaves=[{raw:song.tracks[included[0]].notes}];
  }

  /* 段ごとの楽器（大譜表・単段では全体の変換先固定） */
  var multi=rawStaves.length>=2 && !grand;
  function staffInstOf(i){
    if(multi && state.staffInst && state.staffInst[i] &&
       INST[state.staffInst[i]] && !INST[state.staffInst[i]].grand)
      return INST[state.staffInst[i]];
    return dst;
  }

  /* 楽器ごとの移調量と変換後の調を求める */
  function shiftFor(inst){
    var semiShift, stepShift;
    if(state.mode==="concert"){ semiShift=-inst.semi; stepShift=-inst.steps; }
    else{ semiShift=src.semi-inst.semi; stepShift=src.steps-inst.steps; }
    // 変換後の調（主音を同じだけ移調）。調号が±7を超えたら異名同音に読み替える
    var tonic=tonicOf(origKey.fifths, origKey.minor);
    var tP=(4*7+tonic.letter)+stepShift;
    var tLetter=mod(tP,7), tOct=Math.floor(tP/7);
    var tMidi=(5*12+LETTER_SEMI[tonic.letter]+tonic.acc)+semiShift;
    var tAcc=tMidi-((tOct+1)*12+LETTER_SEMI[tLetter]);
    var fifths=fifthsOf(tLetter,tAcc,origKey.minor);
    var guard=0;
    while(fifths>7 && guard++<3){ stepShift+=1; fifths-=12; }
    while(fifths<-7 && guard++<6){ stepShift-=1; fifths+=12; }
    return {semiShift:semiShift, stepShift:stepShift,
            dstKey:{fifths:fifths, minor:origKey.minor}};
  }

  // 実音の調（実音用MIDIの調号用）
  var concertFifths;
  if(state.mode==="concert"){ concertFifths=origKey.fifths; }
  else{
    var tonic2=tonicOf(origKey.fifths, origKey.minor);
    var cP=(4*7+tonic2.letter)+src.steps;
    var cLetter=mod(cP,7), cOct=Math.floor(cP/7);
    var cMidi=(5*12+LETTER_SEMI[tonic2.letter]+tonic2.acc)+src.semi;
    var cAcc=cMidi-((cOct+1)*12+LETTER_SEMI[cLetter]);
    concertFifths=fifthsOf(cLetter,cAcc,origKey.minor);
    while(concertFifths>7) concertFifths-=12;
    while(concertFifths<-7) concertFifths+=12;
  }

  var octSemi=state.octaveShift*12, octSteps=state.octaveShift*7;
  function convertNotes(raw, inst, shift){
    return raw.map(function(n){
      var spelled=spellNote(n.midi, origKey.fifths);
      var writtenMidi=n.midi+shift.semiShift+octSemi;
      var p=spelled.p+shift.stepShift+octSteps;
      var letter=mod(p,7), oct=Math.floor(p/7);
      var acc=writtenMidi-((oct+1)*12+LETTER_SEMI[letter]);
      /* ダブルシャープ／ダブルフラットは異名同音に書き換える（F𝄪→G♮等） */
      while(acc>1){ p++; letter=mod(p,7); oct=Math.floor(p/7);
        acc=writtenMidi-((oct+1)*12+LETTER_SEMI[letter]); }
      while(acc<-1){ p--; letter=mod(p,7); oct=Math.floor(p/7);
        acc=writtenMidi-((oct+1)*12+LETTER_SEMI[letter]); }
      return {
        origMidi:n.midi, writtenMidi:writtenMidi,
        concertMidi:writtenMidi+inst.semi,
        p:p, letter:letter, octave:oct, acc:acc,
        startBeat:n.startBeat, endBeat:n.endBeat, velocity:n.velocity,
        outOfRange: writtenMidi<inst.low || writtenMidi>inst.high
      };
    });
  }

  var overall=shiftFor(dst);
  var staves=rawStaves.map(function(rs,i){
    var inst=staffInstOf(i);
    var shift=(inst===dst)?overall:shiftFor(inst);
    var notes=convertNotes(rs.raw, inst, shift);
    notes.forEach(function(n){ n.staffIdx=i; });
    return {
      label: grand?null:(rawStaves.length>=2
        ? shortInstName(inst)+" "+(i+1) : null),
      clef: rs.clef||inst.clef,
      notes: notes,
      inst: inst,
      dstKey: shift.dstKey,
      semiShift: shift.semiShift, stepShift: shift.stepShift
    };
  });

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
    dstKey:overall.dstKey,
    concertKey:{fifths:concertFifths, minor:origKey.minor},
    semiShift:overall.semiShift, stepShift:overall.stepShift,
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
  if(st.inst){
    view.dst=st.inst;
    view.dstKey=st.dstKey||conv.dstKey;
    view.semiShift=st.semiShift;
    view.stepShift=st.stepShift;
  }
  return view;
}
/* 段ごとに楽器が混ざっているか */
function hasMixedInst(conv){
  if(!conv.staves || conv.staves.length<2) return false;
  var id=conv.staves[0].inst&&conv.staves[0].inst.id;
  return conv.staves.some(function(st){
    return !st.inst || st.inst.id!==id;
  });
}
