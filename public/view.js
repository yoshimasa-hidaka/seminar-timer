// 時計まわりの表示：大きい数字・色・ラベル・副表示・終了予定・講演者名。
// 公開ページ（solo.html）・講演者に見せる画面（display.html）・サーバ版の操作画面（control.html）が同じものを使う＝表示が食い違わない。
//   - view(st, en, now) … 状態から表示内容を決める（画面に触れない。test/view.test.js で確かめる）
//   - paint(root, st, en) … それを画面に出す。色のクラスは root に付ける（solo.html と display.html 用。要素の id が同じ）
// メッセージの大きさ・点滅・ベルは画面ごとに違うので、ここには置かない。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./timer-core.js'));
  else root.TimerView = factory(root.TimerCore);
})(typeof self !== 'undefined' ? self : this, function (TimerCore) {
  'use strict';

  const two = (n) => String(n).padStart(2, '0');
  const mmss = (sec) => two(Math.floor(Math.abs(sec) / 60)) + ':' + two(Math.abs(sec) % 60);
  const signed = (sec) => (sec < 0 ? '+' : '') + mmss(sec); // 過ぎた時間は + を付けて数え上げる

  function view(st, en, now) {
    const L = (ja, english) => (en ? english : ja);
    const rest = st.kind === 'break'; // 休憩：次の講演までのカウントダウン。0 で止め、赤くしない
    const qa = st.segment === 'qa', running = st.phase === 'running';
    const totalRem = qa ? st.remainingSec : st.remainingSec + st.qaSec;
    const scopeTotal = st.clockScope === 'total' && st.qaSec > 0; // 大きい数字を、質疑まで含めた全体にする
    const big = rest ? Math.max(0, st.remainingSec) : scopeTotal ? totalRem : st.remainingSec;
    const up = TimerCore.timeUp(st); // 全体の時間切れか、時間が来て入った質疑か

    // 色：緑→黄（講演は予鈴以下、質疑は残り60秒以下）→赤（超過）。全体表示でも、講演が延びたら赤
    const warnSec = qa ? 60 : Math.max(...[st.talkWarnSec, st.talkWarn2Sec].map((w) => (w < st.talkSec ? w : 0)));
    const plain = !rest && up !== 'end';
    const over = plain && st.remainingSec <= 0;
    const warn = plain && !over && warnSec > 0 && st.remainingSec <= warnSec;

    const badge = up === 'end' ? L('時間切れ', 'TIME UP')
      : rest ? L('休憩', 'Break')
      : qa ? L('質疑応答', 'Q&A')
      : scopeTotal ? (big < 0 ? L('講演＋質疑 超過', 'Talk + Q&A over') : L('講演＋質疑 のこり', 'Talk + Q&A left')) // 大きい数字が全体の時は、そう書く
      : L('講演', 'Talk');

    // 副表示：もう一方の残り時間（講演中だけ）。null なら隠す
    const total = st.qaSec > 0 && !qa
      ? (scopeTotal
        ? (st.remainingSec < 0 ? L('講演 超過 ', 'Talk over ') : L('講演のこり ', 'Talk left ')) + signed(st.remainingSec)
        : (totalRem < 0 ? L('全体 超過 ', 'Total over ') : L('全体のこり ', 'Total ')) + signed(totalRem) + L('（質疑応答こみ）', ' (incl. Q&A)'))
      : up === 'qa' ? L('講演時間は終わりました', 'The talk time is over') // 話し続けている講演者にも分かるように
      : null;

    const status = running && rest ? (st.remainingSec <= 0 ? L('まもなく再開します', 'Resuming shortly') : '')
      : running ? (st.remainingSec < 0 ? L('超過', 'OVERTIME') : '')
      : st.phase === 'paused' ? L('一時停止中', 'Paused') : L('待機中', 'Standby');

    // 終了予定（壁時計）＝今＋全体の残り。動いている間だけで、時間切れの後は出さない（過ぎた時刻になる）。null なら隠す
    let end = null;
    if (running && up !== 'end' && !(rest && st.remainingSec <= 0)) {
      const at = new Date(now + totalRem * 1000);
      end = (rest ? L('再開予定 ', 'Resumes ~ ') : L('終了予定 ', 'Ends ~ ')) + two(at.getHours()) + ':' + two(at.getMinutes());
    }

    return { sign: big < 0 ? '+' : '', clock: mmss(big), classes: { up: up === 'end', qa: qa && plain, rest, over, warn }, badge, total, status, end };
  }

  // プログラムから：講演者と題目（休憩中は次の講演者）
  function who(st, en) {
    const next = st.kind === 'break' ? (en ? 'Next: ' : '次：') : '';
    return { main: st.speaker || st.title ? next + (st.speaker || st.title) : '', sub: st.speaker && st.title ? st.title : '' };
  }

  function paint(root, st, en) {
    const $ = (id) => document.getElementById(id);
    const v = view(st, en, Date.now());
    $('clock').innerHTML = (v.sign ? '<span class="sign">+</span>' : '') + v.clock;
    $('clock').classList.toggle('long', v.clock.length > 5); // 100分以上
    for (const k of Object.keys(v.classes)) root.classList.toggle(k, v.classes[k]);
    document.querySelector('#segment .badge').textContent = v.badge;
    const w = who(st, en), el = $('who'), key = JSON.stringify(w);
    if (el.dataset.key !== key) {
      el.dataset.key = key;
      el.replaceChildren(...[['b', w.main], ['span', w.sub]].filter((x) => x[1]).map(([tag, textContent]) => Object.assign(document.createElement(tag), { textContent })));
    }
    for (const [id, text] of [['total', v.total], ['endtime', v.end]]) { // 隠す時も場所は残す
      if (text !== null) $(id).textContent = text;
      $(id).style.visibility = text === null ? 'hidden' : 'visible';
    }
    $('status').textContent = v.status;
  }

  return { view, who, paint };
});
