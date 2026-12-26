// ベル音（WebAudio 合成・外部ファイル/依存なし）。iPad・操作画面で共有。
// AudioContext の生成/resume/再生をここに集約し、両ページは Bell.unlock()/ring()/running() を使う。
// soundName = 音色(voice)。bellType(warn/talkEnd/final) = 鳴らすメロディ（音数で 1鈴/2鈴/3鈴）。
// 音色の一覧（ORDER）が正本。許可リストは timer-core.js の SOUNDS と一致させる（build-solo と server が両方を読む）。
(function (root) {
  'use strict';

  // --- 音色（1音をどう鳴らすか） ---
  // 各音色は関数 voice(ctx, out, f, t)。省略可能な属性：
  //   voice.step = 音と音の間隔（秒。無ければ STEP）
  //   voice.seq  = { warn, talkEnd, final } 独自のメロディ（周波数の配列。0 は休符。無ければ SEQ）
  // 「f を無視して一定の高さ」で鳴る音色（卓上ベル・タイマー・目覚まし・ゴング・ブザー）も pitch 倍率だけは反映する。

  // ピッ ピッ … の連打を 1 本のオシレータで作る共通部品（圧電ブザー系）。freqs は交互に使う周波数。
  function pulses(ctx, out, t, freqs, on, off, n, lvl, type) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    g.gain.setValueAtTime(0.0001, t);
    for (let i = 0; i < n; i++) {
      const s = t + i * (on + off);
      o.frequency.setValueAtTime(freqs[i % freqs.length], s);
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(lvl, s + 0.004);
      g.gain.setValueAtTime(lvl, s + on - 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, s + on);
    }
    o.connect(g).connect(out); o.start(t); o.stop(t + n * (on + off) + 0.05);
  }

  // 打楽器の1打を作る共通部品。実物らしく聞こえる要素を重ねる：
  //   ・モード（固有振動）ごとに高さ・強さ・減衰が違う。倍音はきれいな整数倍にならず、高いものほど早く消える
  //   ・鐘は真円でないので、1つのモードが僅かにずれた2音に割れ、ゆっくりうなる（split＝ずれの割合）
  //   ・叩いた瞬間だけ、短い打撃音（帯域を絞ったノイズ）が混じる
  //   ・打つたびに強さと音色がごく僅かに違う
  // modes = [[倍率, 強さ, 減衰秒, split, 立ち上がり秒], ...]  hit = { f, level, dur }
  function strike(ctx, out, f, t, modes, level, hit) {
    const top = (ctx.sampleRate || 44100) * 0.45;
    const vary = (w) => 1 + (Math.random() * 2 - 1) * w;
    const hard = vary(0.06);
    for (const [ratio, amp, dec, split, attack] of modes) {
      const hz = f * ratio;
      if (hz > top) continue; // 出せない高さは折り返して濁る
      const a = attack || 0.0015, lv = level * amp * hard * vary(0.08);
      const pair = split ? [[1 - split / 2, 0.64], [1 + split / 2, 0.36]] : [[1, 1]];
      for (const [k, w] of pair) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = hz * k;
        g.gain.setValueAtTime(0.00001, t);
        g.gain.exponentialRampToValueAtTime(lv * w, t + a);
        g.gain.exponentialRampToValueAtTime(lv * w * 0.001, t + a + dec); // dec 秒で 60 dB 下がる
        g.gain.linearRampToValueAtTime(0, t + a + dec + 0.02);
        o.connect(g).connect(out); o.start(t); o.stop(t + a + dec + 0.03);
      }
    }
    for (const h of ctx.createBufferSource && hit ? [].concat(hit) : []) {
      const n = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain();
      n.buffer = noise(ctx);
      b.type = 'bandpass'; b.frequency.value = Math.min(h.f, top); b.Q.value = h.q || 0.8;
      g.gain.setValueAtTime(h.level * hard, t);
      g.gain.exponentialRampToValueAtTime(h.level * 0.001, t + h.dur);
      n.connect(b).connect(g).connect(out); n.start(t, Math.random() * 0.4); n.stop(t + h.dur + 0.01);
    }
  }
  let noiseBuf = null, roomBuf = null, bufCtx = null;
  function buffers(ctx) { if (bufCtx !== ctx) { bufCtx = ctx; noiseBuf = roomBuf = null; } }
  function noise(ctx) {
    buffers(ctx);
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.6), ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    return noiseBuf;
  }
  // 部屋の響き（約1秒）。左右で違うノイズを減衰させ、後ろほどこもらせる＝小さめの講義室のつもり
  function room(ctx) {
    buffers(ctx);
    if (!roomBuf) {
      const sr = ctx.sampleRate, len = Math.round(sr * 1.0);
      roomBuf = ctx.createBuffer(2, len, sr);
      for (let c = 0; c < 2; c++) {
        const d = roomBuf.getChannelData(c);
        let low = 0;
        for (let i = 0; i < len; i++) {
          const x = i / sr;
          if (x < 0.008) continue; // 直接音のすぐ後は空ける
          const k = 0.75 * Math.exp(-x * 3) + 0.08;
          low += k * (Math.random() * 2 - 1 - low);
          d[i] = low * Math.exp(-x * 6.9);
        }
      }
    }
    return roomBuf;
  }

  // 卓上ベル：研究会のタイムキーパーが鳴らす呼び鈴「チーン」。高さは一定（打つたび同じ音）。
  // 本物の卓上ベルの録音を数種類測り、共通する特徴を写した（録音は使っていない）：
  //   ・固有振動は 1 : 1.83 : 2.87 : 4.1 : 5.5 に近い並びと、その下の弱く長い1本
  //   ・叩いた瞬間の主役は 8〜11 kHz の高い響きで、0.5秒ほどで消える。2.8 kHz 付近は弱いが 4 秒以上残る
  // tone = [低域, 中高域, 高域] の強さ。強く叩くほど高域が増える
  function callBell(ctx, out, t, base, tone, level) {
    const [low, mid, high] = tone;
    strike(ctx, out, base * pitch, t, [
      [0.39, 0.022, 5.0], [1, 0.10 * low, 4.2, 0.0020], [1.83, 0.10 * low, 2.3, 0.0018],
      [2.87, 0.50 * mid, 1.0, 0.0008], [2.885, 0.10 * mid, 1.5], [4.08, 0.62 * high, 0.45, 0.0010], [5.46, 0.10 * high, 0.24, 0.0016],
      [0.51, 0.02, 0.3], [2.41, 0.03 * mid, 0.4], [3.12, 0.04 * mid, 0.3],
    ], level, [
      { f: 9000 * pitch, level: 0.30 * level * high, dur: 0.022, q: 0.6 }, // 金属に当たる音
      { f: 3200, level: 0.20 * level, dur: 0.016, q: 0.7 },
      { f: 900, level: 0.22 * level, dur: 0.06, q: 0.9 },                  // 台とボタンの音
    ]);
  }
  function voiceDeskBell(ctx, out, f, t) { callBell(ctx, out, t, 2800, [1.3, 1.15, 0.9], 0.66); }
  voiceDeskBell.step = 0.6;
  voiceDeskBell.room = 0.25; voiceDeskBell.tail = 5.1;
  function voiceDeskBellSoft(ctx, out, f, t) { callBell(ctx, out, t, 2650, [2, 1.1, 0.3], 0.8); }
  voiceDeskBellSoft.step = 0.6;
  voiceDeskBellSoft.room = 0.3; voiceDeskBellSoft.tail = 5.1;
  function voiceDeskBellLow(ctx, out, f, t) { callBell(ctx, out, t, 2256, [2.2, 0.8, 0.7], 0.68); }
  voiceDeskBellLow.step = 0.65;
  voiceDeskBellLow.room = 0.3; voiceDeskBellLow.tail = 5.1;

  // タイマー：キッチンタイマーのアラーム「ピピピピ」（2.2 kHz 矩形波・4 連）。1鈴＝1 回、2鈴＝2 回、3鈴＝3 回。
  function voiceTimer(ctx, out, f, t) { pulses(ctx, out, t, [2200 * pitch], 0.06, 0.06, 4, 0.22, 'square'); }
  voiceTimer.step = 0.8;

  // 目覚まし：高さの違う 2 音を素早く交互に「ピロピロピロ」（8 連）。
  function voiceAlarm(ctx, out, f, t) { pulses(ctx, out, t, [2600 * pitch, 1950 * pitch], 0.045, 0.025, 8, 0.2, 'square'); }
  voiceAlarm.step = 0.9;

  // ビープ：丸い電子音 1 音（正弦波）。
  function voiceBeep(ctx, out, f, t) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.4, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    o.connect(g).connect(out); o.start(t); o.stop(t + 0.5);
  }

  // チャイム：鉄琴。両端が自由な金属の棒の固有振動（1 : 2.76 : 5.40）で鳴らす。
  function voiceChime(ctx, out, f, t) {
    strike(ctx, out, f, t, [[1, 1.0, 2.4, 0.0008], [2.756, 0.30, 1.1], [5.404, 0.12, 0.45], [8.93, 0.04, 0.2]], 0.42, { f: 5000, level: 0.12, dur: 0.012 });
  }
  voiceChime.step = 0.42;
  voiceChime.room = 0.5; voiceChime.tail = 2.5;

  // 学校チャイム：ウェストミンスターの鐘「キーンコーンカーンコーン」。1鈴＝1 節（4 音）、2鈴＝2 節、3鈴＝3 節。
  // のど自慢の鐘のような金属の管。節の終わりに休符（0）を 1 つ置く。
  function voiceSchool(ctx, out, f, t) {
    strike(ctx, out, f, t, [[1, 0.8, 3.4, 0.0012], [2, 0.55, 2.6, 0.0009], [3.0, 0.30, 1.8], [4.16, 0.16, 1.1], [5.43, 0.08, 0.7]], 0.36, { f: 2600, level: 0.10, dur: 0.02 });
  }
  voiceSchool.step = 0.68;
  voiceSchool.room = 0.8; voiceSchool.tail = 3.5;

  // ピンポーン：玄関チャイム／正解音。ミ→ド の 2 音を伸ばす（基音＋オクターブ上を少し）。
  function voiceDoorbell(ctx, out, f, t) {
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), g2 = ctx.createGain();
    o.type = 'sine'; o.frequency.value = f;
    o2.type = 'sine'; o2.frequency.value = f * 2; g2.gain.value = 0.25;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.4, t + 0.015);
    g.gain.setValueAtTime(0.4, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    o.connect(g); o2.connect(g2).connect(g); g.connect(out);
    o.start(t); o.stop(t + 0.95); o2.start(t); o2.stop(t + 0.95);
  }
  voiceDoorbell.step = 0.42;

  // ベル：手で振る鐘・教会の鐘。鐘に特有の並び（1オクターブ下のうなり音、短3度、5度、オクターブ）で鳴らす。
  function voiceBell(ctx, out, f, t) {
    strike(ctx, out, f, t, [
      [0.5, 0.30, 4.2, 0.0015], [1, 0.9, 3.2, 0.0010], [1.19, 0.28, 2.4, 0.0010], [1.5, 0.14, 1.6], [2, 0.62, 2.0, 0.0006],
      [2.51, 0.16, 1.1], [3.01, 0.18, 0.9], [4.17, 0.10, 0.5], [5.43, 0.05, 0.3],
    ], 0.32, { f: 3800, level: 0.12, dur: 0.02 });
  }
  voiceBell.step = 0.62;
  voiceBell.room = 0.7; voiceBell.tail = 4.3;

  // ゴング：低く長く響く銅鑼。低い音が先に立ち、高い響きが少し遅れて広がる。高さは一定（G3 基準）。
  function voiceGong(ctx, out, f, t) {
    strike(ctx, out, 196 * pitch, t, [
      [0.5, 0.35, 5.5, 0.004, 0.01], [1, 1.0, 5.0, 0.003, 0.012], [1.47, 0.55, 4.0, 0.003, 0.03], [2.09, 0.42, 3.4, 0.002, 0.06], [2.56, 0.34, 3.0, 0.002, 0.09],
      [3.39, 0.28, 2.4, 0.002, 0.13], [4.08, 0.20, 2.0, 0, 0.16], [5.27, 0.14, 1.6, 0, 0.20], [6.65, 0.10, 1.2, 0, 0.22], [8.4, 0.06, 0.9, 0, 0.24],
    ], 0.34, { f: 420, level: 0.5, dur: 0.07 });
  }
  voiceGong.step = 1.5;
  voiceGong.room = 0.8; voiceGong.tail = 5.6;

  // 木琴：乾いた短い木の音。板の裏を削って倍音を3倍に合わせてあり、すぐに消える。
  function voiceMarimba(ctx, out, f, t) {
    strike(ctx, out, f, t, [[1, 1.0, 0.75], [3.0, 0.28, 0.24], [6.1, 0.10, 0.10], [9.8, 0.04, 0.05]], 0.5, { f: 1500, level: 0.35, dur: 0.02 });
  }
  voiceMarimba.step = 0.3;
  voiceMarimba.room = 0.4; voiceMarimba.tail = 0.9;

  // ブザー：クイズの不正解音風「ブー」（低いのこぎり波）。1鈴＝ブー、2鈴＝ブーブー、3鈴＝ブーブーブー。
  function voiceBuzzer(ctx, out, f, t) {
    const dur = 0.45, lvl = 0.18;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sawtooth'; o.frequency.value = 160 * pitch;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(lvl, t + 0.01);
    g.gain.setValueAtTime(lvl, t + dur - 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.05);
  }
  voiceBuzzer.step = 0.6;

  const VOICES = {
    deskbell: voiceDeskBell, deskbell_soft: voiceDeskBellSoft, deskbell_low: voiceDeskBellLow, timer: voiceTimer, alarm: voiceAlarm, school: voiceSchool, doorbell: voiceDoorbell, chime: voiceChime,
    bell: voiceBell, gong: voiceGong, marimba: voiceMarimba, beep: voiceBeep, buzzer: voiceBuzzer,
  };
  const ORDER = ['deskbell', 'deskbell_soft', 'deskbell_low', 'timer', 'alarm', 'school', 'doorbell', 'chime', 'bell', 'gong', 'marimba', 'beep', 'buzzer'];
  const LABELS = {
    deskbell: { ja: '卓上ベル', en: 'Desk bell' },
    deskbell_soft: { ja: '卓上ベル（やわらかめ）', en: 'Desk bell (soft)' },
    deskbell_low:  { ja: '卓上ベル（低め）', en: 'Desk bell (low)' },
    timer:    { ja: 'タイマー', en: 'Timer' },
    alarm:    { ja: '目覚まし', en: 'Alarm' },
    school:   { ja: '学校チャイム', en: 'School bell' },
    doorbell: { ja: 'ピンポーン', en: 'Doorbell' },
    chime:    { ja: 'チャイム', en: 'Chime' },
    bell:     { ja: 'ベル', en: 'Bell' },
    gong:     { ja: 'ゴング', en: 'Gong' },
    marimba:  { ja: '木琴', en: 'Xylophone' },
    beep:     { ja: 'ビープ', en: 'Beep' },
    buzzer:   { ja: 'ブザー', en: 'Buzzer' },
  };
  const DEFAULT = 'deskbell'; // 研究会で最も標準的な合図（呼び鈴）

  const N = { G4: 392.0, C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880.0 };
  const SEQ = {
    warn:    [N.A5],                 // 1鈴：高めに1音
    talkEnd: [N.G5, N.E5],           // 2鈴：下降2音（ピンポン）
    final:   [N.G5, N.E5, N.C5],     // 3鈴：下降3音（G-E-C＝終止感）
  };
  // ウェストミンスター（ハ長調に移調）：第 1〜3 節。各節の末尾に休符。
  const W1 = [N.E5, N.C5, N.D5, N.G4, 0], W2 = [N.C5, N.D5, N.E5, N.C5, 0], W3 = [N.E5, N.D5, N.C5, N.G4, 0];
  voiceSchool.seq = { warn: W1, talkEnd: [...W1, ...W2], final: [...W1, ...W2, ...W3] };
  // ピンポーン：ミ→ド。2鈴・3鈴は休符を挟んで繰り返す。
  const DB = [N.E5, N.C5];
  voiceDoorbell.seq = { warn: DB, talkEnd: [...DB, 0, ...DB], final: [...DB, 0, ...DB, 0, ...DB] };
  const STEP = 0.34;

  // --- AudioContext 管理（集約） ---
  let ctx = null;
  let volume = 0.9; // 0–1（master gain）
  function setVolume(v) {
    const n = Number(v);
    if (Number.isFinite(n)) volume = Math.max(0, Math.min(1, n));
  }
  let pitch = 1.0; // 全音の周波数倍率（音の高さ）
  function setPitch(p) {
    const n = Number(p);
    if (Number.isFinite(n)) pitch = Math.max(0.25, Math.min(4, n));
  }
  let gap = 1.0; // 2鈴・3鈴の打つ間隔の倍率（音色ごとの基準間隔 × gap）
  function setGap(g) {
    const n = Number(g);
    if (Number.isFinite(n)) gap = Math.max(0.5, Math.min(3, n));
  }
  // 音色 soundName の、いまの設定での打つ間隔（秒）。UI の表示用。
  function interval(soundName) {
    const voice = VOICES[soundName] || VOICES[DEFAULT];
    return (voice.step || STEP) * gap;
  }

  function getCtx() {
    try {
      if (!ctx || ctx.state === 'closed') {           // closed なら作り直す
        const AC = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
        if (!AC) return null;
        ctx = new AC();
      }
    } catch (_) { return null; }
    return ctx;
  }

  // ユーザー操作のタイミングで呼ぶ：生成＋resume（解錠）
  function unlock() {
    const c = getCtx();
    if (c && c.state !== 'running') { try { c.resume(); } catch (_) {} }
    return c;
  }

  function running() { return !!ctx && ctx.state === 'running'; }

  function playInto(c, bellType, soundName) {
    const voice = VOICES[soundName] || VOICES[DEFAULT];
    const seq = (voice.seq && voice.seq[bellType]) || SEQ[bellType]; // 音色独自のメロディがあればそれを使う
    if (!seq) return;
    const nodes = [];
    const master = c.createGain();
    master.gain.value = volume;
    master.connect(c.destination);
    if (voice.room && c.createConvolver) { // 部屋の響きを薄く足す
      const wet = c.createGain(), conv = c.createConvolver();
      wet.gain.value = voice.room; conv.buffer = room(c);
      master.connect(conv).connect(wet).connect(c.destination);
      nodes.push(wet, conv);
    }
    const step = (voice.step || STEP) * gap; // 音色ごとの基準間隔 × 利用者の倍率
    let t = c.currentTime + 0.02;
    for (const f of seq) { if (f) voice(c, master, f * pitch, t); t += step; } // 0 は休符。ピッチ倍率を適用
    // 後始末（master ノードのリーク防止）
    const ms = (seq.length * step + (voice.tail || 1) + 1.5) * 1000;
    try { setTimeout(() => { try { [master, ...nodes].forEach((n) => n.disconnect()); } catch (_) {} }, ms); } catch (_) {}
  }

  // ベルを鳴らす。suspended なら resume の完了を待ってから鳴らす（iOS 対策の肝）。
  function ring(bellType, soundName) {
    const c = getCtx();
    if (!c) return;
    const go = () => { try { playInto(c, bellType, soundName); } catch (_) {} };
    if (c.state === 'running') { go(); return; }
    try {
      const asked = Date.now();
      const p = c.resume();
      // 解錠前に来たベルは、画面に触れた時点で古くなっていれば鳴らさない
      if (p && p.then) p.then(() => { if (Date.now() - asked < 3000) go(); }).catch(() => {}); else go();
    } catch (_) { go(); }
  }

  const api = { playInto, VOICES, ORDER, LABELS, SEQ, DEFAULT, unlock, ring, running, setVolume, setPitch, setGap, interval };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.Bell = api;
})(typeof window !== 'undefined' ? window : null);
