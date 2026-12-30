#!/usr/bin/env node
// 時計まわりの表示（public/view.js）の単体テスト。期待値は、画面に出る文字と色のクラスそのもの
'use strict';
const assert = require('assert');
const V = require('../public/view.js');
let failed = 0;
function test(name, fn) { try { fn(); console.log('ok   ' + name); } catch (e) { failed++; console.error('FAIL ' + name + '\n     ' + e.message); } }
const NOW = new Date(2026, 0, 5, 13, 50, 0).getTime(); // 端末の時刻帯で 13:50
// 講演25分＋質疑5分・予鈴は残り5分。left は、いまの区間の残り（秒）
const st = (left, o = {}) => ({ kind: 'talk', phase: 'running', segment: 'talk', clockScope: 'phase', talkSec: 1500, qaSec: 300, talkWarnSec: 300, talkWarn2Sec: 0, remainingSec: left, talkLeftSec: left, ...o });
const show = (s, en) => { const v = V.view(s, !!en, NOW); return [v.sign + v.clock, Object.keys(v.classes).filter((k) => v.classes[k]).join(' '), v.badge, v.total, v.status, v.end]; };
const eq = assert.deepStrictEqual;

test('talk: green, yellow from the warning on, red from zero; "+" and the word only below zero', () => {
  eq(show(st(1500, { phase: 'idle' })), ['25:00', '', '講演', '全体のこり 30:00（質疑応答こみ）', '待機中', null]);
  eq(show(st(301)), ['05:01', '', '講演', '全体のこり 10:01（質疑応答こみ）', '', '終了予定 14:00']);
  eq(show(st(300))[1], 'warn');
  eq(show(st(0)), ['00:00', 'over', '講演', '全体のこり 05:00（質疑応答こみ）', '', '終了予定 13:55']);
  eq(show(st(-1)), ['+00:01', 'over', '講演', '全体のこり 04:59（質疑応答こみ）', '超過', '終了予定 13:54']);
  eq(show(st(600, { phase: 'paused' })).slice(4), ['一時停止中', null]);
});
test('the second warning also turns the clock yellow; a warning not shorter than the talk is ignored', () => {
  eq(show(st(600, { talkWarn2Sec: 600 }))[1], 'warn');
  eq(show(st(1400, { talkWarnSec: 1500 }))[1], '');
});
test('Q&A: yellow in the last minute; the talk is announced as over only when its time came', () => {
  const qa = (left, talkLeft, o) => st(left, { segment: 'qa', talkLeftSec: talkLeft, ...o });
  eq(show(qa(300, 0)), ['05:00', 'qa', '質疑応答', '講演時間は終わりました', '', '終了予定 13:55']);
  eq(show(qa(61, -239))[1], 'qa'); eq(show(qa(60, -240))[1], 'qa warn');
  eq(show(qa(300, 400))[3], null); // 早めに移った
});
test('time up: the whole time is used, in the Q&A or in a talk that went on', () => {
  eq(show(st(0, { segment: 'qa', talkLeftSec: -300 })).slice(0, 3), ['00:00', 'up', '時間切れ']);
  eq(show(st(-300)).slice(0, 3), ['+05:00', 'up', '時間切れ']);
  eq(show(st(-299))[1], 'over');
  eq([show(st(-299))[5], show(st(-300))[5]], ['終了予定 13:50', null]); // 過ぎた時刻を「終了予定」と出さない
});
test('paused after the whole time is used: the total says over, not left', () => {
  eq(show(st(-300, { phase: 'paused' }))[3], '全体のこり 00:00（質疑応答こみ）');
  eq(show(st(-301, { phase: 'paused' }))[3], '全体 超過 +00:01（質疑応答こみ）');
  eq(show(st(-301, { phase: 'paused' }), true)[3], 'Total over +00:01 (incl. Q&A)');
});
test('whole time as the large clock: still red when the talk is over', () => {
  const all = { clockScope: 'total' };
  eq(show(st(600, all)).slice(0, 4), ['15:00', '', '講演＋質疑 のこり', '講演のこり 10:00']);
  eq(show(st(-10, all)).slice(0, 4), ['04:50', 'over', '講演＋質疑 のこり', '講演 超過 +00:10']);
  eq(show(st(-310, { ...all, phase: 'paused' })).slice(0, 3), ['+00:10', 'over', '講演＋質疑 超過']);
  eq(show(st(600, { ...all, qaSec: 0 })).slice(0, 4), ['10:00', '', '講演', null]);
});
test('break: stops at zero and never turns red', () => {
  const rest = { kind: 'break', qaSec: 0, talkWarnSec: 0 };
  eq(show(st(600, rest)), ['10:00', 'rest', '休憩', null, '', '再開予定 14:00']);
  eq(show(st(-30, rest)), ['00:00', 'rest', '休憩', null, 'まもなく再開します', null]);
});
test('100 minutes and more; English', () => {
  eq(show(st(6000))[0], '100:00');
  eq(show(st(-10), true), ['+00:10', 'over', 'Talk', 'Total 04:50 (incl. Q&A)', 'OVERTIME', 'Ends ~ 13:54']);
  eq(show(st(-300), true)[2], 'TIME UP');
});
test('speaker and title; the next speaker during a break', () => {
  eq(V.who({ kind: 'talk', speaker: 'A', title: 'T' }), { main: 'A', sub: 'T' });
  eq(V.who({ kind: 'talk', speaker: '', title: 'T' }), { main: 'T', sub: '' });
  eq(V.who({ kind: 'break', speaker: 'B', title: '' }), { main: '次：B', sub: '' });
  eq(V.who({}, true), { main: '', sub: '' });
});
console.log(failed ? `${failed} failed` : 'view OK');
process.exit(failed ? 1 : 0);
