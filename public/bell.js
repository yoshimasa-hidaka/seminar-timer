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
  // 録音は入っていない。本物の卓上ベルの録音（CC0）を分析して得た数値から、その場で計算して作る：
  //   modes = 固有振動の並び（高さ Hz, 減衰 1/秒, cos の強さ, sin の強さ）を足し合わせる
  //   noise = 叩いた瞬間の雑音。帯域（NOISE_HZ の間）ごとの、時刻（NOISE_AT 秒）での強さ
  // 分析元：1 = freesound.org/s/685111（tonmayster）, 2 = /s/513941（Paleblood）, 3 = /s/398281（FlashTrauma）
  const NOISE_HZ = [150, 400, 800, 1500, 2500, 4000, 6000, 8500, 11500, 15000];
  const NOISE_AT = [0.001, 0.0035, 0.0075, 0.015, 0.03, 0.06];
  const BELLS = {
  deskbell: {
    modes: [11174.81,18.49,0.0554,0.8702,7834.58,8.038,0.3936,-0.0863,11177.71,29.71,-0.4809,-0.1371,11171.41,27.96,0.2474,-0.2699,7824.04,17.54,0.1135,0.0922,11166.49,33.28,-0.1282,-0.0396,2722.33,1.151,-0.0255,-0.0113,7833.06,9.267,-0.0554,-0.0525,7845.65,30.52,-0.1234,-0.0368,7814.38,21,-0.0412,0.0794,7913.11,87.86,-0.1441,-0.0539,11190.72,38.69,0.0768,0.0238,8398.54,82.08,0.0613,-0.0145,14965.32,50.68,-0.0210,-0.0965,8242.83,207,-0.1158,-0.0313,8389.50,54.93,-0.0265,0.0359,5003.78,6.517,-0.0007,-0.0295,7865.12,40.82,-0.0267,0.0632,8369.46,59.14,-0.0089,0.0405,11161.80,17.49,0.0230,-0.0311,7818.86,15.1,0.0140,0.0307,5004.46,1.992,0.0061,0.0106,11548.32,153.9,0.0801,-0.0998,11295.64,143.1,-0.1014,-0.0192,1034.58,1.278,0.0063,0.0057,7850.32,17.42,0.0157,0.0311,7732.56,48.29,0.0372,0.0131,14946.93,63.68,0.0219,0.0818,7807.22,17.16,-0.0235,-0.0075,5013.58,2.402,0.0078,0.0050,14981.20,54.56,-0.0256,-0.0480,11146.65,29.69,0.0317,0.0171,11185.07,10.06,0.0172,-0.0053,10344.06,130.5,-0.0457,-0.0164,10888.63,107.8,0.0422,-0.0407,7982.68,166.4,-0.0259,-0.0171,7829.78,1.757,-0.0073,-0.0004,8322.64,63.93,-0.0268,-0.0172,8083.21,27.85,-0.0068,-0.0211,11156.76,6.742,-0.0085,0.0064,7716.58,32.65,0.0122,0.0197,11027.43,33.11,0.0279,0.0055,11047.25,46.75,0.0336,-0.0045,11006.48,28.76,0.0248,0.0020,11563.67,74.26,-0.0461,0.0071,8302.22,66.73,-0.0232,0.0084,1476.33,64.44,0.0011,0.0010,8977.84,101,-0.0144,-0.0375,7606.70,127,0.0445,-0.0307,10281.06,112.8,-0.0095,-0.0468,1504.27,79.75,0.0055,0.0070,2723.07,14.67,-0.0110,0.0028,7812.72,6.495,-0.0039,-0.0081,1438.34,56.12,-0.0058,0.0076,8098.69,50.75,-0.0107,-0.0190,11525.46,49.81,0.0167,0.0261,8080.19,18.79,0.0131,0.0029,12238.98,86.86,0.0127,0.0177,12275.01,199.5,0.0391,-0.0239,14953.83,27.51,-0.0028,0.0064,14519.80,62.24,0.0036,0.0118,11133.59,17.86,0.0107,-0.0150,8827.51,84.32,-0.0017,-0.0153,14845.33,95.57,0.0171,-0.0116],
    noise: [[0.0062,0.0064,0.0103,0.005,0.0014,0.0007],[0.003,0.0021,0.0013,0.001,0.0005,0.0003],[0.0093,0.0074,0.0041,0.0044,0.0033,0.0033],[0.0071,0.0046,0.006,0.0045,0.0032,0.0027],[0.0219,0.0159,0.0139,0.009,0.0028,0.0022],[0.0199,0.0183,0.0138,0.0062,0.0042,0.0025],[0.0212,0.0165,0.0262,0.0279,0.0154,0.0038],[0.0689,0.0323,0.035,0.0221,0.0091,0.007],[0.0467,0.0216,0.0185,0.0153,0.0058,0.0024]] },
  deskbell2: {
    modes: [8784.63,77.56,0.4289,2.6535,5744.41,5.375,-0.4496,-0.4775,8797.34,22.38,0.1508,-0.5484,8761.63,77.56,-0.7329,-0.7576,8105.48,50.74,-0.6468,-0.0233,8776.53,26.22,-0.2192,-0.4607,8801.25,19.42,-0.2317,-0.1222,5743.09,20.73,0.2495,-0.1004,8794.59,9.795,0.1600,-0.0664,3100.02,2.601,-0.0165,0.0833,8757.47,11.68,0.1504,0.0925,8120.55,45.87,0.2962,-0.0128,8115.40,19.9,0.0074,0.1811,5741.31,9.861,0.0172,0.1136,8815.22,67.47,0.0122,-0.2253,8717.53,11.54,-0.0555,0.1005,8748.92,116.5,-0.5213,-0.2180,8093.67,58.79,0.1999,-0.1630,8704.14,62.58,0.1911,0.0945,8724.54,32.57,0.2396,-0.0284,8736.38,23.05,0.1012,-0.1058,5578.75,128.1,0.3001,0.2488,5730.94,4.988,-0.0457,-0.0462,8715.28,7.788,0.0347,-0.0576,3109.38,2.13,-0.0290,-0.0152,1177.41,2.777,0.0079,0.0272,5869.31,89.88,0.0591,0.0599,5851.28,118,-0.0774,0.0887,8107.16,9.112,-0.0530,-0.0342,5758.85,48.02,-0.0461,0.0552,8695.05,51.56,0.0042,-0.0211,5735.65,27.15,0.0373,0.0417,5749.87,13.02,0.0738,0.0178,8990.14,34.7,0.0153,-0.0645,8751.09,4.484,-0.0026,0.0331,12574.62,14.81,-0.0585,-0.0096,9221.32,126.9,0.1600,-0.0593,5918.22,89.16,0.0185,0.0494,9180.91,106,0.2155,-0.0123,7953.67,149,0.0861,-0.0042,5562.31,51.57,-0.0653,0.0245,8657.94,65.44,-0.0264,-0.0301,8739.92,12.53,-0.0453,-0.0292,15687.17,51.86,-0.0614,0.0063,3102.42,7.294,-0.0106,-0.0310,8699.91,9.911,-0.0322,0.0025,8759.04,2.575,-0.0186,-0.0029,8730.84,21.99,0.0196,-0.0790,1137.44,1.148,-0.0050,0.0139,1142.84,39.58,-0.0197,-0.0133,3101.15,0.8755,0.0044,-0.0091,8743.62,7.401,-0.0144,-0.0283,7965.16,55.64,-0.0358,-0.0341,8852.79,85.84,0.0139,0.1500,5589.82,67.92,-0.0254,-0.1526,1592.39,155.4,0.0661,0.0156,10680.17,48.19,-0.0135,0.0349,3112.53,22.06,0.0148,-0.0152,5813.29,83.34,-0.0903,0.0407,6527.79,123.1,0.0078,-0.0403,3110.08,1.325,0.0068,-0.0088,1178.13,1.188,-0.0104,0.0104,8764.17,3.378,0.0119,0.0111,12576.79,12.19,0.0280,-0.0314],
    noise: [[0.0071,0.0049,0.0026,0.0019,0.0018,0.0006],[0.0122,0.0064,0.0059,0.0061,0.002,0.0019],[0.0128,0.0113,0.0163,0.0088,0.0087,0.0095],[0.0314,0.0151,0.0155,0.012,0.008,0.0069],[0.0467,0.0276,0.0173,0.0165,0.0109,0.0073],[0.1697,0.0666,0.0351,0.0321,0.0249,0.0125],[0.1114,0.0632,0.0387,0.046,0.0226,0.0189],[0.08,0.0668,0.049,0.0389,0.024,0.0188],[0.0802,0.0651,0.0458,0.022,0.0157,0.0064]] },
  deskbell3: {
    modes: [8088.25,20.31,-0.4866,0.4468,11507.30,19.99,-0.2688,-0.1619,2852.47,1.414,0.0544,-0.0381,8115.30,6.575,0.0964,-0.1028,8092.36,20.13,0.0796,-0.1557,11501.83,19.5,-0.0142,0.1910,11512.18,16.49,0.0983,0.1124,11479.97,52.98,0.2175,-0.1973,8078.85,21.8,0.1334,-0.0290,11472.02,8.323,-0.0540,-0.0742,11462.45,17.62,-0.1191,0.0311,8082.51,12.25,0.0529,-0.0757,11464.80,11.71,-0.0039,0.0932,2877.67,1.716,-0.0059,-0.0290,11515.79,17.84,0.0936,-0.0214,15377.27,37.91,-0.0834,0.1274,5235.63,2.477,0.0155,-0.0099,11467.75,5.97,-0.0126,0.0285,8107.53,12.19,-0.0280,-0.0019,8061.08,92.33,0.0509,-0.1769,7564.39,89.37,-0.1619,0.0372,15346.58,68.98,0.0308,0.2304,11665.21,77.6,0.0268,-0.0483,8124.36,10.55,0.0060,0.0370,8117.85,5.125,0.0019,-0.0299,15366.94,77.83,-0.0592,-0.1282,15288.41,36.59,-0.0151,-0.0650,6886.57,120.5,0.0232,0.0626,1109.53,1.666,0.0139,-0.0018,15354.47,59.59,0.1573,-0.1214,15372.27,31.96,-0.0731,-0.0562,8086.38,5.2,0.0134,0.0185,5218.93,35.55,-0.0409,0.0230,7079.68,65.29,0.0788,0.0042,8049.35,39.71,0.0587,0.0208,8362.28,65,0.0507,-0.0604,8150.32,35.29,0.0654,-0.0360,5234.66,3.08,-0.0150,-0.0167,7057.45,69.84,0.0669,-0.0420,15233.69,63.4,0.0328,-0.0173,5190.14,1.324,0.0103,-0.0091,15322.03,25.23,0.0333,-0.0098,7866.14,54.04,-0.0390,-0.0497,7574.05,53.14,0.0671,0.0569,1784.82,31.17,0.0142,0.0045,15274.41,62.15,-0.0128,-0.0179,6965.88,44.87,0.0685,-0.0117,4672.93,96.6,-0.0064,-0.0392,8209.94,72.83,0.0885,0.0200,11477.66,8.057,0.0256,-0.0041,11486.39,25.08,-0.0542,-0.0343,11440.73,33.39,0.0374,0.0217,8112.11,9.932,0.0232,0.0140,4734.86,52.82,-0.0403,0.0057,3801.67,127.4,-0.0125,0.0268,7505.53,94.34,0.0620,-0.0126,15297.54,39.66,-0.0396,0.0108,1567.30,135.5,-0.0342,0.0649,5187.72,8.124,0.0156,-0.0153,11526.57,9.286,-0.0154,0.0254,15207.20,56.13,0.0322,0.0155,8138.29,12.73,0.0238,-0.0116,5698.86,93.47,-0.0204,-0.0252,15261.67,23.06,-0.0399,0.0065],
    noise: [[0.0013,0.0029,0.0043,0.005,0.0052,0.0015],[0.0038,0.0088,0.0061,0.0117,0.0043,0.0017],[0.0055,0.0479,0.0342,0.0307,0.0102,0.0097],[0.0399,0.0514,0.0445,0.0152,0.0116,0.0031],[0.0607,0.0599,0.0553,0.0302,0.0169,0.0056],[0.0893,0.0567,0.0435,0.0399,0.0291,0.0066],[0.0919,0.0975,0.0658,0.0542,0.0311,0.0142],[0.0713,0.0893,0.0796,0.0368,0.0256,0.0085],[0.0634,0.0528,0.0509,0.0253,0.0184,0.0054]] },
  // 澄んだベル：録音の分析ではなく、椀形の鈴の振動の並びから組んだ音。1.1 kHz の芯が長く残り、部屋の後ろでも高さが分かる。
  // 近い高さの2本組は、わずかなうなり（響きの揺れ）になる
  clearbell: {
    modes: [1120,2.7,0,0.46,1121.7,2.9,0,0.14, 3040,1.9,0,0.27,3043.1,2.1,0,0.09, 5560,3.1,0,0.62,5565.5,3.6,0,0.2, 8620,7,0,0.26,8631,8.5,0,0.08, 11900,16,0,0.1],
    noise: [[0.002,0.002,0.001,0.0005,0.0002,0],[0.004,0.003,0.002,0.001,0.0004,0],[0.008,0.006,0.003,0.0015,0.0005,0],[0.012,0.009,0.005,0.002,0.0006,0],[0.018,0.012,0.006,0.002,0.0006,0],[0.024,0.015,0.007,0.0025,0.0006,0],[0.024,0.014,0.006,0.002,0.0005,0],[0.016,0.009,0.004,0.001,0.0003,0],[0.008,0.004,0.002,0.0005,0.0001,0]] },
  };
  const BELL_SEC = 3.2;
  function renderBell(data, sr, rate) {
    const n = Math.round(sr * BELL_SEC), out = new Float32Array(n), m = data.modes;
    for (let k = 0; k < m.length; k += 4) {
      const w = 2 * Math.PI * m[k] * rate / sr;
      if (w > Math.PI * 0.92) continue; // 出せない高さ
      const r = Math.exp(-m[k + 1] / sr), c1 = 2 * r * Math.cos(w), c2 = r * r;
      let y0 = m[k + 2], y1 = r * (m[k + 2] * Math.cos(w) + m[k + 3] * Math.sin(w)); // 減衰する正弦波を漸化式で
      const len = Math.min(n, Math.ceil(sr * 9 / m[k + 1]));
      for (let i = 0; i < len; i++) { out[i] += y0; const y2 = c1 * y1 - c2 * y0; y0 = y1; y1 = y2; }
    }
    const nn = Math.round(sr * 0.1);
    data.noise.forEach((env, b) => {
      const lo = NOISE_HZ[b] * rate, hi = NOISE_HZ[b + 1] * rate, f0 = Math.sqrt(lo * hi);
      if (hi > sr * 0.46) return;
      const w = 2 * Math.PI * f0 / sr, al = Math.sin(w) * (hi - lo) / f0 / 2, a0 = 1 + al, a1 = -2 * Math.cos(w) / a0, a2 = (1 - al) / a0, g = al / a0;
      const y = new Float32Array(nn);
      let x1 = 0, x2 = 0, p1 = 0, p2 = 0, sum = 0;
      for (let i = -1000; i < nn; i++) {
        const x = Math.random() * 2 - 1, v = g * (x - x2) - a1 * p1 - a2 * p2;
        x2 = x1; x1 = x; p2 = p1; p1 = v;
        if (i >= 0) { y[i] = v; sum += v * v; }
      }
      const norm = 1 / Math.sqrt(sum / nn || 1);
      for (let i = 0, j = 0; i < nn; i++) {
        const t = i / sr;
        while (j < 4 && t > NOISE_AT[j + 1]) j++;
        const u = Math.max(0, Math.min(1, (t - NOISE_AT[j]) / (NOISE_AT[j + 1] - NOISE_AT[j])));
        out[i] += y[i] * norm * (env[j] * (1 - u) + env[j + 1] * u) * (t > 0.06 ? 1 - (t - 0.06) / 0.04 : 1);
      }
    });
    let peak = 0;
    for (const v of out) peak = Math.max(peak, Math.abs(v));
    const fade = Math.round(sr * 0.5);
    for (let i = 0; i < n; i++) out[i] *= (0.94 / (peak || 1)) * (i > n - fade ? (n - i) / fade : 1);
    return out;
  }
  const rendered = {}; // 音色 → { key, buf }。高さの設定が変わった時だけ作り直す
  const BELL_PITCH_MAX = 1.19; // 主な響きが 8〜11 kHz にあるので、+3 半音より上げると聞こえなくなる
  function bellBuffer(ctx, name) {
    const rate = /^deskbell/.test(name) ? Math.min(pitch, BELL_PITCH_MAX) : pitch, key = ctx.sampleRate + '/' + rate, old = rendered[name];
    if (old && old.key === key) return old.buf;
    const data = renderBell(BELLS[name], ctx.sampleRate, rate), buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
    buf.getChannelData(0).set(data);
    rendered[name] = { key, buf };
    return buf;
  }
  function deskBell(name, step = 0.42, level = 1) { // level：長く響く音は、重なっても割れないように抑える
    const voice = (ctx, out, f, t) => {
      const s = ctx.createBufferSource(), g = ctx.createGain();
      s.buffer = bellBuffer(ctx, name);
      g.gain.setValueAtTime(level * (0.94 + Math.random() * 0.06), t); // 打つ強さの僅かな違い
      s.connect(g).connect(out); s.start(t); s.stop(t + BELL_SEC);
    };
    voice.prepare = (ctx) => bellBuffer(ctx, name); // 計算に少しかかるので、鳴らす時刻を決める前に済ませる
    voice.step = step; voice.tail = BELL_SEC;
    return voice;
  }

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
    deskbell: deskBell('deskbell'), deskbell2: deskBell('deskbell2'), deskbell3: deskBell('deskbell3'), clearbell: deskBell('clearbell', 0.5, 0.8), timer: voiceTimer, alarm: voiceAlarm, school: voiceSchool, doorbell: voiceDoorbell, chime: voiceChime,
    bell: voiceBell, gong: voiceGong, marimba: voiceMarimba, beep: voiceBeep, buzzer: voiceBuzzer,
  };
  const ORDER = ['clearbell', 'deskbell', 'deskbell2', 'deskbell3', 'timer', 'alarm', 'school', 'doorbell', 'chime', 'bell', 'gong', 'marimba', 'beep', 'buzzer'];
  const LABELS = {
    deskbell: { ja: '卓上ベル1', en: 'Desk bell 1' },
    deskbell2: { ja: '卓上ベル2', en: 'Desk bell 2' },
    deskbell3: { ja: '卓上ベル3', en: 'Desk bell 3' },
    clearbell: { ja: '澄んだベル', en: 'Clear bell' },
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
  const DEFAULT = 'clearbell'; // 研究会で最も標準的な合図（呼び鈴）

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
    if (voice.prepare) voice.prepare(c);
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
