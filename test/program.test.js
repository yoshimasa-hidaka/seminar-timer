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
test('empty input', () => eq(P.parse('  \n', common), { items: [], dropped: 0 }));
console.log(failed ? `${failed} failed` : 'program OK');
process.exit(failed ? 1 : 0);
