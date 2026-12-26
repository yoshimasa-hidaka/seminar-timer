// 2台の端末の公開ページ同士をつなぐ（操作側 ⇄ 表示側）。サーバもアカウントも使わない。
//   - 8文字の番号から「部屋の名前」と「暗号の鍵」を作る。外に出すのは部屋の名前と暗号文だけ。
//   - 誰でも使える公開 MQTT 中継に、2つ同時に送る。動作の保証がない中継なので、片方が止まっても届くようにする。
//   - 使い方は BroadcastChannel と同じ（postMessage / onmessage）。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Link = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
  const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 紛らわしい I O 0 1 を除いた32文字
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const random = (n) => crypto.getRandomValues(new Uint8Array(n));
  const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

  // 暗号機能は HTTPS（と localhost）でしか使えない
  const available = () => typeof WebSocket !== 'undefined' && typeof crypto !== 'undefined' && !!crypto.subtle
    && !(typeof location !== 'undefined' && location.protocol === 'file:');

  // 一定間隔の処理。タブが裏に回るとブラウザは setInterval を1分に1回まで間引くので、間引かれない Worker に刻ませる
  function every(ms, fn) {
    let timer = null;
    const plain = () => { if (timer === null) timer = setInterval(fn, ms); };
    try {
      const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms})`], { type: 'text/javascript' }));
      const w = new Worker(url);
      w.onmessage = () => { if (timer === null) fn(); };
      w.onerror = () => { w.terminate(); plain(); };
      return () => { w.terminate(); clearInterval(timer); };
    } catch (_) { plain(); return () => clearInterval(timer); }
  }

  function newCode() { return show(Array.from(random(8), (b) => ABC[b & 31]).join('')); }
  function show(c) { return c.slice(0, 4) + '-' + c.slice(4); }
  // 入力の揺れ（小文字・全角・空白・ハイフン）を吸収。番号として成り立たなければ ''
  function normalize(text) {
    const c = String(text || '').normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return c.length === 8 && [...c].every((x) => ABC.includes(x)) ? show(c) : '';
  }

  // 部屋の名前は中継上で他人にも見えるので、そこから番号を総当たりしにくいよう重い計算を挟む
  async function derive(code) {
    const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']);
    const bits = new Uint8Array(await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('seminar-timer-link-v1'), iterations: 600000 }, base, 384));
    return { room: hex(bits.slice(0, 16)), key: await crypto.subtle.importKey('raw', bits.slice(16), 'AES-GCM', false, ['encrypt', 'decrypt']) };
  }

  // ---- MQTT 3.1.1 の最小限（QoS 0）----
  const str = (s) => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
  function packet(type, body) {
    const len = [];
    let n = body.length;
    do { len.push((n & 127) | (n > 127 ? 128 : 0)); n >>= 7; } while (n);
    return new Uint8Array([type, ...len, ...body]);
  }
  // 先頭の1パケットを読む。まだ届き切っていなければ null
  function readPacket(buf) {
    let len = 0;
    let i = 1;
    for (let shift = 0; ; shift += 7) {
      if (shift > 21) throw new Error('bad length');
      if (i >= buf.length) return null;
      const b = buf[i++];
      len |= (b & 127) << shift;
      if (b < 128) break;
    }
    if (len > 65536) throw new Error('too long');
    return buf.length < i + len ? null : { type: buf[0] >> 4, body: buf.subarray(i, i + len), rest: buf.slice(i + len) };
  }

  // 中継1つとの接続。切れたら自動でつなぎ直す
  function connect(url, sub, onUp, onDown, onPayload) {
    let ws = null, up = false, stopped = false, wait = 1000, lastIn = 0, lastPing = 0, retryAt = 0;
    function open() {
      let buf = new Uint8Array(0);
      const sock = ws = new WebSocket(url, 'mqtt');
      sock.binaryType = 'arraybuffer';
      lastIn = Date.now();
      sock.onopen = () => sock.send(packet(0x10, [...str('MQTT'), 4, 2, 0, 30, ...str('st' + hex(random(8)))]));
      sock.onmessage = (e) => {
        if (sock !== ws) return;
        lastIn = Date.now();
        try {
          const next = new Uint8Array(e.data);
          const all = new Uint8Array(buf.length + next.length);
          all.set(buf); all.set(next, buf.length); buf = all;
          for (let p; buf.length > 1 && (p = readPacket(buf));) {
            buf = p.rest;
            if (p.type === 2) { // CONNACK
              if (p.body[1] !== 0) throw new Error('refused');
              sock.send(packet(0x82, [0, 1, ...str(sub), 0]));
            } else if (p.type === 9) { // SUBACK
              if (p.body[2] !== 0) throw new Error('refused');
              up = true; wait = 1000; onUp();
            } else if (p.type === 3) { // PUBLISH
              onPayload(p.body.slice(2 + (p.body[0] << 8 | p.body[1])));
            }
          }
        } catch (_) { drop(); }
      };
      sock.onclose = sock.onerror = () => { if (sock === ws) drop(); };
    }
    function drop() {
      const old = ws;
      ws = null;
      if (up) { up = false; onDown(); }
      try { if (old) old.close(); } catch (_) {}
      retryAt = Date.now() + wait;
      wait = Math.min(wait * 2, 15000);
    }
    const stopBeat = every(1000, () => {
      const now = Date.now();
      if (stopped) return;
      if (!ws) { if (now >= retryAt) open(); return; }
      if (now - lastIn > 25000) drop(); // 切れたのに通知が来ない時
      else if (up && now - lastPing >= 10000) { lastPing = now; ws.send(packet(0xc0, [])); }
    });
    open();
    return {
      isUp: () => up,
      publish(topic, payload) { if (up) try { ws.send(packet(0x30, [...str(topic), ...payload])); } catch (_) { drop(); } },
      close() { stopped = true; stopBeat(); drop(); },
    };
  }

  // role: 'control'（操作側）| 'display'（表示側）。自分の出した分が戻らないよう、向きごとに宛先を分ける
  function open(code, role, { onmessage = () => {}, onstatus = () => {} } = {}) {
    const me = hex(random(8));
    const seen = new Map(); // 送り手 → 最後に受けた通し番号（2つの中継から同じものが届く）
    let seq = 0, closed = false, keys = null, conns = [];
    let sending = Promise.resolve(), receiving = Promise.resolve(); // 暗号処理は非同期なので順番を保つ
    const count = () => conns.filter((c) => c.isUp()).length;
    async function receive(payload) {
      try {
        const m = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: payload.slice(0, 12) }, keys.key, payload.slice(12))));
        if (closed || m.from === me || m.role === role || !(m.seq > (seen.get(m.from) || 0))) return;
        if (seen.size > 100) seen.clear();
        seen.set(m.from, m.seq);
        onmessage(m.data, m.from);
      } catch (_) { /* 鍵が違う・壊れている＝無視 */ }
    }
    const ready = derive(code).then((k) => {
      if (closed) return;
      keys = k;
      const other = role === 'control' ? 'display' : 'control';
      conns = BROKERS.map((url) => connect(url, `seminar-timer/${k.room}/${other}`,
        () => onstatus(count(), true), () => onstatus(count(), false), (p) => { receiving = receiving.then(() => receive(p)); }));
    });
    return {
      ready,
      postMessage(data) {
        const text = JSON.stringify({ from: me, role, seq: ++seq, data }); // 呼ばれた時点の内容を送る
        sending = sending.then(async () => {
          if (closed || !count()) return;
          const iv = random(12);
          const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, keys.key, enc.encode(text)));
          for (const c of conns) c.publish(`seminar-timer/${keys.room}/${role}`, [...iv, ...body]);
        }).catch(() => {});
      },
      close() { closed = true; conns.forEach((c) => c.close()); },
    };
  }

  return { BROKERS, every, available, newCode, normalize, open };
});
