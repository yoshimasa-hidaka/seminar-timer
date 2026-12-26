#!/usr/bin/env node
// 発表練習の記録（public/practice.js）の単体テスト
'use strict';
const eq = require('assert').deepStrictEqual;
const P = require('../public/practice.js');
let failed = 0;
function test(name, fn) { try { fn(); console.log('ok   ' + name); } catch (e) { failed++; console.error('FAIL ' + name + '\n     ' + e.message); } }
test('elapsed time leaves out pauses; laps; the finished run becomes the previous one', () => {
  const r = P.clean(null);
  P.step(r, 'idle', 500); P.step(r, 'running', 1000); P.step(r, 'running', 61000); eq([r.acc, P.lap(r)], [60000, true]);
  P.step(r, 'paused', 71000); eq(P.lap(r), false); P.step(r, 'running', 171000); P.step(r, 'running', 191000); eq(r.acc, 90000);
  P.lap(r); P.step(r, 'idle', 201000); eq([r.acc, r.laps, r.prev], [0, [], { laps: [60000, 90000], total: 100000 }]);
  eq(P.parts(r.prev.laps, r.prev.total), [60000, 30000, 10000]);
});
test('a false start does not replace the previous run', () => {
  const r = P.clean({ prev: { laps: [5], total: 9 } });
  P.step(r, 'running', 0); P.step(r, 'idle', 5000); eq(r.prev, { laps: [5], total: 9 });
});
test('clock set back; damaged data', () => {
  const r = P.clean({ phase: 'running', last: 1000, acc: 5 }); P.step(r, 'running', 500); eq(r.acc, 5);
  eq(P.clean({ phase: 'x', acc: 'a', laps: [3, 'b', 2, 9], prev: { total: -1 } }), { phase: 'idle', last: 0, acc: 0, laps: [3, 9], prev: null });
});
test('a run cut off is kept as it was, without the time until the next launch', () => {
  const r = P.clean({ phase: 'running', last: 1000, acc: 90000, laps: [40000], prev: { laps: [], total: 5 } });
  P.finish(r); P.step(r, 'idle', 9e9); eq([r.phase, r.acc, r.prev], ['idle', 0, { laps: [40000], total: 90000, before: { laps: [], total: 5 } }]);
  P.step(r, 'running', 0); P.step(r, 'idle', 40000); eq(r.prev, { laps: [], total: 40000, before: { laps: [40000], total: 90000 } }); // 残すのは1つ前まで
  eq(P.finish(P.clean({ prev: { laps: [], total: 5 } })).prev, { laps: [], total: 5 });
});
console.log(failed ? `${failed} failed` : 'practice OK');
process.exit(failed ? 1 : 0);
