# 開発者向けメモ

[README に戻る](../README.md) | [English](development.en.md)

このページは、リポジトリを fork して自分で配る・中身に手を入れる人向けです（ふつうに使うだけなら読まなくて構いません）。

## 自分でホスティングする（iPad のオフライン PWA）

iPad でオフラインの PWA にするには HTTPS が必要です。Service Worker は HTTPS（と localhost）でしか動かないため、PC サーバの平文 HTTP（`http://<IP>:<ポート>/solo`）からホーム画面に追加してもオフラインにはなりません。無料で HTTPS にするなら GitHub Pages が手軽です。

1. このリポジトリを GitHub に push します。
2. Settings → Pages で Source を「GitHub Actions」にします（同梱の `.github/workflows/pages.yml` が `public/` を配信します）。
3. 初回は、Pages を有効にする前に Deploy が走って失敗していることがあります。その場合は Actions タブで「Deploy PWA to GitHub Pages」を再実行してください。数分で `https://<ユーザー名>.github.io/<リポジトリ名>/` が公開され、以降は push のたびに自動で更新されます。

なお iPad では、ローカルの `.html` ファイルを直接開く方法は使えません（ファイルアプリの簡易プレビューになり、JavaScript・音声・保存が無効になります）。単一ファイルの `seminar-timer-ipad.html` は、ローカル HTML を実行できる Android・Windows・Mac のブラウザ向けです。

## 動作確認・ビルド

- 単体モードを手元で確認したいときは、サーバ起動中に `http://localhost:<ポート>/solo`（iPad からは `http://<IP>:<ポート>/solo`）を開きます。この経路ではオフライン化はされません。
- サーバ版と公開ページは同じ状態機械（`public/timer-core.js`）を使うので、タイマー・予鈴・自動移行の動きはどちらも同じです。
- 単一ファイル版 `seminar-timer-ipad.html` は `public/solo.html`・`timer-core.js`・`view.js`・`bell.js`・`qr.js`・`link.js`・`program.js`・`practice.js` から `node build-solo.js` で生成します。`public/` のファイルを直したら必ず実行してください。オフライン用キャッシュの版番号（`public/sw.js`）も、中身が変わっていれば一緒に上がります。実行し忘れは `node build-solo.js --check` で分かり、CI でも確かめています。忘れたまま main に push すると、公開ページは更新されません。アイコンは `node make-icons.js` で作り直せます。
- テストは `node test/core.test.js`（タイマーの状態機械）、`node test/view.test.js`（時計まわりの表示）、`node test/build.test.js`（作り直し忘れの検出）、`node test/sw.test.js`（オフライン用キャッシュ）、`node test/link.test.js`（公開ページどうしの接続。偽の中継を使い、外部には接続しない）、`node test/program.test.js`（プログラムの読み取り）、`node test/practice.test.js`（発表練習の区切り）、`node test/platform.test.js`（LAN IP の推定・OS 別コマンドの解析）、`node test/bell.test.js`（全音色の発音スケジュール・許可リスト）、`node test/server.smoke.js`（サーバ起動・配信・SSE・コマンド）。同梱の `.github/workflows/test.yml` が push ごとに Linux・Windows・macOS の 3 OS ですべて回します。

## 構成

| ファイル | 役割 |
|---|---|
| `server.js` | HTTP + SSE サーバ（サーバ版。状態を一元管理し、設定を保存） |
| `platform.js` | OS に依存する部分だけを隔離（LAN IP の推定・既定ブラウザの起動・OS 別の起動時の注意）。Mac / Windows / Linux の違いはここに閉じる |
| `start.command` / `start.cmd` / `start.sh` | ダブルクリック起動（Mac / Windows / Linux）。Node の有無を確認し、Mac と Linux ではスリープも抑止 |
| `test/` | 単体テストと起動確認（`.github/workflows/test.yml` が 3 OS で実行） |
| `public/timer-core.js` | 状態機械の本体（tick・コマンド・予鈴・自動移行）。server.js と solo.html が共用し、同じロジックを二重に持たない |
| `public/view.js` | 時計まわりの表示（数字・色・ラベル・終了予定）。solo.html・display.html・control.html が共用 |
| `public/control.html` | サーバ版の操作画面 |
| `public/display.html` | 講演者に見せる画面（サーバ版と、公開ページの2台接続で共用） |
| `public/solo.html` | 公開ページ（1台での表示＋操作と、2台接続の操作側。PWA） |
| `public/index.html` | 公開ページの入口（Pages などでルートを開くと solo へ転送） |
| `public/manifest.webmanifest` | PWA マニフェスト（ホーム画面追加・アイコン・全画面） |
| `public/sw.js` | Service Worker（公開ページをオフラインで起動させるキャッシュ） |
| `public/icon-512.png` ほか | PWA／ホーム画面アイコン（`make-icons.js` で生成） |
| `public/bell.js` | ベル音の合成（WebAudio・全画面で共用） |
| `public/link.js` | 公開ページどうしをつなぐ（番号からの鍵の生成・暗号化・公開 MQTT 中継への接続と再接続） |
| `public/program.js` | プログラム（貼り付けた表・CSV・文）の読み取り |
| `public/practice.js` | 発表練習の区切りと、前回との差の計算 |
| `public/qr.js` | QR コードの生成（オフライン・依存なし） |
| `build-solo.js` | solo.html と共有 JS から単一ファイル版を生成し、キャッシュの版番号を上げる（`node build-solo.js`） |
| `make-icons.js` | PWA アイコン PNG を依存なしで生成（`node make-icons.js`） |
| `seminar-timer-ipad.html` | 単一ファイル版（生成物。Android/Win/Mac 用。iPad は PWA を使う） |
| `.github/workflows/pages.yml` | `public/` を GitHub Pages(HTTPS) へ配信する CI |
| `config.json` / `session.json` | 実行時に保存される設定／進行中の時計（サーバ版・gitignore・端末ごと） |

追加パッケージはありません。Node.js があれば、Mac・Windows・Linux のどれでも `node server.js` で起動できます。OS ごとの違いは `platform.js` にまとめてあります。
