// 発表練習の記録：経過時間と区切り。画面にも保存にも触れない純粋な処理だけ。
//   run = { phase, last, acc: 経過（ms・一時停止を除く）, laps: 区切った時点の経過（ms）の配列, prev: 前回の { laps, total, before?: その前の回 } | null }
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Practice = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MAX_LAPS = 200, KEEP_MS = 30000; // 区切りがなく 30 秒に満たないものは、押し間違いとみて前回の記録を残す
  const ms = (x) => (Number.isFinite(x) && x >= 0 ? x : 0);
  const rising = (a) => (Array.isArray(a) ? a.filter((x, i) => Number.isFinite(x) && x >= 0 && (i === 0 || x >= a[i - 1])).slice(0, MAX_LAPS) : []);
  function cleanPrev(p) {
    if (!p || typeof p !== 'object' || !(ms(p.total) > 0)) return null;
    const out = { laps: rising(p.laps).filter((x) => x <= p.total), total: p.total }, b = p.before;
    if (b && typeof b === 'object' && ms(b.total) > 0) out.before = { laps: rising(b.laps).filter((x) => x <= b.total), total: b.total };
    return out;
  }
  function clean(r) {
    const o = r && typeof r === 'object' ? r : {};
    return { phase: ['running', 'paused'].includes(o.phase) ? o.phase : 'idle', last: ms(o.last), acc: ms(o.acc), laps: rising(o.laps), prev: cleanPrev(o.prev) };
  }
  // 時計の状態が変わるたびと、動いている間に呼ぶ
  function step(run, phase, now) {
    if (run.phase === 'running') run.acc += Math.max(0, now - run.last);
    run.last = now;
    if (phase === 'idle' && run.phase !== 'idle') {
      if (run.laps.length || run.acc >= KEEP_MS) run.prev = cleanPrev({ laps: run.laps, total: run.acc, before: run.prev }); // 終えた後も、その前の回と比べられるように
      run.acc = 0; run.laps = [];
    }
    run.phase = phase;
    return run;
  }
  // 続きのない途中の記録（タブを閉じた・翌日に開いた）を、最後に記録した所で終えたことにする
  function finish(run) { return step(run, 'idle', run.last); }
  function lap(run) {
    if (run.phase !== 'running' || run.laps.length >= MAX_LAPS) return false;
    run.laps.push(run.acc);
    return true;
  }
  // 区間ごとの長さ（ms）。total を渡すと、最後の区切りから終わりまでも1つに数える
  function parts(laps, total) {
    const ends = total === undefined ? laps : [...laps, total];
    return ends.map((x, i) => x - (i ? ends[i - 1] : 0));
  }
  return { clean, step, finish, lap, parts };
});
