// Service Worker — iPad 単体モードを「ホーム画面に追加」後に完全オフラインで動かすためのキャッシュ。
// 方針：アプリ殻（solo＋共有JS＋アイコン）を install 時にプリキャッシュし、fetch は cache-first。
// → HTTPS 配信（GitHub Pages 等）で 1 回 Safari で開いて追加すれば、以降は機内/会場でもネット不要で起動できる。
// ※ Service Worker は HTTPS（または localhost）でのみ動く。平文 HTTP の LAN IP（Mac サーバ）では登録されない。
// パスは相対（先頭スラッシュなし）＝サブパス配信（/<repo>/）でも root 配信でも sw.js 基準で正しく解決する。
const CACHE = 'seminar-timer-v45'; // 中身が変わると build-solo.js が上げる（上げないと端末に古い版が残る）
const CONTENT = '5062f32e0eaec0a5'; // 配るファイルの指紋（build-solo.js が書く。手で直さない）
const ASSETS = [
  'index.html', 'solo.html', 'display.html',
  'timer-core.js', 'view.js', 'bell.js', 'qr.js', 'link.js', 'program.js', 'practice.js',
  'manifest.webmanifest',
  'icon-192.png', 'icon-512.png', 'apple-touch-icon.png',
];

// ブラウザの一時保存（GitHub Pages は10分）を通さずに取る＝新しい版の名前で古いファイルを抱え込まない
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then(async (keys) => {
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
      // 2台接続を知らない古い版（v2）が QR のページを開いてしまっていたら、新しい版で開き直す
      // 時間設定のリンク（#talk=）を知らない版（v18 まで）が開いてしまった時も同じ（# だけの違いでは開き直されないので ?v を付ける）
      const old = Math.min(...keys.map((k) => Number((k.match(/^seminar-timer-v(\d+)$/) || [])[1]) || Infinity));
      for (const c of await self.clients.matchAll({ type: 'window' })) {
        const u = new URL(c.url);
        if (old === 2 && /\/display\.html\?r/.test(c.url)) c.navigate(c.url).catch(() => {});
        else if (old <= 18 && /[#&]talk=/.test(u.hash) && !/\/display/.test(u.pathname)) { u.search = '?v'; c.navigate(u.href).catch(() => {}); }
      }
    })
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  // PC サーバ（①）の画面と通信には関わらない＝localhost で /solo を開いた後も、操作画面が古い版に固定されない
  // その画面が読み込む JS も同じ（新しい画面に古い JS を混ぜない）
  const server = (u) => !!u && /\/(control(\.html)?|display|solo|events)$/.test(new URL(u).pathname);
  if (server(req.url) || (req.mode !== 'navigate' && server(req.referrer))) return;
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      // 未キャッシュは取得を試み、成功すれば同一オリジン GET をキャッシュに追加。失敗時は殻にフォールバック。
      return fetch(req).then((res) => {
        if (res && res.ok && new URL(req.url).origin === self.location.origin) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(() => caches.match('solo.html')); // オフラインのナビゲーションはアプリ殻へ
    })
  );
});
