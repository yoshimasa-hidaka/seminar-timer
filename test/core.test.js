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
  const s = Object.assign(T.defaultState(), { autoQa: false }, over); // 手動の動きを調べるテストが多い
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
test('manual: the talk overruns visibly instead of switching to Q&A', () => {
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
  eq(T.applyCommand(s, { action: 'segment', to: 'qa' }, T0).bells, ['talkEnd']);
});
test('if a deadline was crossed while paused, the resume rings it once (the last one only)', () => {
  for (const [autoQa, delta, bell] of [[false, -60, 'talkEnd'], [true, -60, 'talkEnd'], [false, -900, 'final'], [true, -900, 'final']]) {
    const s = running({ remainingSec: 30, autoQa });
    T.applyCommand(s, { action: 'pause' }, T0);
    T.applyCommand(s, { action: 'adjust', deltaSec: delta }, T0);
    eq(T.applyCommand(s, { action: 'start' }, T0).bells, [bell]);
    eq(T.tick(s, T0 + 5000), []);
    T.applyCommand(s, { action: 'pause' }, T0 + 5000);
    eq(T.applyCommand(s, { action: 'start' }, T0 + 5000).bells, []);
  }
});
test('coming back to an already expired Q&A rings 3 bells', () => {
  const s = running({ remainingSec: 60, qaSec: 3 });
  T.applyCommand(s, { action: 'segment', to: 'qa' }, T0);
  T.applyCommand(s, { action: 'segment', to: 'talk' }, T0 + 1000);
  eq(T.applyCommand(s, { action: 'segment', to: 'qa' }, T0 + 4000).bells, ['final']);
  eq(s.remainingSec, -1);
});
test('auto: returning to the talk just before its end resumes the same Q&A', () => {
  const s = running({ remainingSec: 6, qaSec: 60, autoQa: true });
  T.applyCommand(s, { action: 'segment', to: 'qa' }, T0);
  T.applyCommand(s, { action: 'segment', to: 'talk' }, T0 + 4000);
  eq(T.tick(s, T0 + 6000), []);
  eq(pick(s), ['running', 'qa', 54]);
});
test('repeated short runs add up', () => {
  const s = T.defaultState();
  for (let i = 0; i < 5; i++) { T.applyCommand(s, { action: 'start' }, T0 + i * 10000); T.applyCommand(s, { action: 'pause' }, T0 + i * 10000 + 715); }
  eq(s.remainingSec, 1200 - 3);
});
test('durations can be set only in standby', () => {
  const s = running({ message: 'x' });
  T.applyCommand(s, { action: 'set', talkMin: 5 }, T0 + 3000);
  eq([s.talkSec, ...pick(s), s.message], [1200, 'running', 'talk', 1197, 'x']);
  T.applyCommand(s, { action: 'pause' }, T0 + 3000);
  T.applyCommand(s, { action: 'set', talkMin: 5 }, T0 + 3000);
  eq(pick(s), ['paused', 'talk', 1197]);
});
test('standby ignores time adjustment and Q&A', () => {
  const s = T.defaultState();
  T.applyCommand(s, { action: 'adjust', deltaSec: -1300 }, T0);
  eq(T.applyCommand(s, { action: 'segment', to: 'qa' }, T0).bells, []);
  eq(pick(s), ['idle', 'talk', 1200]);
});
test('adjustment is bounded', () => {
  const s = running();
  T.applyCommand(s, { action: 'adjust', deltaSec: 1e13 }, T0);
  eq(s.remainingSec, T.MAX_SEC);
  T.applyCommand(s, { action: 'adjust', deltaSec: -1e13 }, T0);
  eq(s.remainingSec, -T.MAX_SEC);
});
test('messages: blank clears, the limit never splits a character', () => {
  const s = T.defaultState();
  T.applyCommand(s, { action: 'message', text: ' \n ' }, T0);
  eq(s.message, '');
  T.applyCommand(s, { action: 'message', text: 'a'.repeat(199) + '🙂🙂' }, T0);
  eq(s.message, 'a'.repeat(199) + '🙂');
});
test('saved settings: wrong types keep the defaults, short talks survive', () => {
  const s = T.defaultState(), d = T.defaultState();
  for (const bad of [null, '', false, 'x', [], { toString: null }, NaN]) {
    T.applyConfig(s, { talkSec: bad, qaSec: bad, talkWarnSec: bad, volume: bad, pitch: bad, bellGap: bad, bellSound: bad, lang: bad, presets: bad === null ? 1 : null, ipadBell: 1 });
    eq(s, d);
  }
  T.applyConfig(s, null);
  T.applyConfig(s, { talkSec: 30, ipadBell: false, autoQa: true, rev: 2 });
  eq([s.talkSec, s.remainingSec, s.ipadBell, s.autoQa], [30, 30, false, true]);
});
test('a restored session brings its own durations and rejects impossible times', () => {
  const s = running({ talkSec: 300, qaSec: 120, remainingSec: 300 });
  const r = T.defaultState();
  assert.ok(T.restoreSession(r, T.saveSession(s, T0), T0 + 1000));
  eq([r.talkSec, r.qaSec], [300, 120]);
  assert.ok(!T.restoreSession(T.defaultState(), Object.assign(T.saveSession(s, T0), { tickAt: 0 }), T0));
  assert.ok(!T.restoreSession(T.defaultState(), Object.assign(T.saveSession(s, T0), { remainingSec: 1e12 }), T0));
});
test('delay of a message is measured against the fastest one seen', () => {
  const c = T.clockSync();
  eq(c.delay(1000, 51000), 0);      // 相手の時計が50秒遅れている
  eq(c.delay(2000, 52100), 100);
  eq(c.delay(3000, 61000), 8000);   // 8秒滞留して届いた
  for (let i = 0; i < 200; i++) c.delay(0 + i * 1000, 61000 + i * 1000); // 相手の時計が戻された
  eq(c.delay(200000, 261000), 0);   // しばらくすれば慣れる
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
test('autoQa: on by default, saved; an old saved "manual" was only the default of its time', () => {
  const s = T.defaultState();
  eq(s.autoQa, true);
  eq(T.applyCommand(s, { action: 'setAutoQa', on: false }, T0).persist, true);
  eq(s.autoQa, false);
  assert.ok(T.CONFIG_KEYS.includes('autoQa') && T.CONFIG_KEYS.includes('rev'));
  const old = T.defaultState(); T.applyConfig(old, { autoQa: false }); eq([old.autoQa, old.rev], [true, 2]);
  const now = T.defaultState(); T.applyConfig(now, { autoQa: false, rev: 2 }); eq(now.autoQa, false);
});
test('timeUp: quiet when the Q&A begins, loud when the whole time is used up', () => {
  const s = running({ remainingSec: 1, qaSec: 60, autoQa: true }); eq(T.timeUp(s), '');
  T.tick(s, T0 + 1000); eq([s.segment, T.timeUp(s)], ['qa', 'qa']);
  T.tick(s, T0 + 60000); eq(T.timeUp(s), 'qa'); T.tick(s, T0 + 61000); eq(T.timeUp(s), 'end'); T.tick(s, T0 + 200000); eq(T.timeUp(s), 'end');
  T.applyCommand(s, { action: 'reset' }, T0 + 200000); eq(T.timeUp(s), '');
  const e = running({ remainingSec: 5, autoQa: true }); T.applyCommand(e, { action: 'segment', to: 'qa' }, T0); T.tick(e, T0 + 8000); eq([e.segment, T.timeUp(e)], ['qa', '']);
  const m = running({ remainingSec: 1, qaSec: 60 }); T.tick(m, T0 + 3000); eq([m.segment, T.timeUp(m)], ['talk', '']); T.tick(m, T0 + 62000); eq(T.timeUp(m), 'end');
  const n = running({ remainingSec: 1, qaSec: 0 }); T.tick(n, T0 + 1000); eq(T.timeUp(n), 'end');
  const b = running({ remainingSec: 1, kind: 'break', qaSec: 0 }); T.tick(b, T0 + 3000); eq(T.timeUp(b), '');
  eq(T.timeUp({ phase: 'running', segment: 'qa', remainingSec: 10, qaSec: 10 }), ''); // 古い操作側から届いた状態
});
test('practice stays on the talk and counts the overtime', () => {
  const s = running({ remainingSec: 1, autoQa: true, stayTalk: true }); T.tick(s, T0 + 5000); eq([s.segment, s.remainingSec], ['talk', -4]);
});
test('load: a program entry sets the times and the names, only in standby', () => {
  const s = T.defaultState();
  const e = { action: 'load', kind: 'talk', speaker: '山田', title: 'x'.repeat(300), talkMin: 30, qaMin: 10, talkWarnMin: 5, talkWarn2Min: 1 };
  eq(T.applyCommand(s, e, T0).persist, false);
  eq([s.talkSec, s.qaSec, s.talkWarnSec, s.talkWarn2Sec, s.speaker, s.title.length, s.remainingSec], [1800, 600, 300, 60, '山田', 120, 1800]);
  T.applyCommand(s, { action: 'start' }, T0);
  T.applyCommand(s, Object.assign({}, e, { speaker: '佐藤', talkMin: 5 }), T0 + 1000);
  eq([s.speaker, s.talkSec, s.phase], ['山田', 1800, 'running']);
  const r = T.defaultState();
  assert.ok(T.restoreSession(r, JSON.parse(JSON.stringify(T.saveSession(s, T0 + 1000))), T0 + 2000));
  eq([r.kind, r.speaker], ['talk', '山田']);
});
test('a break ends with one bell, once', () => {
  const s = T.defaultState();
  T.applyCommand(s, { action: 'load', kind: 'break', speaker: '鈴木', talkMin: 1, qaMin: 0, talkWarnMin: 0, talkWarn2Min: 0 }, T0);
  T.applyCommand(s, { action: 'start' }, T0);
  eq(T.tick(s, T0 + 60000), ['warn']);
  eq(T.tick(s, T0 + 70000), []);
});
test('extending a break that has run over starts from 0', () => {
  const s = T.defaultState();
  T.applyCommand(s, { action: 'load', kind: 'break', talkMin: 1, qaMin: 0, talkWarnMin: 0, talkWarn2Min: 0 }, T0);
  T.applyCommand(s, { action: 'start' }, T0);
  T.tick(s, T0 + 360000);
  eq(s.remainingSec, -300);
  T.applyCommand(s, { action: 'adjust', deltaSec: 60 }, T0 + 360000);
  T.applyCommand(s, { action: 'adjust', deltaSec: 60 }, T0 + 360000);
  eq(s.remainingSec, 120);
  eq(T.tick(s, T0 + 420000), []);
  eq(T.tick(s, T0 + 480000), ['warn']);
});
test('a preset with Q&A or a warning turns a loaded break into a talk; its length alone does not', () => {
  const s = T.defaultState(), set = (a, b, c) => T.applyCommand(s, { action: 'set', talkMin: a, qaMin: b, talkWarnMin: c, talkWarn2Min: 0 }, T0);
  T.applyCommand(s, { action: 'load', kind: 'break', speaker: '鈴木', talkMin: 10, qaMin: 0, talkWarnMin: 0, talkWarn2Min: 0 }, T0);
  set(11, 0, 0); eq([s.kind, s.speaker], ['break', '鈴木']);
  set(15, 5, 3); eq([s.kind, s.speaker], ['talk', '']);
});
test('color theme: saved, and unknown names are refused', () => {
  const s = T.defaultState();
  eq([s.theme, T.applyCommand(s, { action: 'setTheme', theme: 'dark' }, T0).persist, s.theme], ['color', true, 'dark']);
  T.applyCommand(s, { action: 'setTheme', theme: 'x' }, T0); eq(s.theme, 'dark');
  const r = T.defaultState(); T.applyConfig(r, { theme: 'light' }); eq(r.theme, 'light'); T.applyConfig(r, { theme: 5 }); eq(r.theme, 'light');
  assert.ok(T.CONFIG_KEYS.includes('theme'));
});
test('messages: cleared after the chosen time, also in standby; seen by the speaker', () => {
  const s = T.defaultState(), c = (o, t) => T.applyCommand(s, o, t);
  c({ action: 'message', text: 'a' }, T0); T.tick(s, T0 + 9e6); eq(s.message, 'a');
  eq(c({ action: 'setMsgSec', value: 30 }, T0 + 9e6).persist, true); eq(s.message, 'a'); T.tick(s, T0 + 9e6); eq(s.message, '');
  c({ action: 'message', text: 'b' }, T0 + 9e6); T.tick(s, T0 + 9e6 + 29000); eq(s.message, 'b');
  c({ action: 'ack', id: 1 }, T0 + 9e6 + 29000); eq(s.msgAck, false);
  c({ action: 'ack', id: s.msgAt }, T0 + 9e6 + 29000); eq(s.msgAck, true);
  T.tick(s, T0 + 9e6 + 30000); eq([s.message, s.msgAck], ['', false]);
  c({ action: 'message', text: 'c' }, T0 + 1e7); T.tick(s, T0); eq(s.message, 'c'); T.tick(s, T0 + 30000); eq(s.message, '');
});
test('a message for the talk does not stay into the Q&A', () => {
  const s = running({ message: 'x' }); T.applyCommand(s, { action: 'segment', to: 'qa' }, T0); eq([s.segment, s.message], ['qa', '']);
});
test('quick messages: cleaned, limited, empty means the defaults', () => {
  const s = T.defaultState(), q = (list) => { T.applyCommand(s, { action: 'setQuick', list }, T0); return s.quick; };
  eq(q([' a ', '', 5, 'b'.repeat(300)]), ['a', 'b'.repeat(80)]); eq(q(Array(50).fill('x')).length, 12); eq(q(['', ' ']), null); eq(q('x'), null);
  const r = T.defaultState(); T.applyConfig(r, { quick: ['マイク'], msgSec: 1e9 }); eq([r.quick, r.msgSec], [['マイク'], 600]);
});
test('back to the talk and again to an expired Q&A: the final bell is not repeated', () => {
  const s = T.defaultState(), c = (o, t) => T.applyCommand(s, o, t).bells;
  c({ action: 'set', talkMin: 5, qaMin: 1, talkWarnMin: 0 }, T0); c({ action: 'start' }, T0); c({ action: 'segment', to: 'qa' }, T0);
  eq(c({ action: 'adjust', deltaSec: -60 }, T0), ['final']);
  c({ action: 'segment', to: 'talk' }, T0); eq(c({ action: 'segment', to: 'qa' }, T0 + 2000), []);
});
test('a message keeps its id on a display whose clock is behind', () => {
  const s = T.defaultState(); T.applyCommand(s, { action: 'message', text: 'x' }, T0); T.tick(s, T0 - 30000); eq([s.msgAt, s.message], [T0, 'x']);
});
test('info: names can be corrected while the clock runs', () => {
  const s = T.defaultState();
  T.applyCommand(s, { action: 'load', kind: 'break', speaker: '鈴木', talkMin: 10 }, T0);
  T.applyCommand(s, { action: 'start' }, T0);
  T.applyCommand(s, { action: 'info', speaker: '佐藤', title: 'x' }, T0 + 5000);
  eq([s.kind, s.speaker, s.title, s.remainingSec, s.phase], ['break', '佐藤', 'x', 595, 'running']);
});
test('bells skipped by a long sleep stay skipped after pause and resume', () => {
  const s = T.defaultState(); T.applyCommand(s, { action: 'set', talkMin: 1, qaMin: 2, talkWarnMin: 0, talkWarn2Min: 0 }, 0);
  T.applyCommand(s, { action: 'start' }, 0);
  assert.deepStrictEqual(T.tick(s, 121000), []);
  T.applyCommand(s, { action: 'pause' }, 123000);
  assert.deepStrictEqual(T.applyCommand(s, { action: 'start' }, 125000).bells, []);
  assert.deepStrictEqual(T.tick(s, 185000), ['final']); // これから来るベルは鳴る
});
test('a timed message keeps its age and acknowledgment across a restart', () => {
  const s = T.defaultState(); s.msgSec = 15;
  T.applyCommand(s, { action: 'start' }, 0); T.applyCommand(s, { action: 'message', text: 'x' }, 1000); T.applyCommand(s, { action: 'ack', id: 1000 }, 2000);
  const r = T.defaultState(); r.msgSec = 15;
  assert.ok(T.restoreSession(r, T.saveSession(s, 9000), 9000)); assert.strictEqual(r.msgAck, true);
  T.tick(r, 15900); assert.strictEqual(r.message, 'x'); T.tick(r, 16000); assert.strictEqual(r.message, '');
});
test('the time left counts the Q&A, also while the talk runs over', () => {
  const s = T.defaultState(); Object.assign(s, { segment: 'talk', qaSec: 300, remainingSec: -60 }); assert.strictEqual(T.totalLeft(s), 240);
  s.remainingSec = -300; assert.strictEqual(T.totalLeft(s), 0);
  s.segment = 'qa'; s.remainingSec = 20; assert.strictEqual(T.totalLeft(s), 20);
});
console.log(failed ? `${failed} failed` : 'core OK');
process.exit(failed ? 1 : 0);
