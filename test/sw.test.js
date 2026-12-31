#!/usr/bin/env node
// Service Worker（public/sw.js）：更新時に古いファイルを抱え込まないか、サーバ版の画面に古い JS を混ぜないか
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const on = {}, added = [], ORIGIN = 'http://localhost:8080';
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/sw.js'), 'utf8'), {
  URL, Promise, fetch: async () => ({ ok: false }),
  Request: class { constructor(url, o = {}) { this.url = url; this.cache = o.cache || 'default'; } },
  caches: { open: async () => ({ addAll: async (list) => { added.push(...list); }, put: async () => {} }), match: async () => 'cached', keys: async () => [] },
  self: { addEventListener: (k, f) => { on[k] = f; }, skipWaiting() {}, location: { origin: ORIGIN } },
});
const handled = (url, referrer = '', mode = 'no-cors') => { let hit = false; on.fetch({ request: { method: 'GET', mode, url: ORIGIN + url, referrer: referrer && ORIGIN + referrer }, respondWith: () => { hit = true; } }); return hit; };
let failed = 0;
async function test(name, fn) { try { await fn(); console.log('ok   ' + name); } catch (e) { failed++; console.error('FAIL ' + name + '\n     ' + e.message); } }
(async () => {
  await test('the files of a new version are fetched from the network, not from the browser cache', async () => {
    let done; on.install({ waitUntil: (p) => { done = p; } }); await done;
    assert.ok(added.length > 5); assert.deepStrictEqual(added.filter((r) => r.cache !== 'reload').map((r) => r.url || r), []);
  });
  await test('the pages of the PC server and their scripts are left to the server', () => {
    for (const p of ['/control', '/control.html', '/display', '/solo']) { assert.strictEqual(handled(p), false, p); assert.strictEqual(handled('/view.js', p), false, 'view.js from ' + p); }
    assert.strictEqual(handled('/timer-core.js', '/control?x=1'), false);
  });
  await test('a window opened from a page of the PC server is one piece: page and scripts from the same place', () => {
    assert.strictEqual(handled('/display.html?local', '/solo', 'navigate'), handled('/view.js', '/display.html?local'));
  });
  await test('the public page still works offline', () => {
    for (const p of ['/solo.html', '/display.html?r', '/']) { assert.strictEqual(handled(p), true, p); assert.strictEqual(handled('/view.js', p), true, 'view.js from ' + p); }
    assert.strictEqual(handled('/view.js'), true);
  });
  console.log(failed ? `${failed} failed` : 'sw OK');
  process.exit(failed ? 1 : 0);
})();
