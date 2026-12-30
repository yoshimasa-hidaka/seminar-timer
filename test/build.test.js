#!/usr/bin/env node
// build-solo.js の検査（--check）が、作り直し忘れ・版番号の上げ忘れを見逃さないか。写しの上で確かめる
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
let failed = 0;
function test(name, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'timer-build-'));
  const at = (f) => path.join(dir, f);
  const run = (...a) => spawnSync(process.execPath, [at('build-solo.js'), ...a], { encoding: 'utf8' }).status;
  const edit = (f, a, b) => { const s = fs.readFileSync(at(f), 'utf8'); assert.ok(s.includes(a), `${f}: ${a}`); fs.writeFileSync(at(f), s.replace(a, () => b)); };
  const version = () => Number(fs.readFileSync(at('public/sw.js'), 'utf8').match(/seminar-timer-v(\d+)'/)[1]);
  try {
    for (const f of ['build-solo.js', 'seminar-timer-ipad.html', 'public']) fs.cpSync(path.join(ROOT, f), at(f), { recursive: true });
    fn({ at, run, edit, version }); console.log('ok   ' + name);
  } catch (e) { failed++; console.error('FAIL ' + name + '\n     ' + e.message); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const stale = (t) => { assert.notStrictEqual(t.run('--check'), 0, 'check must fail'); const v = t.version(); assert.strictEqual(t.run(), 0); assert.strictEqual(t.version(), v + 1); assert.strictEqual(t.run('--check'), 0); };
test('the committed files are up to date, and building again changes nothing', (t) => { assert.strictEqual(t.run('--check'), 0); const v = t.version(); t.run(); assert.strictEqual(t.version(), v); });
test('a changed page raises the version once', (t) => { fs.appendFileSync(t.at('public/display.html'), '\n'); stale(t); });
test('a changed service worker raises the version, also on the line of the version', (t) => { t.edit('public/sw.js', "'; //", "'; self.x = 1; //"); stale(t); });
test('a version set back by hand is noticed', (t) => { t.edit('public/sw.js', `-v${t.version()}'`, "-v3'"); assert.notStrictEqual(t.run('--check'), 0); });
test('a file listed in double quotes counts too', (t) => { t.edit('public/sw.js', "'display.html'", '"display.html"'); t.run(); fs.appendFileSync(t.at('public/display.html'), '\n'); stale(t); });
test('binary files are compared byte by byte', (t) => {
  t.edit('public/sw.js', "'icon-192.png'", "'icon-192.png', 'a.gif'"); fs.writeFileSync(t.at('public/a.gif'), Buffer.from([0xff, 1])); t.run();
  fs.writeFileSync(t.at('public/a.gif'), Buffer.from([0x80, 1])); stale(t);
});
test('a script that is not built in is refused, and the single file is left alone', (t) => {
  const before = fs.readFileSync(t.at('seminar-timer-ipad.html'), 'utf8');
  t.edit('public/solo.html', '<script src="view.js"></script>', '<script src="view.js"></script>\n<script src="extra.js"></script>');
  assert.notStrictEqual(t.run(), 0); assert.strictEqual(fs.readFileSync(t.at('seminar-timer-ipad.html'), 'utf8'), before); assert.notStrictEqual(t.run('--check'), 0);
});
console.log(failed ? `${failed} failed` : 'build OK');
process.exit(failed ? 1 : 0);
