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
const E = (entryType, a, b, title, x = {}) => ({ entryType, title, startDate: { date: '2026-05-26', time: a + ':00' }, endDate: { date: '2026-05-26', time: b + ':00' }, room: 'Hall', presenters: [], ...x });
const by = (name) => ({ presenters: [{ name }] });
const wrap = (days) => '// fetched from Indico\nread(' + JSON.stringify({ count: 1, results: { 77: days } }) + ');';
test('Indico: event URLs', () => {
  eq(P.indicoUrl('https://indico.example.org/event/77/').jsonp, 'https://indico.example.org/export/timetable/77.jsonp');
  eq(P.indicoUrl(' https://example.org/indico/event/12/timetable/?view=standard ').json, 'https://example.org/indico/export/timetable/12.json');
  for (const u of ['https://example.org/', 'http://a.org/event/1/', 'https://a.org/event/x', 'javascript:alert(1)//event/1', 'https://a.org"><b>/event/1/', '']) eq(P.indicoUrl(u), null, u);
});
test('Indico: a day becomes a table; kinds come from Indico, not from the wording', () => {
  const days = P.indico(wrap({ 20260526: { b: E('Break', '10:50', '11:10', 'Berak'), a: E('Contribution', '10:05', '10:50', 'Coffee\tand "QCD"', by('Jane Doe')), p: E('Session', '11:10', '12:00', 'Poster', { entries: {} }) }, 20260527: {} }));
  eq(days.map((d) => [d.date, d.rows.length, d.rooms]), [['2026-05-26', 3, []]]);
  for (const en of [false, true]) eq(P.parse(P.indicoTable(days[0], '', en), common).items.map((x) => [x.kind, P.hm(x.start), x.name, x.title, x.talk, x.qa, x.notes.join()]),
    [['talk', '10:05', 'Jane Doe', 'Coffee and "QCD"', 35, 10, ''], ['break', '10:50', 'Berak', '', 20, 0, ''], ['talk', '11:10', '', 'Poster', 50, 0, '']]);
});
test('Indico: parallel sessions are chosen by room, or by session when the rooms do not tell them apart', () => {
  const s = (room, slotTitle, who) => E('Session', '14:00', '14:40', 'Parallel', { room, slotTitle, entries: { x: E('Contribution', '14:00', '14:20', 'A', { room, ...by(who) }), y: E('Contribution', '14:20', '14:40', 'B', { room, ...by(who) }) } });
  const day = (r1, r2) => P.indico(JSON.stringify({ results: { 1: { 20260526: { p: E('Contribution', '13:00', '14:00', 'Plenary', { room: r1, ...by('P') }), a: s(r1, 'IA', 'a'), b: s(r2, 'IB', 'b'), c: E('Break', '14:40', '15:00', 'Coffee') } } } }))[0];
  const names = (d, r) => P.parse(P.indicoTable(d, r), common).items.map((x) => x.name);
  const d = day('Hall', 'Room 1');
  eq([d.rooms, names(d, 'Hall'), names(d, 'Room 1')], [['Hall', 'Room 1'], ['P', 'a', 'a', 'Coffee'], ['b', 'b', 'Coffee']]);
  eq([day('', '').rooms, names(day('', ''), 'IB')], [['IA', 'IB'], ['P', 'b', 'b', 'Coffee']]);
});
test('Indico: other text is not mistaken for it', () => eq([P.indico('10:00 山田'), P.indico('{"a":1}'), P.indico(''), P.indico(wrap({}))], [null, null, null, []]));
test('Indico: only what clashes is left out', () => {
  const c = (a, b, who, room = '') => E('Contribution', a, b, 'T', { room, ...by(who) });
  const s = (a, b, slotTitle, entries, x = {}) => E('Session', a, b, slotTitle, { slotTitle, room: '', entries: { ...entries }, ...x });
  const day = (o) => P.indico(JSON.stringify({ results: { 1: { 20260526: o } } }))[0];
  const names = (d, r) => P.parse(P.indicoTable(d, r), common).items.map((x) => x.name || x.title);
  let d = day({ m: s('09:00', '09:30', 'M1', [c('09:00', '09:30', 'm1')]), n: s('09:30', '10:00', 'M2', [c('09:30', '10:00', 'm2')]), a: s('14:00', '15:00', 'A', [c('14:00', '14:30', 'a1'), c('14:30', '15:00', 'a2')]), b: s('14:00', '15:00', 'B', [c('14:00', '15:00', 'b')]) });
  eq([d.rooms, names(d, 'A'), names(d, 'B')], [['A', 'B'], ['m1', 'm2', 'a1', 'a2'], ['m1', 'm2', 'b']]);
  d = day({ m: s('09:00', '09:30', 'Oral', [c('09:00', '09:30', 'm1')]), p: s('10:00', '11:00', 'Posters', [c('10:00', '11:00', 'p1'), c('10:00', '11:00', 'p2'), c('10:00', '11:00', 'p3')], { isPoster: true }) });
  eq([d.rooms, names(d, '')], [[], ['m1', 'Posters']]);
  const k = (a, b, room) => E('Break', a, b, 'Coffee ' + room, { room });
  d = day({ a: s('10:00', '12:00', 'A', [c('10:00', '10:30', 'a1', 'R1'), k('10:30', '10:45', 'R1'), c('10:45', '12:00', 'a2', 'R1')], { room: 'R1' }), b: s('10:00', '12:00', 'B', [c('10:00', '11:00', 'b1', 'R2'), k('11:00', '11:15', 'R2')], { room: 'R2' }), l: E('Break', '12:00', '13:00', 'Lunch', { room: 'Lobby' }) });
  eq([names(d, 'R1'), names(d, 'R2'), names(d, '').length], [['a1', 'Coffee R1', 'a2', 'Lunch'], ['b1', 'Coffee R2', 'Lunch'], 6]);
});
test('a type column: a luncheon seminar is not a break', () => {
  const r = P.parse('種別\t開始\t終了\t講演者\t質疑\nランチョンセミナー\t12:00\t12:50\t山田太郎\t10\n昼休み\t12:50\t13:30\t\t\n招待講演\t13:30\t14:10\t鈴木\t10', common).items;
  eq(r.map((x) => [x.kind, x.talk, x.qa, x.notes.join()]), [['talk', 40, 10, 'kind'], ['break', 40, 0, ''], ['talk', 30, 10, '']]);
});
test('locate: after the end, only an extended program continues', () => {
  const L = (names) => names.split(' ').map((n, i) => ({ kind: 'talk', name: n, start: 600 + i * 30 }));
  eq([P.locate(L('a b c'), 3, L('a b c')), P.locate(L('a b c'), 3, L('b a c d')), P.locate(L('a b c'), 3, L('a b c d'))], [0, 0, 3]);
});
test('an unclosed quote does not swallow the next row', () => eq(full('Start,End,Speaker,Title\n10:00,10:30,Jane,"First\n10:30,11:00,Bob,Second').map((x) => x[3]), ['Jane', 'Bob']));
test('space-aligned table: the header gives the order of the numbers', () => {
  eq(full('Speaker Q&A Talk\nJane 5 30\nBob 10 40').map((x) => x.slice(3, 6)), [['Jane', 30, 5], ['Bob', 40, 10]]);
  eq(read('講演者 1鈴 2鈴 3鈴\n山田 25 30 40')[0].slice(3), ['山田', 30, 10, 5, 0]);
});
test('"5分前" alone is a warning, not the length', () => eq(read('10:00-10:40 山田 5分前 2分前')[0].slice(3), ['山田', 30, 10, 5, 2]));
test('bells: the 3rd without the 2nd; a 2nd that contradicts the talk is marked', () => {
  eq(full('Speaker,Talk,3rd bell\nJane,20,30')[0].slice(4), [20, 10, '']);
  eq(full('Speaker,Talk,1st bell,2nd bell,3rd bell\nJane,30,15,20,25')[0][6], 'cell');
});
test('times without AM/PM go on from the afternoon, but not into the next day', () => {
  eq(full('1:00 PM - 1:20 PM Jane\n1:20-1:40 Bob\n1:40-2:00 PM Lou\n9:00-10:00 Next').map((x) => x[2]), ['13:00', '13:20', '13:40', '9:00']);
  eq(full('11:00-11:40 A\n1:00-1:40 B').map((x) => x[2]), ['11:00', '13:00']);
});
test('overlapping rows are marked; so is a length that leaves much of the slot', () => {
  eq(full('Start,End,Speaker,Talk,Q&A\n10:00,10:30,Jane,25,5\n10:15,10:45,Bob,25,5').map((x) => x[6]), ['over', '']);
  eq(full('10:00-11:00 Jane Room 20')[0][6], 'under');
  eq(full('10:00\t11\tJane\n10:30\t13\tBob\n11:00\t14\tCarl')[0][6], 'pre');
});
test('the common warning is not used when the talk is not longer than it', () => eq(read('Speaker,Talk\nJane,5\nBob,6').map((x) => x[6]), [0, 5]));
test('a serial number before the time', () => eq(full('1 10:00 Jane 30 10\n2. 10:40 Bob 30 10').map((x) => x.slice(2, 6)), [['10:00', 'Jane', 30, 10], ['10:40', 'Bob', 30, 10]]));
test('a CSV that starts with the letters PK', () => eq(P.decode(new Uint8Array(Buffer.from('PK Smith,30'))), 'PK Smith,30'));
test('Indico: an unreadable start is kept and marked', () => {
  const d = P.indico(wrap({ 20260526: { a: E('Contribution', '09:00', '09:30', 'A', by('Al')), b: { ...E('Contribution', '09:30', '10:00', 'B', by('Bo')), startDate: { time: '9:30:00' } }, c: { ...E('Contribution', '10:00', '10:30', 'C', by('Cy')), startDate: null } } }))[0];
  eq(P.parse(P.indicoTable(d, ''), common).items.map((x) => [x.name, x.talk, x.notes.join()]), [['Al', 20, ''], ['Bo', 20, ''], ['Cy', null, 'noTime']]);
});
test('locate: titles only, repeated speakers, a corrected name, a removed row', () => {
  const L = (names, key = 'name') => names.split(' ').map((n, i) => ({ kind: n === '休憩' ? 'break' : 'talk', name: '', title: '', start: 600 + i * 30, [key]: n }));
  eq([P.locate(L('a b c d', 'title'), 2, L('a b c d', 'title')), P.locate(L('a b c d'), 1, L('a b c d', 'title'))], [2, 1]);
  eq(P.locate(L('a b a c'), 2, L('z a b a c')), 3);
  eq([P.locate(L('a bbo c d'), 1, L('z a bob c d')), P.locate(L('a bbo c d'), 1, L('z a bob c d'), true)], [2, 2]);
  eq([P.locate(L('a b c d'), 1, L('a c d')), P.locate(L('a b c d'), 1, L('a c d'), true)], [0, 1]);
  eq([P.locate(L('a 休憩 c'), 1, L('a c')), P.locate(L('a b c'), 2, L('a b'))], [0, 1]);
});
test('an end before the start is not a talk of many hours', () => {
  eq(full('14:00-10:00 Jane\n10:00-8:00 Bob\n11:30-1:00 Al').map((x) => [x[3], x[6]]), [['Jane', 'noTime'], ['Bob', 'noTime'], ['Al', '']]);
});
test('1st bell with the length from the slot', () => eq(read('Start,End,Speaker,Bell 1\n10:00,10:40,Jane,25')[0].slice(3), ['Jane', 30, 10, 5, 0]));
test('commas in names, a stray tab, the time after the name', () => {
  eq(full('10:00-10:40 Doe, Jane\n10:40-11:20 Smith, John').map((x) => x.slice(2, 5)), [['10:00', 'Doe, Jane', 30], ['10:40', 'Smith, John', 30]]);
  eq(full('10:00-10:40\tJane\n10:40-11:20 John Smith').map((x) => x.slice(2, 5)), [['10:00', 'Jane', 30], ['10:40', 'John Smith', 30]]);
  eq(full('Speaker Start Q&A Talk\nAlice 10:00 5 25\nBob 10:30-11:00 5 25').map((x) => x.slice(2, 6)), [['10:00', 'Alice', 25, 5], ['10:30', 'Bob', 25, 5]]);
});
test('late: the expected end against the program', () => {
  const r = P.clean(P.parse('Start,Speaker,Talk,Q&A\n10:00,A,30,10\n10:40,Break,20,\n,B,30,10\n23:50,C,20,0', common).items);
  eq([P.late(r, 0, 40, 600), P.late(r, 0, 40, 607), P.late(r, 0, 5, 630), P.late(r, 0, -3, 645)], [0, 7, -5, 5]);
  eq([P.late(r, 1, 0, 665), P.late(r, 2, 40, 700), P.late(r, 4, 0, 700), P.late(r, -1, 0, 700)], [5, null, null, null]);
  eq([P.late(r, 0, 40, 900), P.late(r, 3, 0, 15)], [null, 5]); // 別の日の一覧・日付をまたぐ
});
test('empty input', () => eq(P.parse('  \n', common), { items: [], dropped: 0 }));
console.log(failed ? `${failed} failed` : 'program OK');
process.exit(failed ? 1 : 0);
