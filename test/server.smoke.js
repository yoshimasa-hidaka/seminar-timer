#!/usr/bin/env node
// server.js の起動確認（`node test/server.smoke.js`）。どの OS でも：
//   起動ログに URL が出る → 各ページが 200 → SSE の最初のイベントに lanIp/lanIps/port が入っている
//   → コマンド POST が効く（start → running）→ 終了。設定の保存先は一時フォルダ。
'use strict';
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const fs = require('fs');
const os = require('os');
const assert = require('assert');

const root = path.join(__dirname, '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seminar-timer-')); // 手元の設定・進行中の時計に触らない
let child;
let out = '';
let done = false;
const deadline = setTimeout(() => fail('server did not print its URL within 20 s'), 20000);
function fail(msg) {
  console.error('FAIL:', msg);
  console.error('--- server output ---\n' + out);
  try { child.kill(); } catch (_) {}
  process.exit(1);
}
// サーバを起動し、使われたポートを返す（PORT=0 → 空きポートを OS に選ばせる）
function launch() {
  return new Promise((resolve) => {
    out = '';
    child = spawn(process.execPath, ['server.js'], {
      cwd: root,
      env: { ...process.env, PORT: '0', SEMINAR_NO_OPEN: '1', SEMINAR_DATA_DIR: dataDir },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stderr.on('data', (d) => { out += d; });
    child.stdout.on('data', (d) => {
      out += d;
      const m = /http:\/\/localhost:(\d+)\/control/.exec(out);
      if (m) resolve(Number(m[1]));
    });
    child.on('exit', (code) => { if (!done) fail(`server exited early (code ${code})`); });
  });
}
// 強制終了して起動し直す。between で session.json に細工できる
async function relaunch(between = () => {}) {
  child.removeAllListeners('exit');
  const gone = new Promise((r) => child.once('exit', r));
  child.kill('SIGKILL');
  await gone;
  between();
  return launch();
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
launch().then(run).catch((e) => fail(e && e.stack ? e.stack : String(e)));

function request(port, method, p, body, raw = false) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: p, method, headers: body ? { 'Content-Type': 'application/json' } : {} }, (res) => {
      let b = '';
      res.on('data', (c) => { b += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: b, type: res.headers['content-type'] || '' }));
    });
    req.on('error', reject);
    if (body) req.write(raw ? body : JSON.stringify(body));
    req.end();
  });
}
// SSE：最初の `data:` 行を読んだら切る
function firstEvent(port) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/events' }, (res) => {
      let b = '';
      res.on('data', (c) => {
        b += c;
        const m = /^data: (.*)\n\n/m.exec(b);
        if (m) { req.destroy(); resolve(JSON.parse(m[1])); }
      });
    });
    req.on('error', (e) => { if (e.code !== 'ECONNRESET') reject(e); });
  });
}

