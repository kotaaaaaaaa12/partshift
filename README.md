# PartShift

MIDIファイルを、元の楽器から変換先の楽器用のパートに変換するWebサイト。

- MIDIをアップロードして、元の楽器と変換先の楽器を選ぶだけ
- 移調楽器（アルトサックス、クラリネット、ホルンなど）にも対応し、調号・音名表記まで正しく変換
- 変換後の楽譜を表示。音域外の音は警告表示
- 複数トラック・大譜表に対応（ピアノ右手／左手→「アルトサックス 1／2」のような複数段、変換先がピアノなら大譜表のまま）。段ごとに変換先楽器を変えることも可能
- 曲名・変換先・調つきのフルスコア表示（全小節、拡大／縮小・全画面対応）
- 全体再生／小節タップでその小節だけ再生、ループ、テンポ変更
- 楽譜用MIDIと実音用MIDIの2種類＋楽譜PDF（A4）＋MusicXML＋WAVをダウンロード可能（パート選択中はそのパートだけ）
- すべてブラウザ内処理。ファイルはサーバーに送信されません

## 開発・デプロイ

静的サイト（Cloudflare Workers Static Assets）です。

```sh
npx wrangler dev      # ローカル確認
npx wrangler deploy   # デプロイ
```

ビルド不要で、`public/` 以下をそのまま配信します。

```
public/
  index.html          マークアップ
  css/style.css       スタイル
  js/
    vendor/vexflow.js VexFlow（楽譜描画ライブラリ）
    instruments.js    楽器データ
    theory.js         音楽理論（調・音名表記など）
    state.js          アプリの状態
    midi.js           MIDIの読み込み・書き出し
    conversion.js     移調の変換ロジック
    notation.js       楽譜描画
    player.js         再生（Web Audio）
    pdf.js            PDF書き出し
    export.js         MusicXML／WAV書き出し
    app.js            UIの配線・初期化
```
