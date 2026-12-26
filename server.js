#!/usr/bin/env node
// 研究会 講演タイマー — 依存パッケージ不要（Node 標準ライブラリのみ）
// PC（Mac / Windows / Linux）でこのサーバを起動し、iPad は表示ページ、PC はコントロールページを開く。
// 同期は SSE（Server-Sent Events）。サーバが毎秒、全クライアントへ現在状態を配信する。

const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const Platform = require('./platform.js'); // OS 依存の部分（LAN IP 推定・ブラウザ起動・OS 別の注意）
const TimerCore = require('./public/timer-core.js'); // 状態機械の正本（solo.html と共用）

const PORT = process.env.PORT || 8080;
const PUBLIC = path.join(__dirname, 'public');

// ---- 権威ある状態（サーバが唯一の真実。クライアントは描画するだけ） ----
// 素の状態はコアの既定から。サーバ固有のフィールド（ベル発火 id・LAN IP・port）だけ足す。
const state = Object.assign(TimerCore.defaultState(), {
  bellEvent: { id: Date.now(), type: null, at: 0 }, // id が変わったら1回だけ鳴らす（起動ごとに別の番号から始め、再起動も見分けられる）
  displays: 0,                      // いま生きている表示画面の数（/api/ping が届いているもの）
  lanIp: '',                        // 起動時に確定（コントロールが iPad 用 URL/QR を作るため）
  lanIps: [],                       // LAN IP の候補（先頭が lanIp。iPad から繋がらない時に操作画面で選び直す）
  port: 0,
});

const clients = new Set(); // SSE 接続中の response 群

const { clampSec, normalizePresets } = TimerCore; // loadConfig 用（型/範囲の矯正）

// ---- 設定の永続化（config.json に保存し再起動で復元。走行中の時計は下の session.json）----
const DATA_DIR = process.env.SEMINAR_DATA_DIR || __dirname; // テストは別の場所を指定する
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const CONFIG_KEYS = TimerCore.CONFIG_KEYS; // 保存対象キー（コアと共用＝ドリフト防止）
// config.json は手編集/破損もありうるので、ロード時に型・範囲を検証（不正値は既定のまま＝fail-closed）
function loadConfig() {
  let data = null;
  try { data = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8')); } catch (_) {}
  if (data && typeof data === 'object') {
    const sec = (v) => { const n = Number(v); return Number.isFinite(n) ? clampSec(n) : null; };
    const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : null; };
    let x;
    if ((x = sec(data.talkSec)) != null) state.talkSec = Math.max(60, x);
    if ((x = sec(data.qaSec)) != null) state.qaSec = x;
    if ((x = sec(data.talkWarnSec)) != null) state.talkWarnSec = x;
    if ((x = sec(data.talkWarn2Sec)) != null) state.talkWarn2Sec = x;
    if ((x = num(data.volume, 0, 1)) != null) state.volume = x;
    if ((x = num(data.pitch, 0.25, 4)) != null) state.pitch = x;
    if ((x = num(data.bellGap, 0.5, 3)) != null) state.bellGap = x;
    if (TimerCore.SOUNDS.includes(data.bellSound)) state.bellSound = data.bellSound;
    if (typeof data.ipadBell === 'boolean') state.ipadBell = data.ipadBell;
    if (['ja', 'en'].includes(data.lang)) state.lang = data.lang;
    if (['phase', 'total'].includes(data.clockScope)) state.clockScope = data.clockScope;
    if (typeof data.autoQa === 'boolean') state.autoQa = data.autoQa;
    const ps = normalizePresets(data.presets);
    if (ps) state.presets = ps;
  }
  state.remainingSec = state.talkSec; // 復元した持ち時間で待機状態に
}
let saveTimer = null;
function saveConfig() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const out = {};
    for (const k of CONFIG_KEYS) out[k] = state[k];
    fs.writeFile(CONFIG_FILE, JSON.stringify(out, null, 2), () => {});
  }, 400); // デバウンス
}
loadConfig();

