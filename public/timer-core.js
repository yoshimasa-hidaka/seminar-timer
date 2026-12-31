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
  const SOUNDS = ['clearbell', 'deskbell', 'deskbell2', 'deskbell3', 'timer', 'alarm', 'school', 'doorbell', 'chime', 'bell', 'gong', 'marimba', 'beep', 'buzzer'];

  const THEMES = ['color', 'dark', 'light', 'safe']; // 画面の配色：標準・暗い・明るい・色覚に配慮

  function defaultState() {
    return {
      phase: 'idle',        // idle | running | paused
      kind: 'talk',         // 'talk' | 'break'（休憩＝次の講演までのカウントダウン）
      speaker: '',          // 講演者（休憩中は次の講演者）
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
      finalRung: false,     // 全体終了のベルを実際に鳴らしたか
      fracMs: 0,            // 一時停止した時の、1秒に満たない経過分
      tickAt: 0,            // どの時刻（ms）まで時計を進めたか
      autoQa: true,         // 講演時間が来たら自動で質疑へ移る（false＝超過を数えて手動で移る）
      stayTalk: false,      // 発表練習：autoQa でも移らず、超過を数える（保存しない）
      rev: 2,               // 保存した設定の版。2 で autoQa の標準が「自動」になった
      message: '',
      msgAt: 0,             // メッセージを出した時刻（ms）。「了解」がどのメッセージへのものかの目印も兼ねる
      msgAck: false,        // 表示側で「了解」が押されたか
      msgSec: 0,            // メッセージを自動で消すまでの秒数（0＝消さない）
      quick: null,          // 定型メッセージ（null＝言語ごとの既定）
      lang: 'ja',           // 'ja' | 'en'
      clockScope: 'phase',  // 'phase' | 'total'（全体=質疑込み）
      bellSound: 'clearbell', // SOUNDS のいずれか（bell.js の ORDER と一致）
      ipadBell: true,       // iPad でベルを鳴らすか
      theme: 'color',       // THEMES のいずれか
      volume: 0.9,          // 0–1
      pitch: 1.0,           // 周波数倍率
      bellGap: 1.0,         // 2鈴・3鈴の間隔の倍率（0.5–3）
      presets: [[10, 5, 3, 0], [15, 5, 3, 0], [20, 5, 5, 0], [25, 5, 5, 0], [30, 10, 5, 0], [45, 15, 5, 0]],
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
    let undone = false;
    if (state.segment === 'qa') {
      if (crossed(0)) bells.push('final');
    } else {
      // 予鈴は講演中だけ
      if (after > 0 && [state.talkWarnSec, state.talkWarn2Sec].some((w) => w > 0 && crossed(w))) bells.push('warn');
      if (state.qaSec > 0 && crossed(0)) {
        bells.push('talkEnd');
        if (state.autoQa && !state.stayTalk && state.phase === 'running') undone = enterQa(state); // 手動の設定なら、講演のまま超過を数え、「質疑応答へ」で移る
      }
      if (crossed(-state.qaSec)) bells.push('final'); // 質疑の時間まで使い切った（質疑なしなら講演終了）
    }
    // 延長した分は、もう一度知らせる
    if (state.segment === 'talk' && state.remainingSec > 0) state.talkEndRung = false;
    if (totalLeft(state) > 0) state.finalRung = false;
    return undone ? due(state) : bells.slice(-1);
  }

  // 鳴らすベルを確定する：講演終了を知らせたかを覚えておく
  function emit(state, bells) {
    if (bells.some((b) => b !== 'warn')) state.talkEndRung = true;
    if (bells.includes('final')) state.finalRung = true;
    return state.kind === 'break' ? bells.map((b) => (b === 'final' ? 'warn' : b)) : bells; // 休憩の終わりは1鈴
  }
  // 質疑まで含めた残り（秒）。操作画面は、これが残っている間のリセットを2度押しにする
  function totalLeft(state) { return state.remainingSec + (state.segment === 'qa' ? 0 : state.qaSec); }
  // 時間を過ぎているのに、まだ鳴らしていないベル（一時停止中の時間調整などで静かに跨いだ分）
  function due(state) {
    if (totalLeft(state) <= 0) return state.finalRung ? [] : ['final'];
    return state.segment === 'talk' && state.remainingSec <= 0 && !state.talkEndRung ? ['talkEnd'] : [];
  }

  // 質疑へ移る。講演の超過分は質疑から引く＝全体の終了予定がずれない。
  // 誤って講演に戻してすぐ（30秒以内）なら質疑の続きから。その時だけ true を返す。
  function enterQa(state) {
    state.talkLeftSec = state.remainingSec;
    state.segment = 'qa';
    say(state, ''); // 講演中の「あと5分です」を、質疑に持ち越さない
    const undo = state.qaUndo;
    const away = undo ? undo.talk - state.talkLeftSec : -1; // 講演に戻していた秒数
    const undone = away >= 0 && away <= 30;
    state.remainingSec = undone ? undo.qa - away : state.qaSec + Math.min(0, state.talkLeftSec);
    if (undone && undo.final) state.finalRung = true; // 鳴らし終えた質疑に戻っただけ
    state.qaUndo = null;
    return undone;
  }

  // running の間、実時刻との差だけ進める。呼ばれる間隔が乱れても、端末のスリープで止まっていても、時計は遅れない。
  const LATE_BELL_SEC = 90; // これより長く止まっていた間のベルは、今さら鳴らさない
  function tick(state, now = Date.now()) {
    if (state.message && state.msgSec > 0) {
      if (state.msgAt > now) state.msgAt = now; // 端末の時計が戻された
      if (now - state.msgAt >= state.msgSec * 1000) say(state, '', now);
    }
    if (state.phase !== 'running') return [];
    if (!(state.tickAt <= now)) state.tickAt = now; // 端末の時計が戻された
    const d = Math.floor((now - state.tickAt) / 1000);
    if (d < 1) return [];
    state.tickAt += d * 1000;
    if (state.segment === 'qa') state.talkLeftSec -= d; // 「講演に戻す」に備えて講演側も進める
    const bells = advance(state, d);
    const rung = emit(state, bells); // 鳴らさない時も、知らせたことにする（一時停止→再開で今さら鳴るのを防ぐ）
    return d > LATE_BELL_SEC ? [] : rung;
  }

  // 設定永続化の対象キー（走行中の時計＝phase/segment/remainingSec/message は保存しない）
  const CONFIG_KEYS = ['rev', 'talkSec', 'qaSec', 'talkWarnSec', 'talkWarn2Sec', 'bellSound', 'ipadBell', 'volume', 'pitch', 'bellGap', 'presets', 'lang', 'clockScope', 'autoQa', 'theme', 'msgSec', 'quick'];
  const CONFIG_ACTIONS = new Set(['set', 'setBellSound', 'setIpadBell', 'setVolume', 'setPitch', 'setBellGap', 'setPresets', 'setLang', 'setClockScope', 'setAutoQa', 'setTheme', 'setMsgSec', 'setQuick']);

  // 進行中の時計の記録と復元（サーバの再起動・ページの再読み込み用）。止まっていた時間も tick が数える
  const RESTORE_WITHIN_MS = 10 * 60 * 1000; // これより長く止まっていたら別の講演とみなし、復元しない
  const DURATIONS = ['talkSec', 'qaSec', 'talkWarnSec', 'talkWarn2Sec'];
  function saveSession(state, now = Date.now()) {
    const out = { savedAt: now };
    for (const k of ['kind', 'speaker', 'title', 'phase', 'segment', 'remainingSec', 'talkLeftSec', 'qaUndo', 'talkEndRung', 'finalRung', 'message', 'msgAt', 'msgAck', 'tickAt', ...DURATIONS]) out[k] = state[k];
    return out;
  }
  function restoreSession(state, s, now = Date.now()) {
    if (!s || !['running', 'paused'].includes(s.phase) || !['talk', 'qa'].includes(s.segment)) return false;
    const ok = (v) => Number.isInteger(v) && Math.abs(v) <= 10 * MAX_SEC;
    if (![s.remainingSec, s.talkLeftSec, ...DURATIONS.map((k) => s[k])].every(ok) || DURATIONS.some((k) => s[k] < 0)) return false;
    if (!Number.isInteger(s.tickAt) || !Number.isInteger(s.savedAt)) return false;
    if (now < s.savedAt || now - s.savedAt > RESTORE_WITHIN_MS) return false;
    if (s.phase === 'running' && Math.abs(s.savedAt - s.tickAt) > RESTORE_WITHIN_MS) return false;
    const u = s.qaUndo;
    for (const k of ['phase', 'segment', 'remainingSec', 'talkLeftSec', 'tickAt', ...DURATIONS]) state[k] = s[k]; // 時間設定も、その講演のものに戻す
    state.qaUndo = u && ok(u.qa) && ok(u.talk) ? { qa: u.qa, talk: u.talk, final: !!u.final } : null;
    state.talkEndRung = !!s.talkEndRung;
    state.finalRung = !!s.finalRung;
    say(state, s.message, now);
    if (Number.isInteger(s.msgAt) && s.msgAt <= now) state.msgAt = s.msgAt; // 自動で消えるまでの時間も続きから
    state.msgAck = !!s.msgAck;
    setInfo(state, s);
    return true;
  }

  function setInfo(state, c) {
    state.kind = c.kind === 'break' ? 'break' : 'talk';
    state.speaker = cleanMessage(c.speaker, 120);
    state.title = cleanMessage(c.title, 120);
  }

  function say(state, text, now) {
    state.message = cleanMessage(text);
    state.msgAt = now;
    state.msgAck = false;
  }
  // 定型メッセージの一覧（空なら null＝既定）
  function normalizeQuick(list) {
    const out = Array.isArray(list) ? list.map((x) => cleanMessage(x, 80).trim()).filter(Boolean).slice(0, 12) : [];
    return out.length ? out : null;
  }

  // 空白だけなら空に。200字の上限で絵文字などを途中で割らない
  function cleanMessage(text, max = 200) {
    return typeof text === 'string' && text.trim() ? Array.from(text).slice(0, max).join('') : '';
  }

  // 保存した設定の読み込み（手編集や破損もありうるので、型と範囲が合う項目だけを使い、ほかは既定のまま）
  function applyConfig(state, raw) {
    const c = raw && typeof raw === 'object' ? raw : {};
    const num = (k, lo, hi) => { if (typeof c[k] === 'number' && Number.isFinite(c[k])) state[k] = Math.max(lo, Math.min(hi, c[k])); };
    for (const k of DURATIONS) { num(k, k === 'talkSec' ? 1 : 0, MAX_SEC); state[k] = Math.round(state[k]); }
    num('volume', 0, 1); num('pitch', 0.25, 4); num('bellGap', 0.5, 3); num('msgSec', 0, 600);
    if (c.quick) state.quick = normalizeQuick(c.quick);
    if (typeof c.ipadBell === 'boolean') state.ipadBell = c.ipadBell;
    if (typeof c.autoQa === 'boolean' && c.rev >= 2) state.autoQa = c.autoQa; // 古い保存の「手動」は、選んだものでなく当時の標準
    if (SOUNDS.includes(c.bellSound)) state.bellSound = c.bellSound;
    if (THEMES.includes(c.theme)) state.theme = c.theme;
    if (['ja', 'en'].includes(c.lang)) state.lang = c.lang;
    if (['phase', 'total'].includes(c.clockScope)) state.clockScope = c.clockScope;
    try { state.presets = normalizePresets(c.presets) || state.presets; } catch (_) {}
    state.remainingSec = state.talkSec;
  }

  // 時間が過ぎたことの見せ方：'end'＝質疑まで含めた全体の時間を使い切った（画面いっぱいに「時間切れ」）、
  // 'qa'＝講演時間が来て質疑に入っている（控えめに知らせる）、''＝それ以外。
  // 質疑中も talkLeftSec は進み続ける。早めに質疑へ移った時は、後で講演の時刻が来ても何も出さない
  function timeUp(s) {
    if (s.kind === 'break' || s.phase === 'idle') return '';
    if (s.phase === 'running' && totalLeft(s) <= 0) return 'end';
    return s.segment === 'qa' && s.talkLeftSec <= 0 && s.remainingSec - s.qaSec >= s.talkLeftSec ? 'qa' : '';
  }

  // 届いた情報がどれだけ滞留していたかの推定（ms）。相手の時計は合っていないので、最近いちばん速く届いたものを基準にする
  function clockSync() {
    let cur = Infinity, prev = Infinity, since = null;
    return {
      delay(sentAt, now = Date.now()) {
        const d = now - sentAt;
        cur = Math.min(cur, d);
        const late = d - Math.min(cur, prev);
        if (since === null) since = now;
        if (now - since > 60000 || now < since) { prev = cur; cur = Infinity; since = now; } // 相手の時計が直されても、1〜2分で追いつく
        return late;
      },
    };
  }

  // コマンド適用。ringBell の代わりに鳴らすベルを bells に積み、{ok, bells, persist} を返す。
  function applyCommand(state, cmd, now = Date.now()) {
    const bells = tick(state, now); // 先に時計を現在に合わせる
    let ok = true;
    switch (cmd.action) {
      case 'start':
        if (state.phase === 'running') break;
        state.phase = 'running';
        state.tickAt = now - state.fracMs;
        if (state.remainingSec <= 0) {
          bells.push(...emit(state, due(state)));
          if (state.autoQa && !state.stayTalk && state.segment === 'talk' && state.qaSec > 0 && bells.length) enterQa(state);
        }
        break;
      case 'pause':
        if (state.phase === 'running') { state.phase = 'paused'; state.fracMs = now - state.tickAt; }
        break;
      case 'reset':
        state.phase = 'idle';
        state.segment = 'talk';
        state.remainingSec = state.talkSec;
        state.qaUndo = null;
        state.talkEndRung = false;
        state.finalRung = false;
        state.fracMs = 0;
        say(state, '', now); // 前の講演者へのメッセージを次へ持ち越さない
        break;
      case 'info': // 名前だけを直す（時計と種別はそのまま）
        setInfo(state, { kind: state.kind, speaker: cmd.speaker, title: cmd.title });
        break;
      case 'load': // プログラムの1件＝時間に加えて名前と種別も入れ替える
      case 'set': {
        if (state.phase !== 'idle') break; // 進行中の講演を消さない（先に「次の講演へ」かリセット）
        const talkMin = Number(cmd.talkMin);
        const qaMin = Number(cmd.qaMin);
        const talkWarnMin = Number(cmd.talkWarnMin);
        const talkWarn2Min = Number(cmd.talkWarn2Min);
        if (Number.isFinite(talkMin) && talkMin > 0) state.talkSec = Math.max(1, clampSec(talkMin * 60));
        if (Number.isFinite(qaMin) && qaMin >= 0) state.qaSec = clampSec(qaMin * 60);
        if (Number.isFinite(talkWarnMin) && talkWarnMin >= 0) state.talkWarnSec = clampSec(talkWarnMin * 60);
        if (Number.isFinite(talkWarn2Min) && talkWarn2Min >= 0) state.talkWarn2Sec = clampSec(talkWarn2Min * 60);
        if (cmd.action === 'load') setInfo(state, cmd);
        else if (state.kind === 'break' && (state.qaSec || state.talkWarnSec || state.talkWarn2Sec)) setInfo(state, {}); // 休憩に講演の設定を入れた＝講演にする
        state.segment = 'talk';
        state.remainingSec = state.talkSec;
        state.phase = 'idle';
        break;
      }
      case 'segment': {
        const to = cmd.to === 'qa' ? 'qa' : 'talk';
        if (state.phase === 'idle' || to === state.segment || (to === 'qa' && !(state.qaSec > 0))) break;
        if (to === 'qa') {
          const undone = enterQa(state);
          bells.push(...emit(state, due(state).length || undone ? due(state) : state.talkEndRung ? [] : ['talkEnd'])); // 切り上げ＝2鈴（超過中なら0で鳴らし済み）
        } else {
          state.qaUndo = { qa: state.remainingSec, talk: state.talkLeftSec, final: state.finalRung };
          state.segment = 'talk';
          state.remainingSec = state.talkLeftSec; // 続けていた場合の残りに戻る（誤操作の取り消し）
          if (state.remainingSec > 0) state.talkEndRung = false;
        }
        break;
      }
      case 'adjust': {
        const d = Number(cmd.deltaSec);
        if (!Number.isFinite(d) || state.phase === 'idle') break;
        const from = state.kind === 'break' && d > 0 ? Math.max(0, state.remainingSec) : state.remainingSec; // 過ぎた休憩は 0 と表示している＝延長も 0 から
        const to = Math.max(-MAX_SEC, Math.min(MAX_SEC, from + Math.round(d)));
        const crossed = advance(state, state.remainingSec - to); // 0 や予鈴を跨いだら、時間が経ったのと同じ扱い
        if (state.phase === 'running') bells.push(...emit(state, crossed));
        break;
      }
      case 'message':
        say(state, cmd.text, now);
        break;
      case 'clearMessage':
        say(state, '', now);
        break;
      case 'ack': // 表示側の「了解」。今出ているメッセージへのものだけ
        if (state.message && cmd.id === state.msgAt) state.msgAck = true;
        break;
      case 'setMsgSec': {
        const s = Number(cmd.value);
        if (Number.isFinite(s)) state.msgSec = Math.max(0, Math.min(600, Math.round(s)));
        break;
      }
      case 'setQuick':
        state.quick = normalizeQuick(cmd.list);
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
      case 'setTheme':
        if (THEMES.includes(cmd.theme)) state.theme = cmd.theme;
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

  return { timeUp, totalLeft, MAX_SEC, clampSec, defaultState, normalizePresets, tick, applyCommand, saveSession, restoreSession, applyConfig, clockSync, CONFIG_KEYS, CONFIG_ACTIONS, SOUNDS, THEMES };
});
