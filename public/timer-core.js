// 研究会 講演タイマー — 共有コア（状態機械）。
// Node（server.js＝2台同期サーバ）とブラウザ（solo.html＝iPad 単体）の双方が同じ正本を使う。
// ここには I/O を持たない純粋ロジックだけを置く＝モード間でロジックがドリフトしないため。
//   - tick(state, now)     … running の時だけ実時刻に合わせて進め、跨いだしきい値に応じて鳴らすベル名を返す
//   - applyCommand(state,c)… コマンドを適用し {ok, bells, persist} を返す（ringBell の代わりに bells を返す）
// 鳴らす/配信/保存といった副作用は呼び出し側（server.js / solo.html）が担う。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TimerCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_SEC = 36000; // 持ち時間・予鈴の上限（10時間）＝暴走値の sanity cap
  const clampSec = (sec) => Math.max(0, Math.min(MAX_SEC, Math.round(sec)));

  // 既定状態（server.js / solo.html 共通の素の状態。bellEvent/lanIp/port 等の環境固有は呼び出し側が付ける）
  // 音色の許可リスト（bell.js の ORDER と同じ並び。server.js と solo.html の設定復元が参照する）
  const SOUNDS = ['deskbell', 'timer', 'alarm', 'school', 'doorbell', 'chime', 'bell', 'gong', 'marimba', 'beep', 'buzzer'];

  function defaultState() {
    return {
      phase: 'idle',        // idle | running | paused
      title: '',
      talkSec: 20 * 60,     // 講演の持ち時間
      qaSec: 10 * 60,       // 質疑応答の持ち時間（0 なら質疑なし）
      talkWarnSec: 5 * 60,  // 予鈴1（講演終了の何秒前・予鈴は講演のみ）
      talkWarn2Sec: 0,      // 予鈴2（既定オフ）
      segment: 'talk',      // 'talk' | 'qa'
      remainingSec: 20 * 60,// 現フェーズの残り。負で超過
      talkLeftSec: 20 * 60, // 質疑中に「講演に戻す」時の講演の残り
      qaUndo: null,         // 質疑から講演に戻した時の {qa, talk} の残り（すぐ質疑へ戻れば続きから）
      talkEndRung: false,   // この講演の終了ベルを実際に鳴らしたか
      tickAt: 0,            // どの時刻（ms）まで時計を進めたか
      autoQa: false,        // 講演終了で自動的に質疑へ移るか（false＝超過を数えて手動で移る）
      message: '',
      lang: 'ja',           // 'ja' | 'en'
      clockScope: 'phase',  // 'phase' | 'total'（全体=質疑込み）
      bellSound: 'deskbell', // SOUNDS のいずれか（bell.js の ORDER と一致）
      ipadBell: true,       // iPad でベルを鳴らすか
      volume: 0.9,          // 0–1
      pitch: 1.0,           // 周波数倍率
      bellGap: 1.0,         // 2鈴・3鈴の間隔の倍率（0.5–3）
      presets: [[10, 5, 3, 0], [15, 5, 3, 0], [25, 5, 5, 0], [30, 10, 5, 0], [45, 15, 5, 0]],
    };
  }

  // プリセット正規化（[講演,質疑,予鈴1,予鈴2]・型/範囲を矯正）
  function normalizePresets(arr) {
    if (!Array.isArray(arr)) return null;
    return arr
      .filter((p) => Array.isArray(p) && p.length >= 2)
      .map((p) => [
        Math.max(1, Math.min(600, Math.round(Number(p[0]) || 0))),
        Math.max(0, Math.min(600, Math.round(Number(p[1]) || 0))),
        Math.max(0, Math.min(600, Math.round(Number(p[2] != null ? p[2] : 5) || 0))),
        Math.max(0, Math.min(600, Math.round(Number(p[3] != null ? p[3] : 0) || 0))),
      ])
      .filter((p) => Number.isFinite(p[0]))
      .slice(0, 12);
  }

  // 時計を d 秒進める（負なら戻す）。跨いだしきい値のうち最後の1つだけを、鳴らすベル名（'warn'|'talkEnd'|'final'）で返す。
  function advance(state, d) {
    const bells = [];
    const before = state.remainingSec;
    const after = before - d;
    const crossed = (at) => before > at && after <= at;
    state.remainingSec = after;
    if (state.segment === 'qa') {
      if (crossed(0)) bells.push('final');
    } else {
      // 予鈴は講演中だけ
      if (after > 0 && [state.talkWarnSec, state.talkWarn2Sec].some((w) => w > 0 && crossed(w))) bells.push('warn');
      if (state.qaSec > 0 && crossed(0)) {
        bells.push('talkEnd');
        if (state.autoQa && state.phase === 'running') enterQa(state); // 既定は手動＝講演のまま超過を数え、「質疑応答へ」で移る
      }
      if (crossed(-state.qaSec)) bells.push('final'); // 質疑の時間まで使い切った（質疑なしなら講演終了）
    }
    if (state.segment === 'talk' && state.remainingSec > 0) state.talkEndRung = false; // 延長した
    return bells.slice(-1);
  }

  // 鳴らすベルを確定する：講演終了を知らせたかを覚えておく
  function emit(state, bells) {
    if (bells.some((b) => b !== 'warn')) state.talkEndRung = true;
    return bells;
  }

  // 質疑へ移る。講演の超過分は質疑から引く＝全体の終了予定がずれない。
  function enterQa(state) {
    state.talkLeftSec = state.remainingSec;
    state.segment = 'qa';
    state.remainingSec = state.qaSec + Math.min(0, state.talkLeftSec);
  }

  // running の間、実時刻との差だけ進める。呼ばれる間隔が乱れても、端末のスリープで止まっていても、時計は遅れない。
  const LATE_BELL_SEC = 90; // これより長く止まっていた間のベルは、今さら鳴らさない
  function tick(state, now = Date.now()) {
    if (state.phase !== 'running') return [];
    if (!(state.tickAt <= now)) state.tickAt = now; // 端末の時計が戻された
    const d = Math.floor((now - state.tickAt) / 1000);
    if (d < 1) return [];
    state.tickAt += d * 1000;
    if (state.segment === 'qa') state.talkLeftSec -= d; // 「講演に戻す」に備えて講演側も進める
    const bells = advance(state, d);
    return d > LATE_BELL_SEC ? [] : emit(state, bells);
  }

  // 設定永続化の対象キー（走行中の時計＝phase/segment/remainingSec/message は保存しない）
  const CONFIG_KEYS = ['talkSec', 'qaSec', 'talkWarnSec', 'talkWarn2Sec', 'bellSound', 'ipadBell', 'volume', 'pitch', 'bellGap', 'presets', 'lang', 'clockScope', 'autoQa'];
  const CONFIG_ACTIONS = new Set(['set', 'setBellSound', 'setIpadBell', 'setVolume', 'setPitch', 'setBellGap', 'setPresets', 'setLang', 'setClockScope', 'setAutoQa']);

  // 進行中の時計の記録と復元（サーバの再起動・ページの再読み込み用）。止まっていた時間も tick が数える
  const RESTORE_WITHIN_MS = 10 * 60 * 1000; // これより長く止まっていたら別の講演とみなし、復元しない
  function saveSession(state, now = Date.now()) {
    const { phase, segment, remainingSec, talkLeftSec, qaUndo, talkEndRung, message, tickAt } = state;
    return { phase, segment, remainingSec, talkLeftSec, qaUndo, talkEndRung, message, tickAt, savedAt: now };
  }
  function restoreSession(state, s, now = Date.now()) {
    if (!s || !['running', 'paused'].includes(s.phase) || !['talk', 'qa'].includes(s.segment)) return false;
    if (![s.remainingSec, s.talkLeftSec, s.tickAt, s.savedAt].every(Number.isInteger)) return false;
    if (now < s.savedAt || now - s.savedAt > RESTORE_WITHIN_MS) return false;
    const { phase, segment, remainingSec, talkLeftSec, tickAt } = s;
    const u = s.qaUndo;
    const qaUndo = u && Number.isInteger(u.qa) && Number.isInteger(u.talk) ? { qa: u.qa, talk: u.talk } : null;
    Object.assign(state, { phase, segment, remainingSec, talkLeftSec, tickAt, qaUndo, talkEndRung: !!s.talkEndRung, message: String(s.message || '').slice(0, 200) });
    return true;
  }

  // コマンド適用。ringBell の代わりに鳴らすベルを bells に積み、{ok, bells, persist} を返す。
  function applyCommand(state, cmd, now = Date.now()) {
    const bells = tick(state, now); // 先に時計を現在に合わせる
    let ok = true;
    switch (cmd.action) {
      case 'start':
        if (state.phase !== 'running') { state.phase = 'running'; state.tickAt = now; }
        // 自動移行で、停止中の時間調整により講演が終わっていた：再開した時点で知らせて質疑へ
        if (state.autoQa && state.segment === 'talk' && state.qaSec > 0 && state.remainingSec <= 0 && !state.talkEndRung) {
          bells.push(...emit(state, ['talkEnd']));
          enterQa(state);
        }
        break;
      case 'pause':
        if (state.phase === 'running') state.phase = 'paused';
        break;
      case 'reset':
        state.phase = 'idle';
        state.segment = 'talk';
        state.remainingSec = state.talkSec;
        state.qaUndo = null;
        state.talkEndRung = false;
        state.message = ''; // 前の講演者へのメッセージを次へ持ち越さない
        break;
      case 'set': {
        const talkMin = Number(cmd.talkMin);
        const qaMin = Number(cmd.qaMin);
        const talkWarnMin = Number(cmd.talkWarnMin);
        const talkWarn2Min = Number(cmd.talkWarn2Min);
        if (Number.isFinite(talkMin) && talkMin > 0) state.talkSec = Math.max(1, clampSec(talkMin * 60));
        if (Number.isFinite(qaMin) && qaMin >= 0) state.qaSec = clampSec(qaMin * 60);
        if (Number.isFinite(talkWarnMin) && talkWarnMin >= 0) state.talkWarnSec = clampSec(talkWarnMin * 60);
        if (Number.isFinite(talkWarn2Min) && talkWarn2Min >= 0) state.talkWarn2Sec = clampSec(talkWarn2Min * 60);
        if (typeof cmd.title === 'string') state.title = cmd.title.slice(0, 120);
        if (state.phase !== 'idle') state.message = '';
        state.qaUndo = null;
        state.talkEndRung = false;
        state.segment = 'talk';
        state.remainingSec = state.talkSec;
        state.phase = 'idle';
        break;
      }
      case 'segment': {
        const to = cmd.to === 'qa' ? 'qa' : 'talk';
        if (to === state.segment || (to === 'qa' && !(state.qaSec > 0))) break;
        if (to === 'qa') {
          const undo = state.qaUndo;
          const away = undo ? undo.talk - state.remainingSec : -1; // 講演に戻していた秒数
          if (!state.talkEndRung && !(away >= 0 && away <= 30)) bells.push(...emit(state, ['talkEnd']));
          enterQa(state);
          if (away >= 0 && away <= 30) state.remainingSec = undo.qa - away; // 誤って講演に戻しただけ＝質疑の続きから
          state.qaUndo = null;
        } else {
          state.qaUndo = { qa: state.remainingSec, talk: state.talkLeftSec };
          state.segment = 'talk';
          state.remainingSec = state.talkLeftSec; // 続けていた場合の残りに戻る（誤操作の取り消し）
          if (state.remainingSec > 0) state.talkEndRung = false;
        }
        break;
      }
      case 'adjust': {
        const d = Number(cmd.deltaSec);
        if (!Number.isFinite(d)) break;
        const crossed = advance(state, -Math.round(d)); // 0 や予鈴を跨いだら、時間が経ったのと同じ扱い
        if (state.phase === 'running') bells.push(...emit(state, crossed));
        break;
      }
      case 'message':
        state.message = typeof cmd.text === 'string' ? cmd.text.slice(0, 200) : '';
        break;
      case 'clearMessage':
        state.message = '';
        break;
      case 'setLang':
        state.lang = cmd.lang === 'en' ? 'en' : 'ja';
        break;
      case 'setClockScope':
        state.clockScope = cmd.scope === 'total' ? 'total' : 'phase';
        break;
      case 'setBellSound':
        if (SOUNDS.includes(cmd.sound)) state.bellSound = cmd.sound;
        break;
      case 'setAutoQa':
        state.autoQa = !!cmd.on;
        break;
      case 'setIpadBell':
        state.ipadBell = !!cmd.on;
        break;
      case 'setVolume': {
        const v = Number(cmd.value);
        if (Number.isFinite(v)) state.volume = Math.max(0, Math.min(1, v));
        break;
      }
      case 'setPitch': {
        const p = Number(cmd.value);
        if (Number.isFinite(p)) state.pitch = Math.max(0.25, Math.min(4, p));
        break;
      }
      case 'setBellGap': {
        const g = Number(cmd.value);
        if (Number.isFinite(g)) state.bellGap = Math.max(0.5, Math.min(3, g));
        break;
      }
      case 'setPresets': {
        const ps = normalizePresets(cmd.presets);
        if (ps) state.presets = ps;
        break;
      }
      case 'testBell':
        bells.push(['warn', 'talkEnd', 'final'].includes(cmd.type) ? cmd.type : 'warn');
        break;
      default:
        ok = false;
    }
    return { ok, bells, persist: ok && CONFIG_ACTIONS.has(cmd.action) };
  }

  return { MAX_SEC, clampSec, defaultState, normalizePresets, tick, applyCommand, saveSession, restoreSession, CONFIG_KEYS, CONFIG_ACTIONS, SOUNDS };
});
