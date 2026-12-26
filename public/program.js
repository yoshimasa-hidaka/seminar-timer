// プログラム（講演者と時間の一覧）の読み取り。貼り付けた表・CSV・「10:00-10:40 山田太郎」のような文を行の配列にする。
// 画面にも保存にも触れない純粋な処理だけ。推測した所・読めなかった所は notes に残し、黙って捨てない。
//   行 = { use, kind: 'talk'|'break', start: 0時からの分|null, name, title, talk, qa, w1, w2（分）, notes: [], raw }
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Program = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAX_ROWS = 200, MAX_MIN = 600;
  const BREAK = /^(休憩|昼休み|昼食|ランチ|コーヒー|ティー|お茶|受付|開場|写真撮影|集合写真|懇親会|(coffee|tea|lunch|short)?\s*break\b|lunch\b|coffee\b|registration\b|group photo|photo\b|banquet\b)/i;
  // 休憩の語と、そのつなぎの語だけでできていれば確かに休憩。ほかの語が続く（"Lunch seminar by ..."）なら確認を促す
  const BREAK_WORDS = /休憩|昼休み|昼食|ランチ|コーヒー|ティー|お茶|受付|開場|写真撮影|集合写真|懇親会|ブレイク|ブレーク|タイム|時間|開始|\b(?:coffee|tea|lunch|short|break|registration|group|photo|banquet|time|and|with)\b|\([^)]*\)|[\d\s・/&+,、と:-]/gi;
  const norm = (s) => String(s == null ? '' : s).normalize('NFKC').replace(/\s+/g, ' ').trim();
  const DASH = '[-‐‑–—−~〜→]';
  const CLOCK = '(?:(?:午前|午後|am|pm)\\s*)?\\d{1,2}(?::\\d{2}(?::00)?|時(?:\\d{1,2}分|半)?)(?:\\s*(?:am|pm|a\\.m\\.|p\\.m\\.))?';
  const RE_CLOCK = new RegExp(`^${CLOCK}$`, 'i');
  const RE_RANGE = new RegExp(`^(${CLOCK})\\s*${DASH}\\s*(${CLOCK})?$`, 'i');
  const RE_LEAD = new RegExp(`^(${CLOCK})(?:\\s*${DASH}\\s*(${CLOCK}))?(?=[\\s:、,|]|$)`, 'i');

  const RE_NO = new RegExp(`^\\d{1,3}[.)]?\\s+(?=(?:(?:午前|午後|am|pm)\\s*)?\\d{1,2}(?::\\d{2}|時))`, 'i');

  function clock(text) { // '10:30' → 630。時刻でなければ null
    const s = norm(text);
    if (!RE_CLOCK.test(s)) return null;
    const m = s.match(/(\d{1,2})(?::(\d{2})|時(?:(\d{1,2})分|(半))?)/);
    let h = Number(m[1]);
    const min = Number(m[2] || m[3] || (m[4] ? 30 : 0));
    if (/午後|p\.?m/i.test(s) && h < 12) h += 12;
    if (/午前|a\.?m/i.test(s) && h === 12) h = 0;
    return h > 24 || min > 59 ? null : h * 60 + min;
  }
  function range(text) { // '10:00-10:40' / '10:00' → [開始, 終了|null]
    const s = norm(text), one = clock(s);
    if (one !== null) return [one, null];
    const m = s.match(RE_RANGE);
    if (!m) return null;
    const a = clock(m[1]), b = m[2] ? clock(m[2]) : null;
    return a === null || (m[2] && b === null) ? null : b === null ? [a, null] : span(a, b, m[1], m[2]);
  }
  // 開始と終了の片方にしか午前・午後がない（"1:00-1:40 PM"）、または正午をまたぐ（"11:30-1:00"）時に、もう片方を補う
  function span(a, b, ta, tb) {
    const mark = (s) => /午前|午後|[ap]\.?m/i.test(norm(s));
    if (b <= a && (a < 780 || mark(ta)) && !mark(tb) && b + 720 > a && b + 720 - a <= 360) return [a, b + 720];
    if (b >= 720 && mark(tb) && !mark(ta) && a + 720 < b) return [a + 720, b];
    return [a, b];
  }
  function minutes(text) { // '30' '30分' '5分前' → 30 / 5
    const m = norm(text).match(/^(\d+(?:\.\d+)?)\s*(?:分間|分|minutes?|mins?|m|')?\.?\s*(?:前|before)?$/i);
    return m && Number(m[1]) <= MAX_MIN ? Number(m[1]) : null;
  }
  function pair(text) { // '30+10' → [30, 10]
    const m = norm(text).match(/^(\d+(?:\.\d+)?)\s*分?\s*\+\s*(\d+(?:\.\d+)?)\s*分?$/);
    return m && Number(m[1]) <= MAX_MIN && Number(m[2]) <= MAX_MIN ? [Number(m[1]), Number(m[2])] : null;
  }

  // 区切り付きの表を読む（"..." の中の区切りと改行にも対応）
  function cells(text, sep, plain) {
    const rows = [[]];
    let cur = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') quoted = false; else cur += c;
      } else if (c === '"' && cur === '' && !plain) quoted = true;
      else if (c === sep) { rows[rows.length - 1].push(cur); cur = ''; }
      else if (c === '\n') { rows[rows.length - 1].push(cur); cur = ''; rows.push([]); }
      else cur += c;
    }
    if (quoted && !plain) return cells(text, sep, true); // 閉じていない引用符：続きの行をのみ込まないよう、ただの文字とみなす
    rows[rows.length - 1].push(cur);
    return rows.map((r) => r.map(norm));
  }
  // 時刻の後に文が続く1つのセル（"10:00-10:40 Doe"）か
  const timed = (c) => { const m = norm(c).match(RE_LEAD); return !!m && /[:時]/.test(m[0]) && m[0].length < norm(c).length; };
  const RE_AFTER = new RegExp(`^(.*?\\S)\\s+(${CLOCK}(?:\\s*${DASH}\\s*${CLOCK})?)$`, 'i'); // "Jane 10:00-10:40"
  // 空白区切りの1行を、先頭の時刻・名前・末尾の数字の並びに分ける（"John Smith" を割らない）
  function loose(line) {
    let s = norm(line).replace(RE_NO, ''); // 時刻の前の通し番号
    let lead = s.match(RE_LEAD);
    if (lead) s = s.slice(lead[0].length).trim();
    const tail = [];
    for (let m; (m = s.match(/^(.*?)(?:^|\s)(\d+(?:\.\d+)?\s*分?\s*\+\s*\d+(?:\.\d+)?\s*分?|\d+(?:\.\d+)?\s*(?:分間|分前|分|min)?)$/i));) { tail.unshift(m[2]); s = m[1].trim(); }
    const after = !lead && s.match(RE_AFTER);
    if (after && /[:時]/.test(after[2])) { lead = [after[2]]; s = after[1]; }
    const no = tail.length && s.match(/^\d+[.)]?\s+(.*)$/); // 先頭の通し番号
    if (no) s = no[1];
    return { lead: lead ? lead[0] : '', name: s.replace(/^[:|・、,]\s*/, ''), tail };
  }
  // 時間として釣り合う値か（枠が 40 分なのに 1 分や 101 分なら、番号や部屋の名前とみる）
  const fits = (min, slot) => slot === null || (min <= slot && min * 3 >= slot);
  // "10:00-10:40 Session 1" の 1 のように、末尾の数字が枠と釣り合わなければ名前に戻す
  function tidy(l, slot, sure) {
    const ok = (x) => x === undefined || !/^\d+(\.\d+)?$/.test(x) || fits(Number(x), slot) || (!sure && Number(x) >= 5);
    let k = 0;
    while (!ok(l.tail[k])) k++;
    return { cells: [l.lead, [l.name, ...l.tail.slice(0, k)].join(' ').trim(), ...l.tail.slice(k)], moved: k > 0 };
  }

  const HEAD = [
    ['kind', /^(種別|区分|種類|type|kind)$/],
    ['start', /^(開始|開始時刻|開始時間|時刻|start|starttime|from|begin)$/],
    ['end', /^(終了|終了時刻|終了時間|end|endtime|to|until)$/],
    ['time', /^(時間|日時|time|schedule)$/],
    ['name', /^(講演者|講演者名|発表者|発表者名|登壇者|氏名|名前|お名前|speaker|speakers|name|presenter)$/],
    ['title', /^(題目|講演題目|タイトル|講演タイトル|演題|内容|title|talktitle)$/],
    ['talk', /^(講演|発表|講演時間|発表時間|持ち時間|所要時間|分|talk|talktime|duration|minutes|min|length)$/],
    ['qa', /^(質疑|質疑応答|質疑時間|質問|討論|q&a|qa|questions|discussion)$/],
    ['w1', /^(予鈴|予鈴1|ベル|warn|warn1|warning|warning1)$/],
    ['w2', /^(予鈴2|warn2|warning2)$/],
    ['b1', /^(第?1鈴|第?一鈴|1stbell|bell1)$/], // 1〜3鈴は「開始から何分」。2鈴＝講演終了、3鈴＝質疑終了
    ['b2', /^(第?2鈴|第?二鈴|2ndbell|bell2)$/],
    ['b3', /^(第?3鈴|第?三鈴|3rdbell|bell3)$/],
  ];
  function header(row, strict) { // strict：1行を空白で割ったもの。文の中の from・to などを見出しと間違えないよう、全部が見出しの語の時だけ
    const map = {};
    if (!strict && row.some((c) => range(c) || minutes(c) !== null)) return null; // 時刻や数字がある行は見出しではない
    let other = 0;
    row.forEach((c, i) => {
      const k = c.toLowerCase().replace(/[(\[][^)\]]*[)\]]/g, '').replace(/[\s_.:]/g, '');
      const hit = HEAD.find(([, re]) => re.test(k));
      if (hit && map[hit[0]] === undefined) map[hit[0]] = i;
      if (!hit && k) other++;
    });
    return Object.keys(map).length >= 2 && !(strict && other) ? map : null;
  }

  function byHeader(row, map) {
    const it = { nums: {}, notes: [] };
    const get = (k) => (map[k] === undefined ? '' : row[map[k]] || '');
    const bad = () => { if (!it.notes.includes('cell')) it.notes.push('cell'); };
    it.name = get('name'); it.title = get('title');
    const kind = get('kind');
    if (BREAK.test(kind) && !kind.replace(BREAK_WORDS, '')) it.kind = 'break';
    else if (BREAK.test(kind)) { it.kind = 'talk'; it.notes.push('kind'); } // ランチョンセミナーなど
    else if (/講演|発表|招待|一般|talk|contribution|oral/i.test(kind)) it.kind = 'talk';
    for (const k of ['time', 'start']) {
      const v = get(k), r = v && range(v);
      if (r) { it.start = r[0]; if (r[1] !== null) it.end = r[1]; }
      else if (k === 'time' && minutes(v) !== null) it.nums.talk = minutes(v);
      else if (v) bad();
    }
    if (get('end')) { const e = clock(get('end')); if (e === null) bad(); else if (it.start === undefined) it.end = e; else [it.start, it.end] = span(it.start, e, get('start') || get('time'), get('end')); }
    for (const k of ['talk', 'qa', 'w1', 'w2', 'b1', 'b2', 'b3']) {
      const v = get(k);
      if (!v || /^[-–—ー]$/.test(v)) continue;
      const p = k === 'talk' && pair(v), two = k === 'w1' && v.split(/[,、\/・]/).map(minutes);
      if (p) { it.nums.talk = p[0]; it.nums.qa = p[1]; }
      else if (two && two.length === 2 && !two.includes(null)) { it.nums.w1 = two[0]; it.nums.w2 = two[1]; }
      else if (minutes(v) !== null) it.nums[k] = minutes(v);
      else bad();
    }
    fromBells(it.nums, bad);
    return it;
  }
  // 「開始から何分」の 1〜3 鈴を、持ち時間と予鈴に直す
  function fromBells(n, bad) {
    if (n.b2 !== undefined && n.talk === undefined) n.talk = n.b2;
    if (n.b2 !== undefined && n.b2 !== n.talk) bad();
    if (n.b3 !== undefined && n.talk !== undefined) { const qa = n.b3 - n.talk; if (qa < 0 || (n.qa !== undefined && n.qa !== qa)) bad(); else n.qa = qa; }
    if (n.b1 !== undefined && n.w1 === undefined) { if (n.talk === undefined) return; if (n.b1 <= n.talk) n.w1 = n.talk - n.b1; else bad(); } // 講演時間が枠から決まる時は後で
  }
  function byGuess(row, order) { // order：空白でそろえた表の、見出しから分かる数字の順番
    const it = { nums: {}, notes: [], name: '', title: '' };
    const list = row.filter(Boolean);
    const texts = [];
    const warns = [];
    let nums = [], pre = 0; // pre：名前より前にある数字の個数
    list.forEach((c, i) => {
      const r = range(c), p = pair(c), m = minutes(c);
      if (r && it.start === undefined) { it.start = r[0]; if (r[1] !== null) it.end = r[1]; }
      else if (r && r[1] === null && it.end === undefined) it.end = r[0];
      else if (p) nums.push(...p);
      else if (m !== null && /(前|before)$/i.test(c)) warns.push(m); // 「5分前」は予鈴
      else if (m !== null) {
        const serial = !texts.length && i === 0 && Number.isInteger(m) && list.slice(1).some((x) => minutes(x) === null && !range(x) && !pair(x));
        if (!serial) nums.push(m);
      } else { if (!texts.length) pre = nums.length; texts.push(c); }
    });
    if (pre === 1 && texts.length) { if (nums.length > 1) nums = nums.slice(1); else it.pre = nums[0]; } // 名前の後にも数字があれば、前の数字は通し番号
    it.name = texts[0] || ''; it.title = texts.slice(1).join(' ');
    if (order && order.length && nums.length <= order.length) { order.forEach((k, i) => { if (nums[i] !== undefined) it.nums[k] = nums[i]; }); fromBells(it.nums, () => it.notes.push('cell')); }
    else ['talk', 'qa', 'w1', 'w2'].forEach((k, i) => { if (nums[i] !== undefined) it.nums[k] = nums[i]; });
    warns.forEach((m) => { const k = it.nums.w1 === undefined ? 'w1' : 'w2'; if (it.nums[k] === undefined) it.nums[k] = m; else nums.length = 5; });
    if (nums.length > 4 && !(order && nums.length <= order.length)) it.notes.push('cell');
    return it;
  }

  // common = { qa, w1, w2 }：書かれていない時に使う値（分）
  function parse(text, common) {
    const src = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const lines = src.split('\n').filter((l) => l.trim());
    const most = (sep) => lines.filter((l) => l.includes(sep)).length * 2 > lines.length;
    const comma = most(',') && lines.filter((l) => timed(l.split(',')[0])).length * 2 <= lines.length; // "10:00-10:40 Doe, Jane" は CSV ではない
    const one = (r) => (r && r.filter(Boolean).length === 1 && timed(r.find(Boolean)) ? r.find(Boolean) : null); // 表の中の、区切りのない1行
    const rows = (src.includes('\t') ? cells(src, '\t') : comma ? cells(src, ',') : lines.map((l) => null))
      .map((r, i) => (one(r) ? { loose: loose(one(r)), words: one(r).split(' '), raw: one(r) } : r === null ? { loose: loose(lines[i]), words: norm(lines[i]).split(' '), raw: norm(lines[i]) } : { cells: r, words: r, raw: r.filter(Boolean).join(' | ') }))
      .filter((r) => r.raw);
    const plain = !src.includes('\t') && !comma;
    let map = null, order = null;
    const found = [];
    const startOf = (r) => { const l = r && r.loose && range(r.loose.lead); return l || null; };
    const named = plain && rows.some((r) => header(r.words, true)); // 見出しがあれば、並んだ数字の意味は決まっている
    rows.forEach((r, i) => {
      if (!r.loose) return;
      const a = startOf(r), b = startOf(rows[i + 1]), sure = !!a && a[1] !== null;
      let slot = !a ? null : sure ? a[1] - a[0] : b ? b[0] - a[0] : null;
      if (slot !== null && (slot <= 0 || slot > MAX_MIN)) slot = null;
      const x = named && r.loose.tail.length > 1 ? { cells: [r.loose.lead, r.loose.name, ...r.loose.tail], moved: false } : tidy(r.loose, slot, sure);
      r.cells = x.cells; r.moved = x.moved;
    });
    for (const r of rows) {
      const h = header(r.words, !!r.loose);
      if (h) {
        map = plain ? null : h;
        if (plain) order = Object.keys(h).filter((k) => /^(talk|qa|w\d|b\d)$/.test(k)).sort((x, y) => h[x] - h[y]);
        continue;
      }
      const it = map && !r.loose ? byHeader(r.cells, map) : byGuess(r.cells, order);
      if (r.moved) it.notes.push('num');
      found.push({ r, it });
    }
    // 時刻の後・名前の前の数字が 1, 2, 3… と並ぶなら通し番号
    const pre = found.filter(({ it }) => it.pre !== undefined).map(({ it }) => it);
    const serial = pre.length > 1 && pre.every((it, i) => i === 0 || it.pre === pre[i - 1].pre + 1);
    // 午前・午後の印がない "1:20" は、前の行より戻るなら午後とみなす（朝の時刻なら次の日）
    let last = null;
    for (const { it } of found) {
      if (it.start === undefined) continue;
      if (last !== null && it.start < 480 && it.start < last && it.start + 720 >= last) { it.start += 720; if (it.end !== undefined && it.end < it.start) it.end += 720; }
      last = it.start;
    }
    const items = found.slice(0, MAX_ROWS).map(({ r, it }, i) => {
      const n = it.nums, notes = it.notes;
      const label = it.name || it.title;
      let kind = it.kind || 'talk';
      if (!it.kind && BREAK.test(label)) {
        const more = label.replace(BREAK_WORDS, '') !== '';
        if (!more || /休憩|昼休み|\bbreak\b/i.test(label)) kind = 'break';
        if (more) notes.push('kind');
      }
      const start = it.start === undefined ? null : it.start;
      const next = found[i + 1] && found[i + 1].it.start;
      let slot = null, guessed = false; // その枠の長さ：終了時刻、なければ次の行の開始時刻から
      if (start !== null && it.end !== undefined) slot = it.end - start;
      else if (start !== null && next !== undefined) { slot = next - start; guessed = true; }
      if (slot !== null && (slot <= 0 || slot > MAX_MIN)) slot = null;
      if (it.pre !== undefined && (serial || !fits(it.pre, slot))) delete n.talk;
      else if (it.pre !== undefined) notes.push('pre');
      const out = { use: true, kind, start, name: it.name, title: it.title, talk: null, qa: 0, w1: 0, w2: 0, notes, raw: r.raw };
      if (kind === 'break') {
        if (!out.name) { out.name = out.title; out.title = ''; }
        out.talk = n.talk !== undefined ? n.talk + (n.qa || 0) : slot;
      } else {
        out.qa = n.qa !== undefined ? n.qa : common.qa;
        if (n.talk !== undefined) {
          out.talk = n.talk;
          if (n.qa === undefined && slot !== null) out.qa = Math.max(0, Math.min(out.qa, slot - n.talk)); // 一律の質疑は、枠に入る分だけ
        }
        else if (slot !== null) {
          if (n.qa === undefined && slot <= out.qa) out.qa = 0;
          out.talk = slot > out.qa ? slot - out.qa : null;
        }
        if (n.talk === undefined && (n.b1 !== undefined || n.b3 !== undefined)) { // 枠から決めた時間に、1鈴・3鈴を当てはめる
          if (n.b1 !== undefined && n.w1 === undefined && out.talk !== null && n.b1 <= out.talk) n.w1 = out.talk - n.b1;
          else if (n.b1 !== undefined && n.w1 === undefined) notes.push('cell');
          if (n.b3 !== undefined && n.b3 !== out.talk + out.qa && !notes.includes('cell')) notes.push('cell');
        }
        // 一律の予鈴は、講演がそれより長い時だけ
        const usual = (w) => (out.talk !== null && w >= out.talk ? 0 : w);
        out.w1 = n.w1 !== undefined ? n.w1 : usual(common.w1);
        out.w2 = n.w2 !== undefined ? n.w2 : usual(common.w2);
        if ((n.w1 !== undefined && out.talk && n.w1 >= out.talk) || (n.w2 !== undefined && out.talk && n.w2 >= out.talk)) notes.push('warn');
      }
      if (out.talk !== null && !(out.talk > 0)) out.talk = null;
      if (out.talk === null) { out.use = false; notes.push('noTime'); }
      else if (n.talk === undefined && guessed) notes.push('guess');
      const total = out.talk + out.qa;
      if (out.use && start !== null && ((slot !== null && total > slot) || (next !== undefined && next >= start && start + total > next))) notes.push('over');
      else if (out.use && it.end !== undefined && slot !== null && total < slot * 0.75) notes.push('under');
      if (out.use && kind === 'talk' && out.talk < 3) notes.push('short');
      if (out.use && !label && kind === 'talk') notes.push('noName');
      return out;
    });
    return { items, dropped: Math.max(0, found.length - MAX_ROWS) };
  }

  // ---- Indico（https://getindico.io）の予定表 ----
  // イベントの URL → { id, json, jsonp, page }。Indico のイベントの URL でなければ null
  function indicoUrl(text) {
    const m = String(text || '').trim().match(/^https:\/\/([a-z0-9.-]+(?::\d+)?)((?:\/[\w.~-]+)*?)\/(?:event|export\/timetable)\/(\d+)(?:[\/?#.].*)?$/i);
    if (!m) return null;
    const base = `https://${m[1]}${m[2]}`;
    return { id: m[3], json: `${base}/export/timetable/${m[3]}.json`, jsonp: `${base}/export/timetable/${m[3]}.jsonp`, page: `${base}/event/${m[3]}/` };
  }
  // 書き出された予定表（JSON か JSONP の文字列）→ [{ date, rows, rooms }]。Indico のものでなければ null
  function indico(text) {
    const m = String(text || '').match(/^\s*(?:\/\/[^\n]*\n\s*)?(?:read\()?(\{[\s\S]*\})\s*\)?;?\s*$/);
    let data = null;
    try { data = JSON.parse(m[1]); } catch (_) { return null; }
    if (!data || typeof data.results !== 'object' || !data.results) return null;
    const event = Object.values(data.results)[0], days = [];
    if (!event || typeof event !== 'object') return [];
    const list = (o) => (o && typeof o === 'object' ? Object.values(o).filter((e) => e && typeof e === 'object') : []);
    const at = (d) => { const t = d && String(d.time).match(/^(\d{1,2}):(\d{2})/); return t ? t[1].padStart(2, '0') + ':' + t[2] : ''; };
    for (const day of Object.keys(event).filter((k) => /^\d{8}$/.test(k)).sort()) {
      const rows = [];
      const add = (e, session) => rows.push({
        kind: e.entryType === 'Break' ? 'break' : e.entryType === 'Session' ? 'session' : 'talk', start: at(e.startDate), end: at(e.endDate), title: norm(e.title),
        name: list(e.presenters).map((p) => norm(p.name || [p.firstName, p.familyName].filter(Boolean).join(' '))).filter(Boolean).join(', '),
        room: norm(e.room) || norm(session && session.room), session: norm(session && (session.slotTitle || session.title)), inner: !!session });
      for (const e of list(event[day])) {
        let inner = e.entryType === 'Session' ? list(e.entries) : [];
        if (e.isPoster || (inner.length > 1 && inner.every((x) => at(x.startDate) === at(inner[0].startDate)))) inner = []; // 同時に並ぶポスター
        if (inner.length) inner.forEach((x) => add(x, e)); else add(e, null); // 中身のないセッション（ポスターなど）はそれ自体を1件に
      }
      const when = (r) => r.start || '99'; // 開始が読めないものは最後に残す（一覧で印が付く）
      const ok = rows.sort((a, b) => (when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : 0));
      if (ok.length) days.push({ date: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`, rows: ok, rooms: parallel(ok) });
    }
    return days;
  }
  const clash = (a, b) => a.start && b.start && a.kind !== 'break' && b.kind !== 'break' && a.start < b.end && b.start < a.end;
  // 同じ時間に別の講演がある日だけ、選ぶための会場（会場名が同じか空ならセッション名）を、講演の多い順に返す
  function parallel(rows) {
    const pairs = [];
    rows.forEach((a, i) => rows.slice(i + 1).forEach((b) => { if (clash(a, b)) pairs.push([a, b]); }));
    if (!pairs.length) return [];
    const byRoom = pairs.every(([a, b]) => a.room && b.room && a.room !== b.room);
    const name = (r) => r.session || r.title;
    const split = new Set(pairs.flat().map(name)); // 会場で分けられない時は、重なるセッションだけを選ばせ、ほかは常に残す
    const count = new Map();
    for (const r of rows) { r.track = r.kind === 'break' && !r.inner ? '' : byRoom ? r.room : split.has(name(r)) ? name(r) : ''; if (r.kind !== 'break' && r.track) count.set(r.track, (count.get(r.track) || 0) + 1); }
    return [...count.keys()].sort((a, b) => count.get(b) - count.get(a));
  }
  // 1日分を、貼り付け欄に入れる表にする。room を選べば、その会場の講演と休憩だけ
  function indicoTable(day, room, en) {
    const q = (s) => (/["\t\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
    const rows = day.rows.filter((r) => !room || !r.track || r.track === room);
    return [en ? ['Type', 'Start', 'End', 'Speaker', 'Title', 'Q&A'] : ['種別', '開始', '終了', '講演者', '題目', '質疑']]
      .concat(rows.map((r) => [r.kind === 'break' ? (en ? 'Break' : '休憩') : en ? 'Talk' : '講演', r.start, r.end, q(r.name), q(r.title), r.kind === 'session' ? '0' : '']))
      .map((r) => r.join('\t')).join('\n');
  }

  // 保存・編集された行を、使える値だけにそろえる
  function clean(list) {
    if (!Array.isArray(list)) return [];
    const num = (v, lo) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(MAX_MIN, v)) : 0);
    const str = (v) => (typeof v === 'string' ? Array.from(v.trim()).slice(0, 120).join('') : '');
    return list.filter((x) => x && typeof x === 'object' && num(x.talk, 0) > 0).slice(0, MAX_ROWS).map((x) => {
      const rest = x.kind === 'break';
      return { kind: rest ? 'break' : 'talk', start: Number.isInteger(x.start) && x.start >= 0 && x.start <= 1500 ? x.start : null,
        name: str(x.name), title: str(x.title), talk: num(x.talk, 0), qa: rest ? 0 : num(x.qa, 0), w1: rest ? 0 : num(x.w1, 0), w2: rest ? 0 : num(x.w2, 0) };
    });
  }
  // 直した一覧 rows の中で、前の一覧 old の at 番目にあたる位置。別のプログラムなら null。
  // その行が消えていたら、待機中（idle）は次に来る行、進行中はその1つ前＝「次へ」で次に来る行へ進む
  const key = (x) => x.kind + '|' + (x.name || x.title);
  function locate(old, at, rows, idle) {
    const a = old.map(key), b = rows.map(key), talks = (l) => l.filter((x) => /^talk\|./.test(x));
    const known = new Set(a), same = talks(b).filter((x) => known.has(x)).length;
    if (!same || same * 2 < Math.min(talks(a).length, talks(b).length)) return null;
    if (at < 0) return -1;
    // 終わった後：後ろに足しただけなら続きから、そうでなければ新しいプログラムとして最初から
    if (at >= old.length) return b.length > a.length && a.every((x, i) => x === b[i]) ? a.length : 0;
    // 2つの一覧をいちばん長く対応づける（同じ人が2回話す日も、順番で見分ける）
    const n = a.length, m = b.length, L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let prev = -1, next = m;
    for (let i = 0, j = 0; i < n && j < m;) {
      if (a[i] === b[j]) { if (i === at) return j; if (i < at) prev = j; else { next = j; break; } i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
    }
    if (b.filter((x) => x === a[at]).length === 1) return b.indexOf(a[at]); // 順番が入れ替わった
    return next - prev > 1 && !known.has(b[next - 1]) ? next - 1 : idle ? next : next - 1; // 名前を直した行か、消えた行
  }
  // 今の行が終わる見込みは、予定より何分遅いか（早ければ負）。left＝今の行の残り（分）、now＝今の時刻（分）
  // 予定が書かれていない時と、離れすぎている時（別の日の一覧・練習）は null
  function late(rows, at, left, now) {
    const it = rows[at], next = rows[at + 1];
    if (!it) return null;
    const end = it.start !== null ? it.start + it.talk + it.qa : next && next.start !== null ? next.start : null;
    if (end === null) return null;
    const d = ((((now + Math.max(0, left) - end + 720) % 1440) + 1440) % 1440) - 720; // 日付をまたいでも近い方
    return Math.abs(d) <= 180 ? d : null;
  }
  const hm = (min) => (min === null || min === undefined ? '' : `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`);

  // CSV ファイルの文字コード：UTF-8、だめなら Windows の Excel が出す Shift_JIS。xlsx なら null
  function decode(bytes) {
    if (bytes[0] === 0x50 && bytes[1] === 0x4B && bytes[2] < 9 && bytes[3] < 9) return null;
    if (bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder('utf-16le').decode(bytes);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (_) { return new TextDecoder('shift_jis').decode(bytes); }
  }

  return { parse, clean, late, locate, key, indicoUrl, indico, indicoTable, clock, hm, decode, MAX_ROWS };
});
