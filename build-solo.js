#!/usr/bin/env node
// 公開ファイルの仕上げ。public/ を直したら `node build-solo.js` を実行する。
//   1. public/sw.js の版番号：配るファイルの中身が変わっていたら1つ上げる（上げないと端末に古い版が残る）
//   2. 単一ファイル版 seminar-timer-ipad.html を作り直す
// `node build-solo.js --check` は何も書き換えず、実行し忘れがあれば失敗する（CI で使う）。
//
// iPad 単体モードの「1ファイル完結 HTML」を生成する。
// public/solo.html の <script src="timer-core.js"> / <script src="bell.js"> を実体で埋め込み、
// 外部依存ゼロの単一 .html を作る＝Node もサーバも無い iPad に AirDrop/メールで渡してそのまま開ける。
// 正本は public/ 側のファイル。これは派生物（編集はせず、ソースを直したら再生成すること）。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PUB = path.join(__dirname, 'public');
const OUT = path.join(__dirname, 'seminar-timer-ipad.html');
const SW = path.join(PUB, 'sw.js');
const CHECK = process.argv.includes('--check');
const lf = (s) => s.replace(/\r\n/g, '\n'); // Windows で checkout しても同じ結果にする

// 配るファイル（sw.js の ASSETS）と sw.js 自身の指紋。sw.js の版番号と指紋の行は、比べる対象から外す
const STAMP = /const CACHE = 'seminar-timer-v(\d+)';(.*)\nconst CONTENT = '([0-9a-f]*)';/;
function stampServiceWorker() {
  const sw = lf(fs.readFileSync(SW, 'utf8')), m = sw.match(STAMP), list = sw.match(/const ASSETS = \[([\s\S]*?)\];/);
  if (!m || !list) { console.error('! sw.js の CACHE・CONTENT・ASSETS が読めません'); process.exit(1); }
  const h = crypto.createHash('sha256').update(sw.replace(STAMP, ''));
  for (const [, name] of list[1].matchAll(/'([^']+)'/g)) {
    const buf = fs.readFileSync(path.join(PUB, name));
    h.update('\0' + name + '\0').update(name.endsWith('.png') ? buf : lf(buf.toString('utf8')));
  }
  const content = h.digest('hex').slice(0, 16);
  if (content === m[3]) return true;
  if (CHECK) return false;
  const v = Number(m[1]) + 1;
  fs.writeFileSync(SW, sw.replace(STAMP, () => `const CACHE = 'seminar-timer-v${v}';${m[2]}\nconst CONTENT = '${content}';`));
  console.log(`✓ sw.js の版を v${v} に上げました`);
  return true;
}
const swFresh = stampServiceWorker();

let html = lf(fs.readFileSync(path.join(PUB, 'solo.html'), 'utf8'));

function inline(srcName) {
  const code = lf(fs.readFileSync(path.join(PUB, srcName), 'utf8'));
  const tag = `<script src="${srcName}"></script>`;
  if (!html.includes(tag)) { console.error(`! ${tag} が solo.html に見つかりません`); process.exit(1); }
  // 埋め込むコードに </script> は含まれない前提（含まれれば早期エラー）
  if (/<\/script>/i.test(code)) { console.error(`! ${srcName} に </script> が含まれ inline 不可`); process.exit(1); }
  html = html.replace(tag, () => `<script>\n/* ==== inlined: ${srcName} ==== */\n${code}\n</script>`); // 関数で渡す＝コード中の $ を置換記号と解釈させない
}

inline('timer-core.js');
inline('view.js');
inline('bell.js');
inline('qr.js');
inline('link.js');
inline('program.js');
inline('practice.js');

const banner = '<!-- このファイルは build-solo.js が public/solo.html + timer-core.js + bell.js から自動生成した単一ファイル版です。\n'
  + '     編集せず、ソース（public/）を直して `node build-solo.js` で再生成してください。 -->\n';
html = html.replace(/^<!DOCTYPE html>/i, '<!DOCTYPE html>\n' + banner);

if (CHECK) {
  const outFresh = fs.existsSync(OUT) && lf(fs.readFileSync(OUT, 'utf8')) === html;
  if (!swFresh) console.error('! 配るファイルが変わったのに、sw.js の版番号が上がっていません');
  if (!outFresh) console.error('! seminar-timer-ipad.html が最新ではありません');
  if (!swFresh || !outFresh) { console.error('  node build-solo.js を実行して、結果も commit してください'); process.exit(1); }
  console.log('build OK');
  process.exit(0);
}
fs.writeFileSync(OUT, html);
const externals = (html.match(/<script[^>]*\ssrc=/g) || []).length;
console.log(`✓ 生成: ${path.relative(process.cwd(), OUT)}  (${(html.length / 1024).toFixed(0)} KB, 外部スクリプト参照=${externals})`);
if (externals !== 0) { console.error('! 外部参照が残っています（単一ファイルになっていない）'); process.exit(1); }