// ---- 進行中の時計（session.json）。サーバが落ちても、すぐ起動し直せば続きから動く ----
const SESSION_FILE = path.join(DATA_DIR, 'session.json');
const RESTORE_WITHIN_MS = 10 * 60 * 1000; // これより長く止まっていたら別の講演とみなし、復元しない
// 二重起動：別のサーバが時計を動かしている間は、その記録に触らない（動作中は10秒ごとに savedAt が更新される）
function usedByOther(s) {
  return s && s.phase !== 'idle' && s.pid !== process.pid && Date.now() - s.savedAt < 30000 && isAlive(s.pid);
}
function readSession() {
  try { return JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8')); } catch (_) { return null; }
}
function saveSession() {
  if (usedByOther(readSession())) return;
  const { phase, segment, remainingSec, talkLeftSec, talkEndRung, message, tickAt } = state;
  try {
    fs.writeFileSync(SESSION_FILE + '.tmp', JSON.stringify({ phase, segment, remainingSec, talkLeftSec, talkEndRung, message, tickAt, savedAt: Date.now(), pid: process.pid }));
    fs.renameSync(SESSION_FILE + '.tmp', SESSION_FILE);
  } catch (_) { /* 書けない場所なら復元できないだけ */ }
}
function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}
function loadSession() {
  const s = readSession();
  if (!s || !['running', 'paused'].includes(s.phase) || !['talk', 'qa'].includes(s.segment)) return false;
  if (![s.remainingSec, s.talkLeftSec, s.tickAt, s.savedAt, s.pid].every(Number.isInteger)) return false;
  const down = Date.now() - s.savedAt;
  if (down < 0 || down > RESTORE_WITHIN_MS) return false;
  if (usedByOther(s)) return false;
  const { phase, segment, remainingSec, talkLeftSec, tickAt } = s;
  Object.assign(state, { phase, segment, remainingSec, talkLeftSec, tickAt, talkEndRung: !!s.talkEndRung, message: String(s.message || '').slice(0, 200) });
  return true;
}
const restored = loadSession();
setInterval(() => { if (state.phase !== 'idle') saveSession(); }, 10000);

// ---- 表示画面の生存確認。SSE の切断は Wi-Fi が落ちると数分気づけないので、表示側から数秒ごとに知らせてもらう ----
const displays = new Map(); // 表示画面の id → 最後に届いた時刻
function countDisplays() {
  const now = Date.now();
  for (const [id, at] of displays) if (now - at > 8000) displays.delete(id);
  return displays.size;
}

function snapshot() {
  return JSON.stringify({ ...state, serverTime: Date.now() });
}

let lastBroadcast = 0;
function broadcast() {
  lastBroadcast = Date.now();
  const data = `data: ${snapshot()}\n\n`;
  for (const res of clients) {
    try { res.write(data); } catch (_) { /* 切断は次の tick で掃除 */ }
  }
}

function ringBell(type) {
  state.bellEvent = { id: state.bellEvent.id + 1, type, at: Date.now() };
}

// ---- tick：コアが実時刻に合わせて進め、跨いだしきい値のベル名を返す ----
// 秒が変わったら配信。待機中も2秒ごとに送り、クライアントが切断に気づけるようにする。
setInterval(() => {
  const before = state.tickAt;
  const bells = TimerCore.tick(state);
  for (const b of bells) ringBell(b);
  if (bells.length) saveSession(); // 直後に落ちても、再起動で同じベルを鳴らさない
  const n = countDisplays();
  const changed = state.tickAt !== before || n !== state.displays;
  state.displays = n;
  if (changed || Date.now() - lastBroadcast >= 2000) broadcast();
}, 200);

// ---- コマンド処理（コントロールページからの POST）。状態機械はコアに委譲 ----
function applyCommand(cmd) {
  const { ok, bells, persist } = TimerCore.applyCommand(state, cmd);
  if (!ok) return false;
  for (const b of bells) ringBell(b);
  if (persist) saveConfig(); // 設定変更は永続化
  saveSession();
  broadcast();
  return true;
}

