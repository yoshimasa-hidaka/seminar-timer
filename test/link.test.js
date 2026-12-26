#!/usr/bin/env node
// 2台接続（public/link.js）の単体テスト（`node test/link.test.js`）。外部には接続せず、メモリ上の偽の MQTT 中継を使う。
'use strict';
const assert = require('assert');
if (!globalThis.crypto) globalThis.crypto = require('crypto').webcrypto;

// 偽の中継：宛先が一致する相手へ配る。パケットは1バイトずつ届け、分割への耐性も見る
const down = new Set();
const sockets = new Set();
const wire = [];
globalThis.WebSocket = class {
  constructor(url) {
    this.url = url;
    setTimeout(() => { if (down.has(url)) this.onclose(); else { sockets.add(this); this.onopen(); } }, 1);
  }
  deliver(bytes) { setTimeout(() => { for (const b of bytes) this.onmessage({ data: new Uint8Array([b]).buffer }); }, 0); } // 本物と同じく非同期
  send(u8) {
    const b = Buffer.from(u8);
    let i = 1; while (b[i++] & 128);
    const type = b[0] >> 4;
    if (type === 1) this.deliver([0x20, 2, 0, 0]);
    if (type === 8) { this.sub = b.subarray(i + 4, i + 4 + b.readUInt16BE(i + 2)).toString(); this.deliver([0x90, 3, 0, 1, 0]); }
    if (type === 3) {
      wire.push(b.toString('latin1'));
      const topic = b.subarray(i + 2, i + 2 + b.readUInt16BE(i)).toString();
      for (const s of sockets) if (s.url === this.url && s.sub === topic) s.deliver(b);
    }
  }
  close() { sockets.delete(this); }
};
const Link = require('../public/link.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cut = (url) => { down.add(url); for (const s of [...sockets]) if (s.url === url) { sockets.delete(s); s.onclose(); } };

process.exitCode = 1; // 最後まで着いた時だけ成功
(async () => {
  assert.strictEqual(Link.normalize(' ｋ7qm 2xpd'), 'K7QM-2XPD');
  for (const bad of ['', 'K7QM', 'K7QM-2XP0', 'K7QM-2XPDA', null]) assert.strictEqual(Link.normalize(bad), '', String(bad));
  const code = Link.newCode();
  assert.strictEqual(Link.normalize(code), code);

  const got = { c: [], d: [], x: [] };
  const status = [];
  const c = Link.open(code, 'control', { onmessage: (m) => got.c.push(m) });
  const d = Link.open(code, 'display', { onmessage: (m) => got.d.push(m), onstatus: (n) => status.push(n) });
  const x = Link.open(code === 'AAAA-AAAA' ? 'BBBB-BBBB' : 'AAAA-AAAA', 'display', { onmessage: (m) => got.x.push(m) });
  await Promise.all([c.ready, d.ready, x.ready]); await sleep(50);
  assert.deepStrictEqual(status, [1, 2], 'both relays up');

  for (let i = 1; i <= 20; i++) c.postMessage({ i, text: '秘密のメッセージ' });
  d.postMessage({ hello: 1 });
  await sleep(100);
  assert.deepStrictEqual(got.d.map((m) => m.i), Array.from({ length: 20 }, (_, i) => i + 1), 'in order, once each, over two relays');
  assert.deepStrictEqual(got.c, [{ hello: 1 }], 'the other direction, no echo');
  assert.deepStrictEqual(got.x, [], 'another code receives nothing');
  const raw = Buffer.from(wire.join(''), 'latin1').toString();
  assert.ok(!raw.includes('秘密') && !raw.includes(code) && !raw.includes(code.replace('-', '')), 'neither text nor code on the wire');

  cut(Link.BROKERS[0]);
  c.postMessage({ i: 21 }); await sleep(50);
  assert.strictEqual(got.d.at(-1).i, 21, 'one relay down');
  down.clear(); await sleep(2500);
  cut(Link.BROKERS[1]);
  c.postMessage({ i: 22 }); await sleep(50);
  assert.strictEqual(got.d.at(-1).i, 22, 'the first relay came back by itself');
  assert.strictEqual(got.d.length, 22);

  for (const s of sockets) s.onmessage({ data: new Uint8Array([0x30, 255, 255, 255, 255, 255]).buffer }); // 壊れたパケットで落ちない
  c.close(); d.close(); x.close();
  console.log('link OK');
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
