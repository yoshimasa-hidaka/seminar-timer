#!/usr/bin/env node
// プログラムの読み取り（public/program.js）の単体テスト（`node test/program.test.js`）
'use strict';
const assert = require('assert');
const P = require('../public/program.js');
let failed = 0;
function test(name, fn) { try { fn(); console.log('ok   ' + name); } catch (e) { failed++; console.error('FAIL ' + name + '\n     ' + e.message); } }
const eq = assert.deepStrictEqual;
const common = { qa: 10, w1: 5, w2: 0 };
const row = (x) => [x.use ? 1 : 0, x.kind, P.hm(x.start), x.name, x.talk, x.qa, x.w1, x.w2];
const read = (t) => P.parse(t, common).items.map(row);

test('table pasted from Excel, with bell columns; blanks use the common values', () => {
  eq(read('開始\t講演者\t題目\t講演\t質疑\t予鈴1\t予鈴2\r\n10:00\t山田太郎\t量子論\t30\t10\t5\t1\r\n10:40\t佐藤花子\t\t15\t5\t\t\r\n11:00\t休憩\t\t20\t\t\t\r\n11:20\t鈴木一郎\t\t30分\t0\t0\t\r\n'), [
    [1, 'talk', '10:00', '山田太郎', 30, 10, 5, 1], [1, 'talk', '10:40', '佐藤花子', 15, 5, 5, 0],
    [1, 'break', '11:00', '休憩', 20, 0, 0, 0], [1, 'talk', '11:20', '鈴木一郎', 30, 0, 0, 0]]);
});
test('bells written as minutes from the start (1st/2nd/3rd bell)', () => {
  eq(read('講演者,第1鈴,第2鈴,第3鈴\n山田,25,30,40\n佐藤,10,15,20'), [[1, 'talk', '', '山田', 30, 10, 5, 0], [1, 'talk', '', '佐藤', 15, 5, 5, 0]]);
});
test('both warnings in one bell cell', () => eq(read('名前\t講演\tベル\n山田\t30\t5分前、1分前')[0].slice(4), [30, 10, 5, 1]));
test('plain text: time ranges, names with spaces, common Q&A', () => {
  eq(read('10:00-10:40 山田 太郎\n10:40 – 11:00 John A. Smith\n11:00～11:20 Coffee break\n14時半〜15時 鈴木'), [
    [1, 'talk', '10:00', '山田 太郎', 30, 10, 5, 0], [1, 'talk', '10:40', 'John A. Smith', 10, 10, 5, 0],
    [1, 'break', '11:00', 'Coffee break', 20, 0, 0, 0], [1, 'talk', '14:30', '鈴木', 20, 10, 5, 0]]);
});
test('the example shown to the user (space aligned, with a header)', () => {
  eq(read('開始    講演者      講演  質疑\n10:00   山田太郎    30    10\n10:40   佐藤花子    15    5\n11:00   休憩        20\n11:20   鈴木一郎    30    10'), [
    [1, 'talk', '10:00', '山田太郎', 30, 10, 5, 0], [1, 'talk', '10:40', '佐藤花子', 15, 5, 5, 0],
    [1, 'break', '11:00', '休憩', 20, 0, 0, 0], [1, 'talk', '11:20', '鈴木一郎', 30, 10, 5, 0]]);
});
test('serial numbers, 30+10, name and minutes only', () => {
  eq(read('1. 山田 30+10\n2 佐藤 15分 5分 3分前 1分前'), [[1, 'talk', '', '山田', 30, 10, 5, 0], [1, 'talk', '', '佐藤', 15, 5, 3, 1]]);
  eq(read('1\t山田\t30\t10\n2\t佐藤\t15\t5')[1], [1, 'talk', '', '佐藤', 15, 5, 5, 0]);
});
test('only start times: the slot comes from the next row and is marked as a guess', () => {
  const r = P.parse('10:00 山田\n10:40 佐藤\n11:00 閉会', common).items;
  eq(r.map(row), [[1, 'talk', '10:00', '山田', 30, 10, 5, 0], [1, 'talk', '10:40', '佐藤', 10, 10, 5, 0], [0, 'talk', '11:00', '閉会', null, 10, 5, 0]]);
  eq(r.map((x) => x.notes), [['guess'], ['guess'], ['noTime']]);
});
test('unreadable rows are kept, switched off and marked', () => {
  const r = P.parse('午前の部（座長：田中）\n10:00-10:30 山田', common).items;
  eq([r[0].use, r[0].notes, r[0].raw], [false, ['noTime'], '午前の部(座長:田中)']);
  eq(P.parse('名前\t講演\t質疑\n山田\t30\t未定', common).items[0].notes, ['cell']);
  eq(P.parse('名前\t講演\t予鈴\n山田\t10\t15', common).items[0].notes, ['warn']);
});
test('a slot shorter than the common Q&A becomes talk only', () => eq(read('10:00-10:05 開会')[0].slice(4, 6), [5, 0]));
test('12-hour clock and quoted cells', () => {
  eq(read('Start,Speaker,Title,Talk,Q&A\n"2:00 PM","Smith, John","On ""A"", B",25,5')[0], [1, 'talk', '14:00', 'Smith, John', 25, 5, 5, 0]);
});
test('a person whose name merely contains a break word stays a talk', () => eq(read('Breaker 30 10\n茶谷 20 5').map((x) => x[1]), ['talk', 'talk']));
test('saved data: wrong types and rows without time are dropped', () => {
  eq(P.clean(null), []);
  eq(P.clean([null, { talk: 'x' }, { talk: 0 }, { talk: 20, qa: NaN, name: 5, kind: 'z', start: -3 }]), [{ kind: 'talk', start: null, name: '', title: '', talk: 20, qa: 0, w1: 0, w2: 0 }]);
});
test('CSV encodings: UTF-8 with BOM, Shift_JIS, and xlsx is refused', () => {
  eq(P.parse(P.decode(new Uint8Array(Buffer.from('\uFEFF名前,講演\n山田,30'))), common).items[0].name, '山田');
  eq(P.decode(new Uint8Array([0x8E, 0x52, 0x93, 0x63])), '山田');
  eq(P.decode(new Uint8Array([0x50, 0x4B, 3, 4])), null);
});
const full = (t) => P.parse(t, common).items.map((x) => [x.use ? 1 : 0, x.kind, P.hm(x.start), x.name, x.talk, x.qa, x.notes.join()]);
test('a talk line containing header words is not taken for a header', () => {
  eq(full('10:00-10:40 From Quarks to Hadrons\n10:40-11:00 John Smith').map((x) => x[3]), ['From Quarks to Hadrons', 'John Smith']);
  eq(read('開始\t講演者\t講演\n10:00\tTitle\t30\n10:40\tDiscussion\t20').length, 2);
});
test('a number at the end of a name is not the length when the slot says otherwise', () => {
  eq(full('10:00-10:40 Session 1\n10:40-11:20 Room 101'), [[1, 'talk', '10:00', 'Session 1', 30, 10, 'num'], [1, 'talk', '10:40', 'Room 101', 30, 10, 'num']]);
  eq(full('10:00-10:40 Session 1 30 10')[0], [1, 'talk', '10:00', 'Session 1', 30, 10, 'num']);
  eq(full('10:00 Session 1\n10:40 Session 2\n11:20 閉会')[0].slice(3, 6), ['Session 1', 30, 10]);
  eq(full('10:00-10:40 山田 30 10 5 1')[0], [1, 'talk', '10:00', '山田', 30, 10, '']);
  eq(full('Session 1')[0][6], 'short');
});
test('the common Q&A does not push a talk past its slot', () => {
  eq(full('10:00-10:30 山田 30\n10:30-11:00 佐藤 25'), [[1, 'talk', '10:00', '山田', 30, 0, ''], [1, 'talk', '10:30', '佐藤', 25, 5, '']]);
  eq(full('開始\t終了\t講演者\t講演\n10:00\t10:30\t山田\t30\n10:30\t11:00\t佐藤\t30').map((x) => x[5]), [0, 0]);
  eq(full('10:00 山田 30\n10:30 佐藤 30')[0].slice(4), [30, 0, '']);
  eq(full('10:00-10:30 山田 30 10')[0].slice(4), [30, 10, 'over']);
});
test('one AM/PM mark covers both ends; past noon without marks', () => {
  eq(full('1:00-1:40 PM Jane Doe\n1:40-2:20 PM Bob').map((x) => x.slice(0, 6)), [[1, 'talk', '13:00', 'Jane Doe', 30, 10], [1, 'talk', '13:40', 'Bob', 30, 10]]);
  eq(full('午後1:00-1:40 山田\n11:20 AM - 1:00 佐藤\n11:00-1:00 PM 鈴木\n11:30-1:00 昼休み').map((x) => [x[2], x[4] + x[5]]), [['13:00', 40], ['11:20', 100], ['11:00', 120], ['11:30', 90]]);
  eq(full('Start,End,Speaker\n1:00,1:40 PM,Jane')[0].slice(2, 6), ['13:00', 'Jane', 30, 10]);
});
test('break words with more text: a talk, or marked for a look', () => {
  eq(full('10:00-10:40 Lunch seminar by Smith\n10:40-11:00 Photo-induced phases\n11:00-11:30 Break-up of nuclei').map((x) => [x[1], x[6]]), [['talk', 'kind'], ['talk', 'kind'], ['break', 'kind']]);
  for (const b of ['休憩', '休憩（20分）', '昼食休憩', '昼休み・写真撮影', 'コーヒーブレイク', 'Coffee break', 'Lunch', 'Lunch break and group photo', '受付開始', '懇親会', 'Coffee & tea break'])
    eq(full('10:00-10:40 ' + b)[0].slice(1, 2).concat(full('10:00-10:40 ' + b)[0][6]), ['break', ''], b);
});
test('serial numbers after a time column', () => {
  eq(full('10:00\t1\t山田\t30\n10:40\t2\t佐藤\t15').map((x) => x.slice(3, 6)), [['山田', 30, 10], ['佐藤', 15, 10]]);
  eq(full('10:00\t11\t山田\n10:30\t12\t佐藤\n11:00\t13\t鈴木').map((x) => x.slice(3, 6)).slice(0, 2), [['山田', 20, 10], ['佐藤', 20, 10]]);
  eq(full('10:00\t30\t山田\n10:40\t15\t佐藤').map((x) => x[4]), [30, 15]);
});
test('locate: the place in a corrected program', () => {
  const L = (names) => names.split(' ').map((n, i) => ({ kind: n === '休憩' ? 'break' : 'talk', name: n, start: 600 + i * 30 }));
  const old = L('a b 休憩 c d');
  eq([P.locate(old, 3, L('a b 休憩 c d e')), P.locate(old, 3, L('a x b 休憩 c d')), P.locate(old, 2, L('a b 休憩 c'))], [3, 4, 2]);
  eq([P.locate(old, 5, L('a b 休憩 c d e')), P.locate(old, -1, L('a b')), P.locate(old, 3, L('p q r')), P.locate([], 0, L('a'))], [5, -1, null, null]);
});
test('punctuation after the time', () => eq(full('10:00–10:45: Jane Doe\n10:45–11:15、休憩\n11:15: Bob 30').map((x) => x.slice(0, 5)), [[1, 'talk', '10:00', 'Jane Doe', 35], [1, 'break', '10:45', '休憩', 30], [1, 'talk', '11:15', 'Bob', 30]]));
test('empty input', () => eq(P.parse('  \n', common), { items: [], dropped: 0 }));
console.log(failed ? `${failed} failed` : 'program OK');
process.exit(failed ? 1 : 0);
