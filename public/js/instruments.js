"use strict";

/* ---------- 楽器データ ----------
   semi / steps : 楽譜上の音 → 実音 のずれ（半音 / 音名ステップ）
   例) アルトサックス: 楽譜のド(C) → 実音ミ♭(E♭) 長6度下 = -9半音, -5ステップ
   low / high   : 楽譜上の音域（MIDIノート番号、60=中央のド）。フラジオ／ペダルトーン含む最大音域
   gm           : GMプログラム番号(0始まり)                     */
var INSTRUMENTS = [
  {id:"piano",      name:"ピアノ",                 en:"Piano",           group:"鍵盤・弦", semi:0,   steps:0,  clef:"treble", low:21, high:108, gm:0,  family:"piano", grand:true},
  {id:"violin",     name:"ヴァイオリン",           en:"Violin",          group:"鍵盤・弦", semi:0,   steps:0,  clef:"treble", low:55, high:104, gm:40, family:"strings"},
  {id:"viola",      name:"ヴィオラ",               en:"Viola",           group:"鍵盤・弦", semi:0,   steps:0,  clef:"alto",   low:48, high:93,  gm:41, family:"strings"},
  {id:"cello",      name:"チェロ",                 en:"Cello",           group:"鍵盤・弦", semi:0,   steps:0,  clef:"bass",   low:36, high:88,  gm:42, family:"strings"},
  {id:"guitar",     name:"ギター",                 en:"Guitar",          group:"鍵盤・弦", semi:-12, steps:-7, clef:"treble", low:52, high:100,  gm:24, family:"pluck", note:"実音は楽譜より1オクターブ下"},
  {id:"contrabass", name:"コントラバス",           en:"Contrabass",       group:"鍵盤・弦", semi:-12, steps:-7, clef:"bass",   low:36, high:84,  gm:43, family:"strings", note:"実音は楽譜より1オクターブ下"},
  {id:"bass",       name:"エレキベース",           en:"Electric Bass",   group:"鍵盤・弦", semi:-12, steps:-7, clef:"bass",   low:40, high:76,  gm:33, family:"pluck", note:"実音は楽譜より1オクターブ下"},
  {id:"piccolo",    name:"ピッコロ",               en:"Piccolo",          group:"木管",     semi:12,  steps:7,  clef:"treble", low:60, high:98,  gm:72, family:"woodwind", note:"実音は楽譜より1オクターブ上"},
  {id:"flute",      name:"フルート",               en:"Flute",           group:"木管",     semi:0,   steps:0,  clef:"treble", low:59, high:98,  gm:73, family:"woodwind"},
  {id:"flute-alto", name:"アルトフルート（G管）",  en:"Alto Flute in G",  group:"木管",     semi:-5,  steps:-3, clef:"treble", low:60, high:96,  gm:73, family:"woodwind", note:"楽譜のドは実音でソ（完全4度下）"},
  {id:"oboe",       name:"オーボエ",               en:"Oboe",            group:"木管",     semi:0,   steps:0,  clef:"treble", low:58, high:96,  gm:68, family:"woodwind"},
  {id:"english-horn",name:"イングリッシュホルン（F管）",en:"English Horn in F",group:"木管", semi:-7,  steps:-4, clef:"treble", low:59, high:93,  gm:69, family:"woodwind", note:"楽譜のドは実音でファ（完全5度下）"},
  {id:"clarinet-bb",name:"クラリネット（B♭管）",  en:"Clarinet in Bb",  group:"木管",     semi:-2,  steps:-1, clef:"treble", low:51, high:96,  gm:71, family:"woodwind", note:"楽譜のドは実音でシ♭"},
  {id:"clarinet-a", name:"クラリネット（A管）",    en:"Clarinet in A",   group:"木管",     semi:-3,  steps:-2, clef:"treble", low:51, high:96,  gm:71, family:"woodwind", note:"楽譜のドは実音でラ"},
  {id:"clarinet-bass",name:"バスクラリネット（B♭管）",en:"Bass Clarinet in Bb",group:"木管",semi:-14, steps:-8, clef:"treble", low:48, high:96,  gm:71, family:"woodwind", note:"楽譜のドは実音でシ♭（長9度下）"},
  {id:"bassoon",    name:"ファゴット",             en:"Bassoon",         group:"木管",     semi:0,   steps:0,  clef:"bass",   low:34, high:77,  gm:70, family:"woodwind"},
  {id:"sax-soprano",name:"ソプラノサックス（B♭管）",en:"Soprano Sax",    group:"木管",     semi:-2,  steps:-1, clef:"treble", low:58, high:98,  gm:64, family:"sax", note:"楽譜のドは実音でシ♭"},
  {id:"sax-alto",   name:"アルトサックス（E♭管）", en:"Alto Sax",        group:"木管",     semi:-9,  steps:-5, clef:"treble", low:58, high:98,  gm:65, family:"sax", note:"楽譜のドは実音でミ♭（長6度下）"},
  {id:"sax-tenor",  name:"テナーサックス（B♭管）", en:"Tenor Sax",       group:"木管",     semi:-14, steps:-8, clef:"treble", low:58, high:98,  gm:66, family:"sax", note:"楽譜のドは実音でシ♭（長9度下）"},
  {id:"sax-baritone",name:"バリトンサックス（E♭管）",en:"Baritone Sax",  group:"木管",     semi:-21, steps:-12,clef:"treble", low:57, high:98,  gm:67, family:"sax", note:"楽譜のドは実音でミ♭（長13度下）"},
  {id:"trumpet-bb", name:"トランペット（B♭管）",  en:"Trumpet in Bb",   group:"金管",     semi:-2,  steps:-1, clef:"treble", low:48, high:93,  gm:56, family:"brass", note:"楽譜のドは実音でシ♭"},
  {id:"trumpet-c",  name:"トランペット（C管）",    en:"Trumpet in C",    group:"金管",     semi:0,   steps:0,  clef:"treble", low:48, high:93,  gm:56, family:"brass"},
  {id:"horn-f",     name:"ホルン（F管）",          en:"Horn in F",       group:"金管",     semi:-7,  steps:-4, clef:"treble", low:41, high:91,  gm:60, family:"brass", note:"楽譜のドは実音でファ（完全5度下）"},
  {id:"trombone",   name:"トロンボーン",           en:"Trombone",        group:"金管",     semi:0,   steps:0,  clef:"bass",   low:34, high:77,  gm:57, family:"brass"},
  {id:"trombone-bass",name:"バストロンボーン",     en:"Bass Trombone",    group:"金管",     semi:0,   steps:0,  clef:"bass",   low:34, high:77,  gm:57, family:"brass"},
  {id:"euphonium",  name:"ユーフォニアム",         en:"Euphonium",       group:"金管",     semi:0,   steps:0,  clef:"bass",   low:34, high:77,  gm:58, family:"brass", note:"ヘ音記号・実音の楽譜として扱います"},
  {id:"tuba",       name:"チューバ",               en:"Tuba",            group:"金管",     semi:0,   steps:0,  clef:"bass",   low:24, high:70,  gm:58, family:"brass"}
];
var INST = {};
INSTRUMENTS.forEach(function(i){ INST[i.id]=i; });