// ---- HTTP ルーティング ----
const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  // SSE ストリーム
  if (url.pathname === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });
    res.write(`data: ${snapshot()}\n\n`); // 接続直後に現状を1回
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }

  // 表示画面の生存確認
  if (url.pathname === '/api/ping' && req.method === 'POST') {
    const id = (url.searchParams.get('id') || '').slice(0, 40);
    if (id && (displays.has(id) || displays.size < 100)) displays.set(id, Date.now());
    req.resume();
    res.writeHead(204); res.end();
    return;
  }

  // コマンド受信
  if (url.pathname === '/api/cmd' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 1e5) req.destroy(); });
    req.on('end', () => {
      try {
        const ok = applyCommand(JSON.parse(body || '{}'));
        res.writeHead(ok ? 200 : 400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: String(e) }));
      }
    });
    return;
  }

  // 静的ファイル（/ は display へ）
  let file = url.pathname === '/' ? '/display.html' : url.pathname;
  if (file === '/control') file = '/control.html';
  if (file === '/display') file = '/display.html';
  if (file === '/solo') file = '/solo.html'; // iPad 単体モード（同期不要・ローカル完結）
  const full = path.join(PUBLIC, path.normalize(file));
  if (!full.startsWith(PUBLIC)) { res.writeHead(403); res.end('forbidden'); return; }
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    const ext = path.extname(full);
    const type = ext === '.html' ? 'text/html; charset=utf-8'
      : ext === '.js' ? 'text/javascript'
      : ext === '.css' ? 'text/css'
      : ext === '.png' ? 'image/png'
      : ext === '.webmanifest' ? 'application/manifest+json'
      : 'application/octet-stream';
    // no-cache＝更新後に古い HTML/JS が残らないよう毎回再検証させる
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// LAN IP の推定は platform.js（OS 別の既定経路＋名前のヒューリスティクス）。候補は全部クライアントへ渡す。
function updateLanIp() {
  const found = Platform.detectLanIp();
  state.lanIp = found.ip;
  state.lanIps = found.candidates.map((c) => c.address);
  return found;
}
function netKey() {
  return Object.values(os.networkInterfaces()).flat().filter((a) => !a.internal && (a.family === 'IPv4' || a.family === 4)).map((a) => a.address).join();
}

function onListen() {
  const port = server.address().port;
  state.port = port;
  const { ip, candidates } = updateLanIp();
  // 起動後に Wi-Fi やテザリングを切り替えたら、操作画面の URL・QR も追従させる
  let nets = netKey();
  setInterval(() => {
    const key = netKey();
    if (key === nets) return;
    nets = key;
    console.log(`  ネットワークが変わりました → iPad（表示）：http://${updateLanIp().ip}:${port}/display`);
    broadcast();
  }, 3000);
  const ctlUrl = `http://localhost:${port}/control`;
  console.log('======================================================');
  console.log('  研究会 講演タイマー — 起動しました');
  console.log('------------------------------------------------------');
  console.log(`  操作画面（この PC） ：${ctlUrl}`);
  console.log('                        ↑ブラウザが自動で開かなければ、この URL を手で開いてください');
  console.log(`  iPad（表示）        ：http://${ip}:${port}/display`);
  console.log('                        ↑操作画面の上部に QR も出ます');
  console.log(`  別の PC から操作    ：http://${ip}:${port}/control`);
  console.log('                        ↑同じ Wi-Fi なら何台でも開けて同期します（QR は操作画面の詳細に）');
  if (candidates.length > 1) {
    console.log(`  他の IP の候補      ：${candidates.slice(1).map((c) => `${c.address} (${c.name})`).join(', ')}`);
    console.log('                        iPad から繋がらない時は、操作画面の QR の下で切り替えられます');
  }
  console.log('------------------------------------------------------');
  console.log('  iPad と PC は同じ Wi-Fi（または PC／iPad のテザリング）に。');
  for (const line of Platform.startupNotes()) console.log(line);
  if (restored) console.log('  前回の続きから再開しました（やり直すなら操作画面の「次の講演へ」）。');
  console.log('  終了：このウィンドウで Ctrl+C（またはウィンドウを閉じる）。');
  console.log('======================================================');
  // 操作画面を既定ブラウザで自動オープン（open / start / xdg-open）。テスト時は SEMINAR_NO_OPEN=1 で抑止。
  if (!process.env.SEMINAR_NO_OPEN) Platform.openBrowser(ctlUrl);
}

// ポートが使用中なら自動で次を試す（二重起動・競合でクラッシュさせない）
function startListen(port, triesLeft) {
  const onErr = (e) => {
    if (e.code === 'EADDRINUSE' && triesLeft > 0) {
      console.log(`  ポート ${port} は使用中 → ${port + 1} を試します…`);
      startListen(port + 1, triesLeft - 1);
    } else {
      console.error('起動に失敗しました:', e.message);
      process.exit(1);
    }
  };
  server.once('error', onErr);
  server.listen(port, () => { server.removeListener('error', onErr); onListen(); });
}
startListen(Number(PORT), 10);