async function run(port) {
  for (const p of ['/', '/control', '/display', '/solo', '/control.html']) {
    const r = await request(port, 'GET', p);
    assert.strictEqual(r.status, 200, `${p} → ${r.status}`);
    assert.ok(r.type.startsWith('text/html'), `${p} content-type ${r.type}`);
  }
  for (const p of ['/timer-core.js', '/view.js', '/bell.js', '/link.js', '/qr.js', '/manifest.webmanifest', '/icon-512.png']) {
    assert.strictEqual((await request(port, 'GET', p)).status, 200, p);
  }
  assert.strictEqual((await request(port, 'GET', '/nope.html')).status, 404);
  assert.notStrictEqual((await request(port, 'GET', '/../server.js')).status, 200, 'must not serve outside public/');
  assert.notStrictEqual((await request(port, 'GET', '/..%2fserver.js')).status, 200, 'must not serve outside public/ (encoded)');

  assert.strictEqual((await request(port, 'GET', '//')).status, 400, 'a malformed path does not stop the server');

  const ev = await firstEvent(port);
  assert.strictEqual(ev.port, port, 'state.port');
  assert.ok(typeof ev.lanIp === 'string' && ev.lanIp.length > 0, 'lanIp present');
  assert.ok(Array.isArray(ev.lanIps), 'lanIps is an array');
  if (ev.lanIps.length) assert.strictEqual(ev.lanIps[0], ev.lanIp, 'lanIp is the first candidate'); else assert.strictEqual(ev.lanIp, 'localhost');
  assert.ok(/^(localhost|\d{1,3}(\.\d{1,3}){3})$/.test(ev.lanIp), `lanIp shape: ${ev.lanIp}`);
  assert.strictEqual(ev.phase, 'idle');

  const r1 = await request(port, 'POST', '/api/cmd', { action: 'start' });
  assert.strictEqual(r1.status, 200, 'start accepted');
  const ev2 = await firstEvent(port);
  assert.strictEqual(ev2.phase, 'running', 'start → running');
  assert.strictEqual((await request(port, 'POST', '/api/cmd', { action: 'no-such-action' })).status, 400, 'unknown action → 400');
  assert.strictEqual((await request(port, 'POST', '/api/cmd', null)).status, 400, 'empty body → 400 (no action)');
  assert.strictEqual((await request(port, 'POST', '/api/cmd', '{not json', true)).status, 400, 'malformed JSON → 400');

  assert.ok(/研究会 講演タイマー — 起動しました/.test(out), 'startup banner');
  assert.ok(!/ブラウザを自動で開きました/.test(out), 'no false "browser opened" claim');
  // 日本語が通信の途中で分かれて届いても壊れない
  await new Promise((resolve, reject) => {
    const body = Buffer.from(JSON.stringify({ action: 'message', text: 'A講演🙂Z' }));
    const req = http.request({ host: '127.0.0.1', port, path: '/api/cmd', method: 'POST' }, (res) => { res.resume(); res.on('end', resolve); });
    req.on('error', reject);
    const cut = body.indexOf(Buffer.from('講')) + 1;
    req.write(body.subarray(0, cut));
    setTimeout(() => req.end(body.subarray(cut)), 100);
  });
  assert.strictEqual((await firstEvent(port)).message, 'A講演🙂Z', 'split UTF-8');

  // 表示画面の数：ping が届いている間だけ数える
  assert.strictEqual((await firstEvent(port)).displays, 0, 'no display yet');
  assert.strictEqual((await request(port, 'POST', '/api/ping?id=a')).status, 204);
  await request(port, 'POST', '/api/ping?id=a');
  await sleep(500);
  assert.strictEqual((await firstEvent(port)).displays, 1, 'same id counts once');

  // ベルが鳴ったらすぐ保存する（直後に落ちても、再起動で同じベルを鳴らさない）
  const session = path.join(dataDir, 'session.json');
  const saved = () => JSON.parse(fs.readFileSync(session, 'utf8'));
  await request(port, 'POST', '/api/cmd', { action: 'adjust', deltaSec: 1 - (await firstEvent(port)).remainingSec });
  await sleep(1600);
  assert.ok(saved().segment === 'qa', `saved on the bell: ${JSON.stringify(saved())}`); // 標準では、時間で質疑へ移る
  await request(port, 'POST', '/api/cmd', { action: 'segment', to: 'talk' });
  await request(port, 'POST', '/api/cmd', { action: 'adjust', deltaSec: 1200 });

  // 進行中に落ちても続きから：残り時間・メッセージが戻り、止まっていた時間も数える
  await request(port, 'POST', '/api/cmd', { action: 'message', text: 'hello' });
  const before = await firstEvent(port);
  const edit = (f) => () => { const s = JSON.parse(fs.readFileSync(session, 'utf8')); f(s); fs.writeFileSync(session, JSON.stringify(s)); };
  let p2 = await relaunch(edit((s) => { s.tickAt -= 60000; s.savedAt -= 60000; }));
  await sleep(500);
  let st = await firstEvent(p2);
  assert.strictEqual(st.phase, 'running', 'restored');
  assert.strictEqual(st.message, 'hello');
  assert.ok(before.remainingSec - st.remainingSec >= 60 && before.remainingSec - st.remainingSec < 80, `downtime counted: ${before.remainingSec} → ${st.remainingSec}`);
  assert.notStrictEqual(st.bellEvent.id, before.bellEvent.id, 'restart is distinguishable');
  // 復元しない場合：古い／壊れている／別のサーバが使用中
  for (const [why, f] of [
    ['old', edit((s) => { s.savedAt -= 11 * 60000; })],
    ['garbage', () => fs.writeFileSync(session, '{"phase":"running"')],
    ['bad types', edit((s) => { s.remainingSec = '9'; })],
    ['in use', edit((s) => { s.pid = process.pid; })],
  ]) {
    await request(p2, 'POST', '/api/cmd', { action: 'start' });
    p2 = await relaunch(f);
    st = await firstEvent(p2);
    assert.strictEqual(st.phase, 'idle', `not restored: ${why}`);
  }

  // 別のサーバが使用中の session.json は上書きしない
  await request(p2, 'POST', '/api/cmd', { action: 'clearMessage' });
  assert.strictEqual(saved().pid, process.pid, 'session of a live server kept');

  console.log(`smoke OK on ${process.platform} (port ${port}) lanIp=${ev.lanIp} candidates=${JSON.stringify(ev.lanIps)}`);
  done = true;
  clearTimeout(deadline);
  child.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
  process.exit(0);
}
