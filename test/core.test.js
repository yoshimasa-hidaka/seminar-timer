#!/usr/bin/env node
// 状態機械（public/timer-core.js）の単体テスト（`node test/core.test.js`）。時刻は引数で渡すので待ち時間なし。
'use strict';
const assert = require('assert');
const T = require('../public/timer-core.js');

const T0 = 1_800_000_000_000;
let failed = 0;
function test(name, fn) {
  try { fn(); console.log('ok   ' + name); } catch (e) { failed++; console.error('FAIL ' + name + '\n     ' + e.message); }
}
// 走行中のタイマー（講演20分・質疑10分・予鈴5分前）を作る
function running(over = {}) {
  const s = Object.assign(T.defaultState(), over);
  T.applyCommand(s, { action: 'start' }, T0);
  return s;
}
const pick = (s) => [s.phase, s.segment, s.remainingSec];
const eq = assert.deepStrictEqual;

test('one second at a time: warn at 5:00, 2 bells at 0', () => {
  const s = running(); const rung = [];
  for (let i = 1; i <= 1200; i++) for (const b of T.tick(s, T0 + i * 1000)) rung.push([i, b]);
  eq(rung, [[900, 'warn'], [1200, 'talkEnd']]);
});
test('manual (default): the talk overruns visibly instead of switching to Q&A', () => {
  const s = running({ remainingSec: 1 });
  eq(T.tick(s, T0 + 1000), ['talkEnd']);
  eq(T.tick(s, T0 + 84000), []);
  eq(pick(s), ['running', 'talk', -83]);
});
test('manual: Q&A starts with the overrun deducted, and 2 bells are not repeated', () => {
  const s = running({ remainingSec: 1 });
  T.tick(s, T0 + 1000); T.tick(s, T0 + 84000);
  eq(T.applyCommand(s, { action: 'segment', to: 'qa' }, T0 + 84000).bells, []);
  eq(pick(s), ['running', 'qa', 517]);
});
test('manual: 3 bells when the overrun eats the whole Q&A, once', () => {
  const s = running({ remainingSec: -599 });
  eq(T.tick(s, T0 + 1000), ['final']);
  eq(T.applyCommand(s, { action: 'segment', to: 'qa' }, T0 + 1000).bells, []);
  eq(T.tick(s, T0 + 5000), []);
  eq(pick(s), ['running', 'qa', -4]);
});
test('auto: switches to Q&A at 0 as before', () => {
  const s = running({ remainingSec: 1, autoQa: true });
  eq(T.tick(s, T0 + 1000), ['talkEnd']);
  eq(pick(s), ['running', 'qa', 600]);
});
test('no Q&A: 3 bells at the end of the talk; "to Q&A" is ignored', () => {
  const s = running({ remainingSec: 1, qaSec: 0 });
  eq(T.tick(s, T0 + 1000), ['final']);
  eq(T.applyCommand(s, { action: 'segment', to: 'qa' }, T0 + 1000).bells, []);
  eq(pick(s), ['running', 'talk', 0]);
});
test('leaving early: full Q&A with 2 bells', () => {
  const s = running({ remainingSec: 400 });
  eq(T.applyCommand(s, { action: 'segment', to: 'qa' }, T0).bells, ['talkEnd']);
  eq(pick(s), ['running', 'qa', 600]);
});
test('Q by mistake, then back: the talk clock is as if Q had not been pressed', () => {
  const s = running({ remainingSec: 400 });
  T.applyCommand(s, { action: 'segment', to: 'qa' }, T0);
  T.applyCommand(s, { action: 'segment', to: 'talk' }, T0 + 7000);
  eq(pick(s), ['running', 'talk', 393]);
});
test('T by mistake during Q&A, then back: the Q&A clock carries on, no second bell', () => {
  const s = running({ remainingSec: 400 });
  T.applyCommand(s, { action: 'segment', to: 'qa' }, T0);
  T.applyCommand(s, { action: 'segment', to: 'talk' }, T0 + 300000);
  eq(T.applyCommand(s, { action: 'segment', to: 'qa' }, T0 + 302000).bells, []);
  eq(pick(s), ['running', 'qa', 298]);
});
test('Q by mistake, talk goes on, then Q for real: full Q&A with 2 bells', () => {
  const s = running({ remainingSec: 400 });
  T.applyCommand(s, { action: 'segment', to: 'qa' }, T0);
  T.applyCommand(s, { action: 'segment', to: 'talk' }, T0 + 5000);
  eq(T.applyCommand(s, { action: 'segment', to: 'qa' }, T0 + 200000).bells, ['talkEnd']);
  eq(pick(s), ['running', 'qa', 600]);
});
test('if the end of the talk was crossed silently, 2 bells ring on moving to Q&A', () => {
  const s = running({ remainingSec: 30 });
  T.applyCommand(s, { action: 'pause' }, T0);
  T.applyCommand(s, { action: 'adjust', deltaSec: -60 }, T0);
  T.applyCommand(s, { action: 'start' }, T0);
  eq(T.applyCommand(s, { action: 'segment', to: 'qa' }, T0).bells, ['talkEnd']);
});
test('auto: -1 min past zero while paused waits for the resume, then rings and moves to Q&A', () => {
  const s = running({ remainingSec: 30, autoQa: true });
  T.applyCommand(s, { action: 'pause' }, T0);
  T.applyCommand(s, { action: 'adjust', deltaSec: -60 }, T0);
  eq(pick(s), ['paused', 'talk', -30]);
  eq(T.applyCommand(s, { action: 'start' }, T0).bells, ['talkEnd']);
  eq(pick(s), ['running', 'qa', 570]);
});
test('a restored session can still undo "back to talk"', () => {
  const s = running({ remainingSec: 400 });
  T.applyCommand(s, { action: 'segment', to: 'qa' }, T0);
  T.applyCommand(s, { action: 'segment', to: 'talk' }, T0 + 300000);
  const r = T.defaultState();
  assert.ok(T.restoreSession(r, JSON.parse(JSON.stringify(T.saveSession(s, T0 + 300000))), T0 + 301000));
  eq(T.applyCommand(r, { action: 'segment', to: 'qa' }, T0 + 303000).bells, []);
  eq(pick(r), ['running', 'qa', 297]);
  const bad = Object.assign(T.saveSession(s, T0), { qaUndo: { qa: 'x', talk: 1 } });
  assert.ok(T.restoreSession(r, bad, T0));
  eq(r.qaUndo, null);
});
test('Q again during Q&A, or T again during the talk, does nothing', () => {
  const s = running({ segment: 'qa', remainingSec: 200 });
  eq(T.applyCommand(s, { action: 'segment', to: 'qa' }, T0).bells, []);
  eq(s.remainingSec, 200);
  const u = running({ remainingSec: 200 });
  T.applyCommand(u, { action: 'segment', to: 'talk' }, T0);
  eq(u.remainingSec, 200);
});
test('-1 min across zero acts like time passing', () => {
  const s = running({ remainingSec: 30 });
  eq(T.applyCommand(s, { action: 'adjust', deltaSec: -60 }, T0).bells, ['talkEnd']);
  eq(pick(s), ['running', 'talk', -30]);
  const a = running({ remainingSec: 30, autoQa: true });
  eq(T.applyCommand(a, { action: 'adjust', deltaSec: -60 }, T0).bells, ['talkEnd']);
  eq(pick(a), ['running', 'qa', 570]);
});
test('adjusting while paused is silent; +1 min rings nothing', () => {
  const s = running({ remainingSec: 30 });
  T.applyCommand(s, { action: 'pause' }, T0);
  eq(T.applyCommand(s, { action: 'adjust', deltaSec: -60 }, T0).bells, []);
  const u = running({ remainingSec: -30 });
  eq(T.applyCommand(u, { action: 'adjust', deltaSec: 60 }, T0).bells, []);
  eq(u.remainingSec, 30);
});
test('reset clears the message; changing times while idle keeps it', () => {
  const s = running({ message: 'x' });
  T.applyCommand(s, { action: 'reset' }, T0);
  eq([s.message, ...pick(s)], ['', 'idle', 'talk', 1200]);
  s.message = 'break';
  T.applyCommand(s, { action: 'set', talkMin: 15 }, T0);
  eq(s.message, 'break');
});
test('a frozen page catches up with the wall clock', () => {
  const s = running();
  T.tick(s, T0 + 1000); T.tick(s, T0 + 61400);
  eq(s.remainingSec, 1139);
  T.tick(s, T0 + 62000);            // 端数を失わない
  eq(s.remainingSec, 1138);
});
test('frozen up to 90 s: only the last bell; longer: silent', () => {
  const s = running({ remainingSec: 310, talkWarn2Sec: 290 });
  eq(T.tick(s, T0 + 60000), ['warn']);
  const u = running({ remainingSec: 310 });
  eq(T.tick(u, T0 + 3600000), []);
  eq(u.remainingSec, 310 - 3600);
});
test('pausing right after a freeze still counts the frozen time', () => {
  const s = running();
  T.applyCommand(s, { action: 'pause' }, T0 + 30000);
  eq(pick(s), ['paused', 'talk', 1170]);
  T.applyCommand(s, { action: 'start' }, T0 + 500000);   // 停止中の時間は数えない
  T.tick(s, T0 + 501000);
  eq(s.remainingSec, 1169);
});
test('the system clock stepping back never adds time', () => {
  const s = running();
  T.tick(s, T0 - 3600000);
  eq(s.remainingSec, 1200);
  T.tick(s, T0 - 3600000 + 1000);
  eq(s.remainingSec, 1199);
});
test('start while running does not lose the current second', () => {
  const s = running();
  T.applyCommand(s, { action: 'start' }, T0 + 900);
  T.tick(s, T0 + 1000);
  eq(s.remainingSec, 1199);
});
test('autoQa is a saved setting, off by default', () => {
  const s = T.defaultState();
  eq(s.autoQa, false);
  eq(T.applyCommand(s, { action: 'setAutoQa', on: true }, T0).persist, true);
  eq(s.autoQa, true);
  assert.ok(T.CONFIG_KEYS.includes('autoQa'));
});
console.log(failed ? `${failed} failed` : 'core OK');
process.exit(failed ? 1 : 0);
