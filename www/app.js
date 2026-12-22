(function () {
  'use strict';
  const C = window.ChapterLink;
  const Cap = window.Capacitor;
  const Plugins = (Cap && Cap.Plugins) || {};
  const isNative = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());

  const REPO = 'kivanckilic/mangachecker';
  const STORE_KEY = 'series_v1';
  const UA = 'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
  const STATUSES = [
    { id: 'reading', label: 'Reading' },
    { id: 'onhold', label: 'On hold' },
    { id: 'completed', label: 'Completed' },
    { id: 'dropped', label: 'Dropped' },
    { id: 'disliked', label: 'Disliked' },
  ];
  const statusLabel = (id) => (STATUSES.find((s) => s.id === id) || STATUSES[0]).label;
  const TYPES = [{ id: 'manga', label: 'Manga' }, { id: 'manhwa', label: 'Manhwa' }];
  const typeOf = (s) => s.type || 'manga';
  const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
  const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  const pref = (k, d) => { try { return localStorage.getItem(k) || d; } catch (_) { return d; } };
  const setPref = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };

  let series = [];
  let filter = 'all';
  let typeFilter = pref('type', 'all');
  let query = '';
  let sort = pref('sort', 'updated');
  let view = pref('look', 'panels'); // panels | grid | list
  let dayFilter = null;
  let searching = false;
  let update = null; // { tag, url }
  let appVersion = '';

  // ---------- storage ----------
  const Store = {
    async load() {
      try {
        let raw = null;
        if (isNative && Plugins.Preferences) raw = (await Plugins.Preferences.get({ key: STORE_KEY })).value;
        else raw = localStorage.getItem(STORE_KEY);
        const list = raw ? JSON.parse(raw) : [];
        return Array.isArray(list) ? list : [];
      } catch (e) {
        console.error(e);
        return [];
      }
    },
    async save(list) {
      const raw = JSON.stringify(list);
      if (isNative && Plugins.Preferences) await Plugins.Preferences.set({ key: STORE_KEY, value: raw });
      else localStorage.setItem(STORE_KEY, raw);
    },
  };
  const persist = () => Store.save(series).catch((e) => toast('Couldn’t save: ' + e.message));

  // Posters live as files (not in the list) so saving +1 stays fast.
  const posterSrc = new Map();
  const FS = Plugins.Filesystem;
  const Posters = {
    path: (id) => `posters/${id}.jpg`,
    async src(s) {
      if (!s.poster) return null;
      if (posterSrc.has(s.id)) return posterSrc.get(s.id);
      let src = null;
      try {
        if (isNative && FS) {
          const { uri } = await FS.getUri({ directory: 'DATA', path: Posters.path(s.id) });
          src = Cap.convertFileSrc(uri) + '?v=' + s.poster;
        } else src = localStorage.getItem('poster_' + s.id);
      } catch (e) { console.warn(e); }
      posterSrc.set(s.id, src);
      return src;
    },
    async save(s, dataUrl) {
      if (isNative && FS) {
        await FS.writeFile({ directory: 'DATA', path: Posters.path(s.id), data: dataUrl.split(',')[1], recursive: true });
      } else localStorage.setItem('poster_' + s.id, dataUrl);
      posterSrc.delete(s.id);
      s.poster = Date.now();
      await Posters.src(s);
    },
    async remove(s) {
      try {
        if (isNative && FS) await FS.deleteFile({ directory: 'DATA', path: Posters.path(s.id) });
        else localStorage.removeItem('poster_' + s.id);
      } catch (_) {}
      posterSrc.delete(s.id);
      s.poster = 0;
    },
  };

  // ---------- helpers ----------
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const hash = (name) => [...name].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 9973, 7);
  // Covers without a poster stay inside the app's orange-to-magenta range.
  const hue = (name) => 312 + (hash(name) % 76);
  const initials = (name) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase();

  function chapterUrl(s, ch = s.chapter) {
    if (s.template) return C.buildUrl(s.template, ch);
    return s.url || null;
  }
  const hostOfSeries = (s) => C.hostOf(s.template ? s.template.prefix : s.url);

  // Last time the user opened / advanced this series.
  const readTime = (s) => s.readAt || s.updatedAt || 0;
  const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
  function relTime(ts) {
    if (!ts) return 'never';
    const day = new Date(ts); day.setHours(0, 0, 0, 0);
    const days = Math.round((startOfToday() - day.getTime()) / 864e5);
    if (days <= 0) return 'today';
    if (days === 1) return 'yesterday';
    if (days < 7) return days + ' days ago';
    if (days < 30) { const w = Math.floor(days / 7); return w === 1 ? '1 week ago' : w + ' weeks ago'; }
    if (days < 365) { const m = Math.floor(days / 30); return m === 1 ? '1 month ago' : m + ' months ago'; }
    { const y = Math.floor(days / 365); return y === 1 ? '1 year ago' : y + ' years ago'; }
  }
  const fullDate = (ts) => (ts ? new Date(ts).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
  // Release day is today and the user has not read it yet today -> float to the top.
  function isToday(s) {
    if (s.releaseDay == null || s.hiatus) return false;
    if (s.status !== 'reading' && s.status !== 'onhold') return false;
    if (new Date().getDay() !== s.releaseDay) return false;
    return readTime(s) < startOfToday();
  }
  const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.83 5.74 6.33.92-4.58 4.46 1.08 6.3L12 17.25l-5.66 2.97 1.08-6.3L2.84 9.46l6.33-.92z"/></svg>';
  function starsHtml(r, cls = '') {
    const pct = (Math.max(0, Math.min(5, r || 0)) / 5) * 100;
    return `<span class="stars ${cls}"><span class="s-off">${STAR.repeat(5)}</span><span class="s-on" style="width:${pct}%">${STAR.repeat(5)}</span></span>`;
  }
  const fmtRating = (r) => (r % 1 ? r.toFixed(1) : String(r));

  // ---------- drawn chapter numerals ----------
  // Stroke paths on a 100-unit tall grid: [width, path].
  const GLYPHS = {
    0: [62, 'M22 11H40L51 22V78L40 89H22L11 78V22Z'],
    1: [38, 'M2 29L27 14V100'],
    2: [62, 'M11 37V22L22 11H40L51 22V41L13 76V89H62'],
    3: [60, 'M3 11H38L49 22V39L38 50H18M38 50L49 61V78L38 89H3'],
    4: [64, 'M44 100V8L11 56V70H64'],
    5: [61, 'M57 11H13V44H39L50 55V78L39 89H3'],
    6: [62, 'M53 11H22L11 22V78L22 89H40L51 78V56L40 45H11'],
    7: [57, 'M2 11H45V25L21 100'],
    8: [62, 'M22 11H40L51 22V38L40 49H22L11 38V22ZM22 49L11 60V78L22 89H40L51 78V60L40 49'],
    9: [62, 'M9 89H40L51 78V22L40 11H22L11 22V44L22 55H51'],
    '.': [22, 'M11 100V78'],
  };
  function numHtml(ch, cls = '') {
    const t = String(ch);
    return `<span class="num ${cls}" style="--len:${t.length}" aria-hidden="true">${[...t].map((c) => {
      const g = GLYPHS[c];
      return g ? `<svg viewBox="0 0 ${g[0]} 100"><path d="${g[1]}"/></svg>` : '';
    }).join('')}</span>`;
  }

  // Full-bleed artwork: the poster, or an inked manga texture.
  function artHtml(s) {
    const src = posterSrc.get(s.id);
    return `<span class="art-bg ${src ? '' : 'p' + (hash(s.name) % 3)}" style="--h:${hue(s.name)}">${src ? `<img src="${esc(src)}" alt="">` : ''}</span>`;
  }
  function posterHtml(s) {
    const src = posterSrc.get(s.id);
    return `<div class="poster">${artHtml(s)}${src ? '' : `<span class="ini">${esc(initials(s.name))}</span>`}</div>`;
  }

  async function openUrl(url) {
    if (!url) return toast('No link for this series');
    try {
      if (isNative && Plugins.AppLauncher) return void (await Plugins.AppLauncher.openUrl({ url }));
    } catch (e) { console.warn('AppLauncher failed', e); }
    window.open(url, '_blank', 'noopener');
  }

  // ---------- images ----------
  function loadImage(src) {
    return new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => rej(new Error('Could not open the image'));
      im.src = src;
    });
  }
  async function toPoster(src) {
    const im = await loadImage(src);
    const W = 640, H = 960;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const k = Math.max(W / im.naturalWidth, H / im.naturalHeight);
    const w = im.naturalWidth * k, h = im.naturalHeight * k;
    cv.getContext('2d').drawImage(im, (W - w) / 2, (H - h) / 2, w, h);
    return cv.toDataURL('image/jpeg', 0.85);
  }
  const fileToDataUrl = (file) => new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(new Error('Could not read the file'));
    r.readAsDataURL(file);
  });
  function headerOf(headers, name) {
    if (!headers) return '';
    const k = Object.keys(headers).find((x) => x.toLowerCase() === name);
    return k ? String(headers[k]) : '';
  }
  async function httpGet(url, responseType, referer) {
    if (!(isNative && Plugins.CapacitorHttp)) throw new Error('This works in the phone app');
    const headers = { 'User-Agent': UA };
    if (referer) headers.Referer = referer;
    const r = await Plugins.CapacitorHttp.request({ url, method: 'GET', responseType, headers, connectTimeout: 15000, readTimeout: 20000 });
    if (r.status >= 400) throw new Error('The site returned error ' + r.status);
    return r;
  }
  async function imageFromUrl(url, referer) {
    const r = await httpGet(url, 'blob', referer);
    const ct = headerOf(r.headers, 'content-type').split(';')[0] || 'image/jpeg';
    if (!/^image\//.test(ct)) throw new Error('That link is not an image');
    return toPoster(`data:${ct};base64,${r.data}`);
  }
  // Look for the cover in the page's og:image, trying the chapter page then its parent pages.
  async function findPosterOnSite(s) {
    const start = chapterUrl(s);
    if (!start) throw new Error('No link');
    const tries = [start];
    const u = new URL(start);
    const parts = u.pathname.replace(/\/+$/, '').split('/');
    for (let i = 1; i <= 2 && parts.length - i > 1; i++) tries.push(u.origin + parts.slice(0, parts.length - i).join('/') + '/');
    for (const page of tries) {
      try {
        const r = await httpGet(page, 'text');
        const html = String(r.data || '');
        const m = /<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*content=["']([^"']+)["']/i.exec(html) ||
          /<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image|twitter:image)["']/i.exec(html);
        if (m) return imageFromUrl(new URL(m[1].replace(/&amp;/g, '&'), page).toString(), page);
      } catch (e) { console.warn(page, e); }
    }
    throw new Error('No cover found on the site');
  }

  // ---------- toast ----------
  let toastTimer = null;
  function toast(msg, undo) {
    const el = $('#toast');
    el.classList.add('hidden');
    void el.offsetWidth; // restart the pop-in animation
    el.innerHTML = `<span>${esc(msg)}</span>` + (undo ? '<button type="button">Undo</button>' : '');
    el.classList.remove('hidden');
    if (undo) $('button', el).onclick = () => { hideToast(); undo(); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, undo ? 5000 : 3000);
  }
  function hideToast() { $('#toast').classList.add('hidden'); }

  // ---------- list ----------
  const inType = (s) => typeFilter === 'all' || typeOf(s) === typeFilter;
  function visible() {
    const q = query.trim().toLowerCase();
    const list = series.filter((s) => inType(s) &&
      (filter === 'all' || s.status === filter) &&
      (dayFilter == null || s.releaseDay === dayFilter) &&
      (!q || s.name.toLowerCase().includes(q) || hostOfSeries(s).includes(q)));
    const byName = (a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    const cmp = sort === 'name' ? byName
      : sort === 'rating' ? (a, b) => (b.rating || 0) - (a.rating || 0) || byName(a, b)
      : (a, b) => readTime(b) - readTime(a);
    list.sort((a, b) => (isToday(b) - isToday(a)) || cmp(a, b));
    return list;
  }
  // The series on the splash panel: out today, else the last one read that still has chapters waiting.
  function featured(list) {
    if (sort !== 'updated' || query || searching || dayFilter != null) return null;
    const reading = list.filter((s) => s.status === 'reading');
    return reading.find((s) => isToday(s) || (!s.hiatus && !s.caughtUp)) || reading[0] || null;
  }

  function renderFilters() {
    $('#typeSeg').innerHTML = [{ id: 'all', label: 'All' }, ...TYPES].map((t) => {
      const n = t.id === 'all' ? series.length : series.filter((s) => typeOf(s) === t.id).length;
      return `<button class="${typeFilter === t.id ? 'on' : ''}" data-type="${t.id}" aria-pressed="${typeFilter === t.id}">${t.label}<b>${n}</b></button>`;
    }).join('');
    const pool = series.filter(inType);
    const counts = { all: pool.length };
    STATUSES.forEach((st) => (counts[st.id] = pool.filter((s) => s.status === st.id).length));
    const el = $('#filters');
    const left = el.scrollLeft;
    el.innerHTML = [{ id: 'all', label: 'All' }, ...STATUSES]
      .filter((it) => it.id === 'all' || it.id === filter || counts[it.id])
      .map((it) => `<button class="chip ${filter === it.id ? 'on' : ''}" data-filter="${it.id}" aria-pressed="${filter === it.id}">${it.label}<b>${counts[it.id]}</b></button>`)
      .join('');
    el.scrollLeft = left;
    el.classList.toggle('hidden', series.length === 0);

    // Release week: only once at least one series has a day.
    const timed = pool.filter((s) => s.releaseDay != null && !s.hiatus && (s.status === 'reading' || s.status === 'onhold'));
    const week = $('#week');
    week.classList.toggle('hidden', !!query || searching || (!timed.length && dayFilter == null));
    const now = new Date().getDay();
    week.innerHTML = DAY_ORDER.map((d) => {
      const on = timed.filter((s) => s.releaseDay === d);
      const stack = on.slice(0, 3).map((s, i, a) => [s, a.length - 1 - i]).reverse();
      return `<button data-day="${d}" class="${d === now ? 'now' : ''} ${dayFilter === d ? 'on' : ''}" aria-pressed="${dayFilter === d}" aria-label="${DAY_LONG[d]}, ${on.length} series">
        <span class="stack ${on.length ? '' : 'none'}">${stack.map(([s, n]) => posterHtml(s).replace('class="poster"', `class="poster" style="--n:${n}"`)).join('')}</span>${d === now ? 'Today' : DAY_SHORT[d]}</button>`;
    }).join('');
  }

  const ICON_DOTS = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';

  const ratingHtml = (s) => (s.rating ? `<span class="rating">${starsHtml(s.rating, 'sm')}<span>${fmtRating(s.rating)}</span></span>` : '');
  const tagHtml = (s) => (isToday(s) ? '<span class="tag today">New today</span>' : s.caughtUp ? '<span class="tag caught">Caught up</span>' : '');
  const stampHtml = (s) => (s.hiatus ? '<span class="stamp">HIATUS</span>' : '');
  const hitHtml = (s) => `<button class="hit" data-act="open" aria-label="${esc(s.name)}, open chapter ${esc(s.chapter)}"></button>`;
  const dotsHtml = (s) => `<button class="dots" data-act="edit" aria-label="Edit ${esc(s.name)}">${ICON_DOTS}</button>`;
  const plusHtml = (s) => `<button class="plus" data-act="inc" aria-label="${esc(s.name)}, next chapter">+1</button>`;
  // data-id for clicks, --vt so the item can travel between layouts.
  const attrs = (s, i, animate, style = '', from = 0) =>
    `data-id="${s.id}" data-vt style="--vt:v-${s.id};${style}${animate ? `--i:${Math.min(i, 10)};--from:${from}px` : ''}"`;
  const cls = (s, animate) => (s.hiatus ? ' on-break' : '') + (animate ? ' enter' : '');

  function splashHtml(s) {
    const site = C.siteName(hostOfSeries(s));
    return `<section class="splash${s.hiatus ? ' on-break' : ''}" data-id="${s.id}" data-vt style="--vt:v-${s.id}">
      ${artHtml(s)}<span class="scrim"></span>${hitHtml(s)}
      <div class="body">
        ${tagHtml(s)}
        ${numHtml(s.chapter)}
        <h2>${esc(s.name)}</h2>
        <p class="sub"><span>Last read ${relTime(readTime(s))}</span>${site ? `<span>${esc(site)}</span>` : ''}${ratingHtml(s)}</p>
        <div class="acts">
          <button class="cta" data-act="open">Read chapter ${esc(s.chapter)}</button>
          <button class="cta alt" data-act="inc" aria-label="Next chapter">+1</button>
          <button class="cta more2" data-act="edit" aria-label="Edit">${ICON_DOTS}</button>
        </div>
      </div>
    </section>`;
  }

  // Lays the shelf out like a manga page: rows of one or two panels whose
  // gutters tilt. Neighbouring edges share the same slope so the gap stays even.
  const GAP = 7;
  function panelsHtml(list, animate) {
    const two = [[0.57, 0.46], [0.44, 0.54], [0.45, 0.53], [0.56, 0.47]]; // split at top, bottom
    const tilt = [18, -22, 14, -16];
    const rows = [];
    for (let i = 0, r = 0; i < list.length; r++) {
      const n = r % 3 === 1 || list.length - i === 1 ? 1 : 2;
      rows.push(list.slice(i, i + n));
      i += n;
    }
    let k = 0;
    const at = (d, f) => (d > 0 ? d * f : -d * (1 - f)); // drop of the gutter at x = f
    return rows.map((row, r) => {
      const dt = r === 0 ? -14 : tilt[(r - 1) % 4];
      const db = r === rows.length - 1 ? 0 : tilt[r % 4];
      const top = (f) => at(dt, f);
      const bot = (f) => Math.abs(db) - at(db, f);
      const [st, sb] = two[r % 4];
      const h = row.length === 1 ? 200 : 250;
      const html = row.map((s, i) => {
        const wide = row.length === 1;
        // Box in row fractions, then its slanted left/right edges inside that box.
        const x0 = wide || i === 0 ? 0 : Math.min(st, sb);
        const x1 = wide || i === 1 ? 1 : Math.max(st, sb);
        const w = x1 - x0;
        const [lt, lb] = i === 0 ? [0, 0] : [st, sb];
        const [rt, rb] = wide || i === 1 ? [1, 1] : [st, sb];
        const pc = (f) => (((f - x0) / w) * 100).toFixed(2) + '%';
        const gl = i === 0 ? 0 : GAP / 2, gr = wide || i === 1 ? 0 : GAP / 2;
        const px = (v) => v.toFixed(1) + 'px';
        const poly = [
          `calc(${pc(lt)} + ${gl}px) ${px(top(lt))}`, `calc(${pc(rt)} - ${gr}px) ${px(top(rt))}`,
          `calc(${pc(rb)} - ${gr}px) calc(100% - ${px(bot(rb))})`, `calc(${pc(lb)} + ${gl}px) calc(100% - ${px(bot(lb))})`,
        ].join(',');
        const inv = (f) => ((1 - (f - x0) / w) * 100).toFixed(2) + '%';
        const style = `left:${(x0 * 100).toFixed(2)}%;width:${(w * 100).toFixed(2)}%;clip-path:polygon(${poly});` +
          `--lt:${pc(lt)};--lb:${pc(lb)};--rt:${inv(rt)};--rb:${inv(rb)};` +
          `--it:${px(Math.max(top(lt), top(rt)))};--ib:${px(Math.max(bot(lb), bot(rb)))};`;
        const out = `<article class="panel${wide ? ' wide' : ''}${cls(s, animate)}" ${attrs(s, k, animate, style, wide ? 60 : i ? 60 : -60)}>
          ${artHtml(s)}<span class="scrim"></span>${stampHtml(s)}${hitHtml(s)}
          ${numHtml(s.chapter)}
          <span class="cap">${tagHtml(s)}<span class="title">${esc(s.name)}</span><span class="foot">${ratingHtml(s)}<span class="meta">${relTime(readTime(s))}</span></span></span>
          ${dotsHtml(s)}${plusHtml(s)}
        </article>`;
        k++;
        return out;
      }).join('');
      return `<div class="prow" style="height:${h}px;${r ? `margin-top:${GAP - Math.abs(dt)}px` : ''}">${html}</div>`;
    }).join('');
  }

  const tileHtml = (s, i, animate) => `<article class="tile${cls(s, animate)}" ${attrs(s, i, animate)}>
      <div class="cover">${artHtml(s)}${stampHtml(s)}${tagHtml(s)}${hitHtml(s)}${numHtml(s.chapter)}${dotsHtml(s)}${plusHtml(s)}</div>
      <div class="title">${esc(s.name)}</div>
      <div class="meta">${relTime(readTime(s))}</div>${ratingHtml(s)}
    </article>`;

  function rowHtml(s, i, animate) {
    const meta = [relTime(readTime(s)), C.siteName(hostOfSeries(s)) || 'no link'];
    if (filter === 'all' && s.status !== 'reading') meta.unshift(statusLabel(s.status));
    return `<article class="row${cls(s, animate)}" ${attrs(s, i, animate)}>
      ${hitHtml(s)}${posterHtml(s)}
      <div class="info"><div class="title">${esc(s.name)}</div><div class="meta">${esc(meta.join(', '))}</div>${ratingHtml(s)}
        ${s.hiatus ? '<span class="tag hiatus">HIATUS</span> ' : ''}${tagHtml(s)}</div>
      ${numHtml(s.chapter)}${plusHtml(s)}${dotsHtml(s)}
    </article>`;
  }

  // keep: leave every series where it is (after +1), so a second tap hits the same one.
  let shown = { order: [], top: null };
  function draw({ animate = false, keep = false } = {}) {
    renderFilters();
    const list = visible();
    if (keep) {
      const pos = new Map(shown.order.map((id, i) => [id, i]));
      list.sort((a, b) => (pos.get(a.id) ?? -1) - (pos.get(b.id) ?? -1));
    }
    const top = (keep && list.find((s) => s.id === shown.top)) || (keep && !shown.top ? null : featured(list));
    shown = { order: list.map((s) => s.id), top: top && top.id };
    const rest = top ? list.filter((s) => s !== top) : list;
    $('#splash').innerHTML = top ? splashHtml(top) : '';
    document.body.classList.toggle('has-splash', !!top);
    const shelf = $('#shelf');
    shelf.className = view;
    shelf.innerHTML = view === 'panels' ? panelsHtml(rest, animate)
      : rest.map((s, i) => (view === 'grid' ? tileHtml : rowHtml)(s, i, animate)).join('');

    const empty = $('#empty');
    empty.classList.toggle('hidden', list.length > 0);
    if (series.length === 0) {
      empty.innerHTML = `<div class="frames"><i><span class="art-bg p1" style="--h:372"></span></i><i><span class="art-bg p0" style="--h:340"></span></i><i><span class="art-bg p2" style="--h:385"></span></i></div>
        <b>The first page is blank</b>Tap Add and paste a link to the chapter you’re on. The app works out the rest.`;
    } else if (list.length === 0) {
      empty.innerHTML = query ? `Nothing matches “${esc(query)}”.`
        : dayFilter != null ? `No releases on ${DAY_LONG[dayFilter]} here.` : 'No series here yet.';
    }
  }

  // morph: let items glide to their new spot instead of redrawing (falls back to a plain redraw).
  const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let morphing = 0;
  function render({ animate = false, morph = false, keep = false } = {}) {
    if (!morph || !document.startViewTransition || document.hidden || calm()) return draw({ animate, keep });
    const root = document.documentElement;
    morphing++;
    root.classList.add('morph');
    const t = document.startViewTransition(() => draw());
    t.ready.catch(() => {});
    t.finished.catch(() => {}).then(() => { if (--morphing === 0) root.classList.remove('morph'); });
  }

  function patchSeries(id, patch, { touch = true, keep = false } = {}) {
    const s = series.find((x) => x.id === id);
    if (!s) return;
    Object.assign(s, patch, touch ? { updatedAt: Date.now() } : {});
    persist();
    render({ keep });
  }

  // Short manga-style impact frame with the new chapter number. Never blocks taps.
  function impact(ch) {
    document.querySelectorAll('.impact').forEach((x) => x.remove());
    const el = document.createElement('div');
    el.className = 'impact';
    el.innerHTML = numHtml(ch);
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 850);
  }

  // ---------- coming back from Chrome ----------
  const READING_KEY = 'reading_now';
  function openSeries(s) {
    setPref(READING_KEY, JSON.stringify({ id: s.id, chapter: s.chapter, at: Date.now() }));
    hideAsk();
    patchSeries(s.id, { readAt: Date.now() });
    openUrl(chapterUrl(s));
  }
  const hideAsk = () => $('#ask').classList.add('hidden');
  // Away long enough to have read something, and the chapter was not advanced yet.
  function askFinished() {
    let r = null;
    try { r = JSON.parse(pref(READING_KEY, 'null')); } catch (_) {}
    if (!r) return;
    const away = Date.now() - r.at;
    if (away < 20e3) return;
    setPref(READING_KEY, 'null');
    const s = series.find((x) => x.id === r.id);
    if (!s || s.chapter !== r.chapter || away > 12 * 36e5) return;
    const el = $('#ask');
    el.innerHTML = `<p><small>${esc(s.name)}</small>Finished chapter ${esc(s.chapter)}?</p>
      <div><button class="cta no" type="button">Not yet</button><button class="cta" type="button">Yes, go to ${esc(C.nextChapter(s.chapter))}</button></div>`;
    hideToast();
    el.classList.remove('hidden');
    const [no, yes] = el.querySelectorAll('button');
    no.onclick = hideAsk;
    yes.onclick = () => { hideAsk(); if (s.chapter === r.chapter) increment(s); };
  }

  function increment(s) {
    hideAsk();
    const before = { chapter: s.chapter, updatedAt: s.updatedAt, readAt: s.readAt };
    const next = C.nextChapter(s.chapter);
    impact(next);
    patchSeries(s.id, { chapter: next, readAt: Date.now() }, { keep: true });
    if (navigator.vibrate) navigator.vibrate([10, 40, 22]);
    const note = s.template ? '' : ' · update the link from Edit';
    toast(`${s.name}: chapter ${next}${note}`, () => patchSeries(s.id, before, { touch: false, keep: true }));
  }

  // ---------- sheet ----------
  let closeTimer = null;
  function openSheet(html, onMount, foot) {
    const wrap = $('#sheetWrap');
    clearTimeout(closeTimer);
    hideToast();
    hideAsk();
    wrap.classList.remove('closing');
    $('#sheet').classList.toggle('hero', html.includes('class="s-head"'));
    $('#sheet').innerHTML = '<div class="grab"></div><div class="sheet-body">' + html + '</div>' +
      (foot ? `<div class="sheet-foot">${foot}</div>` : '');
    $('#sheet .sheet-body').scrollTop = 0;
    wrap.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    if (onMount) onMount($('#sheet'));
  }
  function closeSheet() {
    const wrap = $('#sheetWrap');
    if (wrap.classList.contains('hidden')) return;
    wrap.classList.add('closing');
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      wrap.classList.add('hidden');
      wrap.classList.remove('closing');
      $('#sheet').innerHTML = '';
      document.body.style.overflow = '';
    }, 210);
  }
  const sheetOpen = () => !$('#sheetWrap').classList.contains('hidden') && !$('#sheetWrap').classList.contains('closing');

  // Renders the "link detected" box. Returns a getter for the chosen result.
  function wireDetect(root, urlSel, chSel, boxSel) {
    let chosen = 0;
    let result = null;
    const box = $(boxSel, root);
    function run() {
      const url = $(urlSel, root).value.trim();
      const ch = $(chSel, root).value.trim();
      if (!url && !ch) { box.classList.add('hidden'); result = null; return; }
      box.classList.remove('hidden');
      result = C.detect(url, ch);
      box.className = 'detect';
      if (result.status === 'invalid') {
        result = null;
        box.innerHTML = '<div class="t">Enter a link and chapter number</div>The link must start with https:// and the chapter must be a number (e.g. 75 or 75.5).';
        return;
      }
      if (result.status === 'notfound') {
        box.classList.add('warn');
        box.innerHTML = '<div class="t">The chapter number is not in the link</div>Links can’t be built automatically for this site. The series is still added; when the chapter changes, paste the new link from Edit.';
        return;
      }
      if (chosen >= result.candidates.length) chosen = result.candidates.length - 1;
      if (result.status === 'ambiguous') {
        const t = result.candidates[chosen].template;
        box.classList.add('warn');
        box.innerHTML = `<div class="t">The number appears ${result.candidates.length} times in the link — pick the chapter one:</div>
          <div class="cands">${result.candidates.map((c, i) => `
            <button type="button" class="cand ${i === chosen ? 'on' : ''}" data-cand="${i}"><code>${esc(url.slice(0, c.start))}<mark>${esc(url.slice(c.start, c.end))}</mark>${esc(url.slice(c.end))}</code></button>`).join('')}
          </div>
          <div style="margin-top:8px">Next chapter: <code>${esc(C.buildUrl(t, C.nextChapter(ch)))}</code></div>`;
        box.querySelectorAll('[data-cand]').forEach((b) => (b.onclick = () => { chosen = Number(b.dataset.cand); run(); }));
        return;
      }
      box.classList.add('ok');
      box.innerHTML = `<div class="t">✓ Link understood</div>Next chapter: <code>${esc(C.buildUrl(result.template, C.nextChapter(ch)))}</code>`;
    }
    $(urlSel, root).addEventListener('input', run);
    $(chSel, root).addEventListener('input', run);
    run();
    return {
      run,
      get() {
        const url = $(urlSel, root).value.trim();
        const ch = C.normalizeChapter($(chSel, root).value);
        if (!result || !ch) return null;
        if (result.status === 'notfound') return { chapter: ch, template: null, url };
        const t = result.status === 'ambiguous' ? result.candidates[chosen].template : result.template;
        return { chapter: ch, template: t, url: null };
      },
    };
  }

  function pickImage() {
    return new Promise((resolve) => {
      const inp = $('#filePick');
      inp.value = '';
      inp.onchange = async () => {
        const f = inp.files && inp.files[0];
        if (!f) return resolve(null);
        try { resolve(await toPoster(await fileToDataUrl(f))); } catch (e) { toast(e.message); resolve(null); }
      };
      inp.click();
    });
  }

  function addSheet() {
    let pendingPoster = null;
    openSheet(`
      <h2>New series</h2>
      <div class="poster-edit">
        <div id="aPoster"><div class="poster"></div></div>
        <div class="poster-actions">
          <div class="field" style="margin:0"><label for="fName">Series name</label><input id="fName" autocomplete="off" placeholder="e.g. Solo Leveling"></div>
          <button type="button" class="small-btn" id="aPick">Add a poster (optional)</button>
        </div>
      </div>
      <div class="field"><label>Type</label>
        <div class="seg two" id="aType">${TYPES.map((t, i) => `<button type="button" data-t="${t.id}" class="${(typeFilter === 'all' ? i === 0 : typeFilter === t.id) ? 'on' : ''}">${t.label}</button>`).join('')}</div>
      </div>
      <div class="field"><label for="fUrl">Link to any chapter</label><input id="fUrl" type="url" inputmode="url" autocomplete="off" placeholder="https://…/chapter-74"></div>
      <div class="field"><label for="fCh">Chapter number in that link</label><input id="fCh" inputmode="decimal" autocomplete="off" placeholder="74"></div>
      <div class="detect hidden" id="fDetect"></div>
      <button class="btn primary" id="fSave">Add to shelf</button>
      <button class="btn ghost" data-close>Cancel</button>`, (root) => {
      const d = wireDetect(root, '#fUrl', '#fCh', '#fDetect');
      const urlInput = $('#fUrl', root);
      const nameInput = $('#fName', root);
      const drawPoster = () => {
        const name = nameInput.value.trim();
        $('#aPoster', root).innerHTML = `<div class="poster"><span class="art-bg p${hash(name) % 3}" style="--h:${hue(name)}">${pendingPoster ? `<img src="${pendingPoster}" alt="">` : ''}</span>${pendingPoster ? '' : `<span class="ini">${esc(initials(name))}</span>`}</div>`;
      };
      drawPoster();
      nameInput.addEventListener('input', drawPoster);
      let type = typeFilter === 'all' ? 'manga' : typeFilter;
      root.querySelectorAll('#aType [data-t]').forEach((b) => (b.onclick = () => {
        type = b.dataset.t;
        root.querySelectorAll('#aType [data-t]').forEach((x) => x.classList.toggle('on', x === b));
      }));
      $('#aPick', root).onclick = async () => { const p = await pickImage(); if (p) { pendingPoster = p; drawPoster(); } };
      // Pasting a link fills the chapter number when it is obvious.
      urlInput.addEventListener('input', () => {
        const chEl = $('#fCh', root);
        if (chEl.value) return;
        const m = /(?:chapter|chap|ch|bolum|bölüm|episode|ep)[-_/. ]*(\d+(?:[.-]\d{1,2})?)(?=$|[/?#])/i.exec(urlInput.value);
        if (m) { chEl.value = m[1].replace('-', '.'); d.run(); }
      });
      $('#fSave', root).onclick = async () => {
        const name = nameInput.value.trim();
        const r = d.get();
        if (!name) return toast('Enter the series name');
        if (!r) return toast('A link and chapter number are required');
        const now = Date.now();
        const s = { id: uid(), name, chapter: r.chapter, template: r.template, url: r.url, status: 'reading', type, poster: 0, createdAt: now, updatedAt: now, readAt: now };
        if (pendingPoster) { try { await Posters.save(s, pendingPoster); } catch (e) { toast('Couldn’t save the poster'); } }
        series.push(s);
        persist();
        dayFilter = null;
        closeSearch();
        if (filter !== 'all' && filter !== 'reading') filter = 'all';
        if (typeFilter !== 'all' && typeFilter !== type) typeFilter = 'all';
        closeSheet();
        render({ animate: true });
        toast(`${name} added to your shelf`);
      };
      setTimeout(() => nameInput.focus(), 350);
    });
  }

  function editSheet(id) {
    const s = series.find((x) => x.id === id);
    if (!s) return;
    const manual = !s.template;
    const st = {
      status: s.status,
      type: typeOf(s),
      rating: s.rating || 0,
      hiatus: !!s.hiatus,
      caughtUp: !!s.caughtUp,
      releaseDay: s.releaseDay == null ? null : s.releaseDay,
    };
    openSheet(`
      <div class="s-head">
        ${artHtml(s)}
        <button type="button" class="cover-btn" id="eCover" aria-label="Change poster"><span id="ePosterBox">${posterHtml(s)}</span><span class="change">${s.poster ? 'Change' : 'Add poster'}</span></button>
        <div><h2>${esc(s.name)}</h2><p>Last read ${relTime(readTime(s))}<br>${esc(fullDate(readTime(s)))}</p></div>
      </div>

      <h3>Chapter</h3>
      <div class="stepper big"><button type="button" id="eMinus" aria-label="Decrease">−</button><input id="eCh" aria-label="Current chapter" inputmode="decimal" value="${esc(s.chapter)}"><button type="button" id="ePlus" aria-label="Increase">+</button></div>
      ${manual ? `<div class="field"><label for="eManual">Link to this chapter (can’t be built automatically for this site)</label><input id="eManual" type="url" inputmode="url" value="${esc(s.url || '')}" autocomplete="off"></div>` : ''}
      <div class="detect" id="ePreview"></div>

      <h3>My rating</h3>
      <div class="rate">
        <div class="rate-stars" id="rStars" role="slider" aria-label="Rating" aria-valuemin="0" aria-valuemax="5">${starsHtml(st.rating, 'lg')}</div>
        <span class="rate-val" id="rVal"></span>
        <button type="button" class="small-btn" id="rClear">Clear</button>
      </div>

      <h3>Status</h3>
      <div class="seg five" id="eStatus">${STATUSES.map((x) => `<button type="button" data-v="${x.id}" class="${st.status === x.id ? 'on' : ''}">${x.label}</button>`).join('')}</div>
      <div class="toggles">
        <button type="button" class="toggle ${st.caughtUp ? 'on' : ''}" id="tCaught"><span class="tg-ic">✓</span><span><b>Caught up</b><small>I’m on the latest released chapter</small></span><i class="sw"></i></button>
        <button type="button" class="toggle ${st.hiatus ? 'on' : ''}" id="tHiatus"><span class="tg-ic">II</span><span><b>Hiatus</b><small>Stamps the cover: the series is on a break</small></span><i class="sw"></i></button>
      </div>

      <h3>New chapter day</h3>
      <div class="days" id="eDays">
        ${DAY_ORDER.map((d) => `<button type="button" data-d="${d}" class="${st.releaseDay === d ? 'on' : ''}">${DAY_SHORT[d]}</button>`).join('')}
        <button type="button" data-d="" class="${st.releaseDay == null ? 'on' : ''}">None</button>
      </div>
      <p class="hint">On this day the series moves to the top until you read it.</p>

      <details class="fold" id="foldPoster"><summary>Poster</summary><div class="fold-in">
        <button type="button" class="small-btn" id="pGallery">Pick from gallery</button>
        <button type="button" class="small-btn" id="pSite">Find it on the site</button>
        <button type="button" class="small-btn" id="pLinkToggle">Use an image link</button>
        <div class="poster-url hidden" id="pLinkRow"><input id="pLink" type="url" inputmode="url" placeholder="https://…/cover.jpg"><button type="button" class="small-btn" id="pLinkGo">Add</button></div>
        ${s.poster ? '<button type="button" class="small-btn danger" id="pRemove">Remove poster</button>' : ''}
      </div></details>

      <details class="fold"><summary>Name and type</summary><div class="fold-in">
        <div class="field"><input id="eName" aria-label="Series name" value="${esc(s.name)}" autocomplete="off"></div>
        <div class="seg two" id="eType">${TYPES.map((t) => `<button type="button" data-v="${t.id}" class="${st.type === t.id ? 'on' : ''}">${t.label}</button>`).join('')}</div>
      </div></details>

      <details class="fold"><summary>Change the link</summary><div class="fold-in">
        <p class="hint">If the site moved, or you read this somewhere else now: paste any chapter link from the new site and enter its number.</p>
        <div class="field"><input id="nUrl" aria-label="New link" type="url" inputmode="url" placeholder="https://new-site…/chapter-80" autocomplete="off"></div>
        <div class="field"><input id="nCh" aria-label="Chapter number in the new link" inputmode="decimal" placeholder="Chapter number in that link" autocomplete="off"></div>
        <div class="detect hidden" id="nDetect"></div>
        <button class="btn ghost" id="nSave">Save new link</button>
      </div></details>

      <button class="btn danger" id="eDelete" style="margin-top:20px">Delete series</button>`, (root) => {
      // --- poster ---
      $('#eCover', root).onclick = () => {
        const f = $('#foldPoster', root);
        f.open = true;
        f.scrollIntoView({ block: 'center', behavior: calm() ? 'auto' : 'smooth' });
      };
      const refreshPoster = () => { $('#ePosterBox', root).innerHTML = posterHtml(s); render(); };
      const withBusy = async (btn, fn) => {
        const old = btn.innerHTML;
        btn.disabled = true;
        btn.innerHTML = '<span class="spin"></span> Loading…';
        try { await fn(); } catch (e) { toast(e.message || 'That didn’t work'); } finally { btn.disabled = false; btn.innerHTML = old; }
      };
      const savePoster = async (dataUrl) => { await Posters.save(s, dataUrl); persist(); refreshPoster(); toast('Poster added'); };
      $('#pGallery', root).onclick = async () => { const p = await pickImage(); if (p) await savePoster(p); };
      $('#pSite', root).onclick = (e) => withBusy(e.currentTarget, async () => savePoster(await findPosterOnSite(s)));
      $('#pLinkToggle', root).onclick = () => { $('#pLinkRow', root).classList.toggle('hidden'); $('#pLink', root).focus(); };
      $('#pLinkGo', root).onclick = (e) => withBusy(e.currentTarget, async () => {
        const url = $('#pLink', root).value.trim();
        if (!/^https?:\/\//i.test(url)) throw new Error('Paste a valid image link');
        await savePoster(await imageFromUrl(url, chapterUrl(s)));
      });
      const rm = $('#pRemove', root);
      if (rm) rm.onclick = async () => { await Posters.remove(s); persist(); refreshPoster(); rm.remove(); toast('Poster removed'); };

      // --- chapter ---
      const chEl = $('#eCh', root);
      const preview = () => {
        const ch = C.normalizeChapter(chEl.value);
        const box = $('#ePreview', root);
        if (!ch) { box.className = 'detect warn'; box.innerHTML = 'Enter a valid chapter number (e.g. 75 or 75.5).'; return; }
        const url = manual ? $('#eManual', root).value.trim() : C.buildUrl(s.template, ch);
        box.className = 'detect';
        box.innerHTML = url ? `Opens: <code>${esc(url)}</code>` : 'No link';
      };
      chEl.addEventListener('input', preview);
      if (manual) $('#eManual', root).addEventListener('input', preview);
      $('#eMinus', root).onclick = () => { chEl.value = C.prevChapter(chEl.value) ?? chEl.value; preview(); };
      $('#ePlus', root).onclick = () => { chEl.value = C.nextChapter(chEl.value) ?? chEl.value; preview(); };
      preview();

      // --- single-choice groups ---
      const group = (sel, attr, key, parse = (v) => v) => {
        root.querySelectorAll(`${sel} [${attr}]`).forEach((b) => (b.onclick = () => {
          st[key] = parse(b.getAttribute(attr));
          root.querySelectorAll(`${sel} [${attr}]`).forEach((x) => x.classList.toggle('on', x === b));
        }));
      };
      group('#eStatus', 'data-v', 'status');
      group('#eType', 'data-v', 'type');
      group('#eDays', 'data-d', 'releaseDay', (v) => (v === '' ? null : Number(v)));

      // --- toggles ---
      const toggle = (sel, key) => {
        const b = $(sel, root);
        b.onclick = () => { st[key] = !st[key]; b.classList.toggle('on', st[key]); };
      };
      toggle('#tHiatus', 'hiatus');
      toggle('#tCaught', 'caughtUp');

      // --- stars: tap or drag, half steps ---
      const starsEl = $('#rStars', root);
      const drawRating = () => {
        $('.s-on', starsEl).style.width = (st.rating / 5) * 100 + '%';
        $('#rVal', root).textContent = st.rating ? fmtRating(st.rating) + ' / 5' : 'Not rated';
        starsEl.setAttribute('aria-valuenow', st.rating);
        $('#rClear', root).classList.toggle('hidden', !st.rating);
      };
      const rateAt = (clientX) => {
        const r = starsEl.getBoundingClientRect();
        const v = Math.ceil(((clientX - r.left) / r.width) * 10) / 2;
        st.rating = Math.max(0.5, Math.min(5, v));
        drawRating();
      };
      let dragging = false;
      starsEl.addEventListener('pointerdown', (e) => { dragging = true; starsEl.setPointerCapture(e.pointerId); rateAt(e.clientX); });
      starsEl.addEventListener('pointermove', (e) => { if (dragging) rateAt(e.clientX); });
      starsEl.addEventListener('pointerup', () => { dragging = false; if (navigator.vibrate) navigator.vibrate(8); });
      starsEl.addEventListener('pointercancel', () => { dragging = false; });
      $('#rClear', root).onclick = () => { st.rating = 0; drawRating(); };
      drawRating();

      // --- save / open ---
      const collect = () => {
        const ch = C.normalizeChapter(chEl.value);
        const name = $('#eName', root).value.trim();
        if (!ch) { toast('Enter a valid chapter number'); return null; }
        if (!name) { toast('Series name can’t be empty'); return null; }
        const patch = { name, chapter: ch, ...st };
        if (ch !== s.chapter) patch.readAt = Date.now();
        if (manual) patch.url = $('#eManual', root).value.trim();
        return patch;
      };
      $('#eSave', root).onclick = () => {
        const patch = collect();
        if (!patch) return;
        patchSeries(s.id, patch);
        closeSheet();
      };
      $('#eOpen', root).onclick = () => {
        const patch = collect();
        if (!patch) return;
        patchSeries(s.id, patch);
        closeSheet();
        openSeries(s);
      };

      const d = wireDetect(root, '#nUrl', '#nCh', '#nDetect');
      $('#nSave', root).onclick = () => {
        const r = d.get();
        if (!r) return toast('A new link and chapter number are required');
        patchSeries(s.id, { template: r.template, url: r.url, chapter: r.chapter });
        closeSheet();
        toast(r.template ? 'Link updated' : 'Link saved (can’t be built automatically for this site)');
      };

      $('#eDelete', root).onclick = () => {
        const idx = series.findIndex((x) => x.id === id);
        if (idx < 0) return;
        const [removed] = series.splice(idx, 1);
        persist();
        closeSheet();
        render();
        // Poster file is kept until the undo window passes.
        const t = setTimeout(() => { if (!series.includes(removed) && removed.poster) Posters.remove(removed); }, 6000);
        toast(`${removed.name} deleted`, () => { clearTimeout(t); series.splice(idx, 0, removed); persist(); render(); });
      };
    }, '<button class="btn ghost" id="eOpen">Open chapter</button><button class="btn primary" id="eSave">Save</button>');
  }

  function sitesSheet() {
    const groups = new Map();
    for (const s of series) {
      const host = hostOfSeries(s);
      if (!host) continue;
      if (!groups.has(host)) groups.set(host, []);
      groups.get(host).push(s);
    }
    const hosts = [...groups.keys()].sort((a, b) => C.siteName(a).localeCompare(C.siteName(b)) || a.localeCompare(b));
    openSheet(`
      <h2>Sites</h2>
      <p class="hint">When a site changes its address (e.g. <code>w56.</code> → <code>w58.</code> or <code>.com</code> → <code>.org</code>), move all its series here in one go. The rest of each link stays the same.</p>
      ${hosts.length === 0 ? '<p class="hint">No sites yet.</p>' : hosts.map((h, i) => `
        <div class="site" data-host="${esc(h)}">
          <div class="site-head">
            <div><div class="name">${esc(C.siteName(h))}</div>${C.siteName(h) !== h ? `<div class="host">${esc(h)}</div>` : ''}</div>
            <span class="count">${groups.get(h).length} series</span>
            <button class="small-btn" data-toggle="${i}">Change address</button>
          </div>
          <div class="change hidden" id="chg${i}">
            <div class="field"><input inputmode="url" placeholder="New address or any link from the site" autocomplete="off" data-input="${i}"></div>
            <div class="detect hidden" data-prev="${i}"></div>
            <button class="btn primary" data-apply="${i}">Move</button>
          </div>
        </div>`).join('')}
      <button class="btn ghost" data-close>Close</button>`, (root) => {
      root.querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = () => {
        const box = $('#chg' + b.dataset.toggle, root);
        box.classList.toggle('hidden');
        if (!box.classList.contains('hidden')) $('input', box).focus();
      }));
      root.querySelectorAll('[data-input]').forEach((inp) => inp.addEventListener('input', () => {
        const i = inp.dataset.input;
        const sample = groups.get(hosts[Number(i)])[0];
        const origin = C.toOrigin(inp.value);
        const prev = $(`[data-prev="${i}"]`, root);
        prev.className = 'detect' + (origin ? ' ok' : ' warn');
        prev.innerHTML = origin
          ? `Example: <code>${esc(C.replaceOrigin(chapterUrl(sample) || '', origin))}</code>`
          : 'Couldn’t read that address. Example: <code>w58.blue-lock-manga.com</code>';
      }));
      root.querySelectorAll('[data-apply]').forEach((b) => (b.onclick = () => {
        const i = Number(b.dataset.apply);
        const origin = C.toOrigin($(`[data-input="${i}"]`, root).value);
        if (!origin) return toast('Enter the new address');
        const list = groups.get(hosts[i]);
        for (const s of list) {
          if (s.template) s.template = { ...s.template, prefix: C.replaceOrigin(s.template.prefix, origin) };
          else if (s.url) s.url = C.replaceOrigin(s.url, origin);
        }
        persist();
        closeSheet();
        render();
        toast(`Moved ${list.length} series to ${origin.replace(/^https?:\/\//, '')}`);
      }));
    });
  }

  const LOOKS = [
    { id: 'panels', label: 'Panels', art: 'M0 0h52l-8 34H0zM56 0h44v30l-52 4zM0 38l100-4v34H0z' },
    { id: 'grid', label: 'Grid', art: 'M0 0h30v32H0zM35 0h30v32H35zM70 0h30v32H70zM0 37h30v32H0zM35 37h30v32H35zM70 37h30v32H70z' },
    { id: 'list', label: 'List', art: 'M0 0h14v19H0zM20 3h52v5H20zM20 12h32v4H20zM84 5h16v9H84zM0 25h14v19H0zM20 28h44v5H20zM20 37h36v4H20zM84 30h16v9H84zM0 50h14v19H0zM20 53h56v5H20zM20 62h28v4H20zM84 55h16v9H84z' },
  ];
  const SORTS = [{ id: 'updated', label: 'Last read' }, { id: 'name', label: 'Name' }, { id: 'rating', label: 'Rating' }];
  function lookSheet() {
    openSheet(`
      <h2>Layout</h2>
      <div class="looks">${LOOKS.map((l) => `<button data-look="${l.id}" class="${view === l.id ? 'on' : ''}"><svg viewBox="0 0 100 69" preserveAspectRatio="none" aria-hidden="true"><path d="${l.art}"/></svg>${l.label}</button>`).join('')}</div>
      <h3>Sort by</h3>
      <div class="seg three">${SORTS.map((o) => `<button data-sort="${o.id}" class="${sort === o.id ? 'on' : ''}">${o.label}</button>`).join('')}</div>`, (root) => {
      const pick = (attr, set) => root.querySelectorAll(`[${attr}]`).forEach((b) => (b.onclick = () => {
        set(b.getAttribute(attr));
        root.querySelectorAll(`[${attr}]`).forEach((x) => x.classList.toggle('on', x === b));
        closeSheet();
        setTimeout(() => render({ morph: true }), 230);
      }));
      pick('data-look', (v) => { view = v; setPref('look', v); });
      pick('data-sort', (v) => { sort = v; setPref('sort', v); });
    });
  }

  function menuSheet() {
    openSheet(`
      <h2>Menu</h2>
      <button class="menu-item" id="mSites"><span class="ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="8.500"/><path d="M3.500 12h17M12 3.500c5 5 5 12 0 17c-5-5-5-12 0-17"/></svg></span><span><b>Sites</b><small>Move all series when a site changes address</small></span></button>
      <button class="menu-item" id="mUpdate"><span class="ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${update ? 'M12 4v11m-5-5 5 5 5-5M5 20h14' : 'M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5'}"/></svg></span><span><b>${update ? `New version: ${esc(update.tag)}` : 'Check for updates'}</b><small>${update ? 'Tap to download and install' : 'See if a new version is out'}</small></span></button>
      <div class="ver">MangaTracker ${esc(appVersion || 'web')}</div>`, (root) => {
      $('#mSites', root).onclick = () => { closeSheet(); setTimeout(sitesSheet, 230); };
      $('#mUpdate', root).onclick = () => {
        closeSheet();
        if (update) installUpdate();
        else checkUpdate(true);
      };
    });
  }

  // ---------- updates ----------
  // Only runs when the user taps the update button; never on its own.
  let checking = false;
  async function checkUpdate(manual) {
    if (!(isNative && Plugins.App)) { if (manual) toast('Updates work in the phone app'); return; }
    if (checking) return;
    checking = true;
    $('#updBtn').classList.add('busy');
    try {
      const info = await Plugins.App.getInfo();
      appVersion = 'v' + info.version;
      const current = Number(info.build) || 0;
      const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
      if (!r.ok) throw new Error('GitHub ' + r.status);
      const rel = await r.json();
      const latest = Number(((rel.tag_name || '').match(/(\d+)$/) || [])[1]) || 0;
      const apk = (rel.assets || []).find((a) => /\.apk$/i.test(a.name));
      if (latest > current && apk) {
        update = { tag: rel.tag_name, url: apk.browser_download_url };
        showUpdateBar();
      } else {
        update = null;
        showUpdateBar();
        if (manual) toast(`You’re up to date (${appVersion})`);
      }
    } catch (e) {
      if (manual) toast('Couldn’t check for updates: ' + e.message);
    } finally {
      checking = false;
      $('#updBtn').classList.remove('busy');
    }
  }

  function showUpdateBar(progress) {
    const bar = $('#updateBar');
    $('#menuDot').classList.toggle('hidden', !update);
    if (!update) return bar.classList.add('hidden');
    bar.classList.remove('hidden');
    if (progress == null) {
      bar.innerHTML = `<div class="txt"><b>New version ready</b>${esc(update.tag)} · your list is kept</div><button type="button" id="upGo">Update</button>`;
      $('#upGo').onclick = installUpdate;
    } else {
      bar.innerHTML = `<div class="txt"><b>Downloading… ${progress}%</b><div class="bar"><i style="width:${progress}%"></i></div></div>`;
    }
  }

  let installing = false;
  async function installUpdate() {
    if (!update || installing) return;
    if (!Plugins.ApkUpdater) return openUrl(update.url);
    installing = true;
    let listener = null;
    try {
      showUpdateBar(0);
      listener = await Plugins.ApkUpdater.addListener('progress', (p) => showUpdateBar(p.percent));
      const r = await Plugins.ApkUpdater.install({ url: update.url });
      if (r.status === 'permission') toast('Allow MangaTracker to install apps, then tap Update again');
      showUpdateBar();
    } catch (e) {
      toast(e.message || 'Couldn’t download the update');
      showUpdateBar();
    } finally {
      installing = false;
      if (listener) listener.remove();
    }
  }

  // ---------- events ----------
  const itemOf = (el) => { const b = el.closest('[data-id]'); return b && series.find((x) => x.id === b.dataset.id); };
  $('#home').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    const s = btn && itemOf(btn);
    if (!s) return;
    if (btn.dataset.act === 'open') openSeries(s);
    else if (btn.dataset.act === 'inc') increment(s);
    else if (btn.dataset.act === 'edit') editSheet(s.id);
  });
  // Long press anywhere on a series opens its settings.
  $('#home').addEventListener('contextmenu', (e) => {
    const s = itemOf(e.target);
    if (!s) return;
    e.preventDefault();
    if (!sheetOpen()) editSheet(s.id);
  });
  $('#filters').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (!b || b.dataset.filter === filter) return;
    filter = b.dataset.filter;
    render({ morph: true });
  });
  $('#week').addEventListener('click', (e) => {
    const b = e.target.closest('[data-day]');
    if (!b) return;
    const d = Number(b.dataset.day);
    dayFilter = dayFilter === d ? null : d;
    render({ morph: true });
  });
  $('#typeSeg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-type]');
    if (!b || b.dataset.type === typeFilter) return;
    typeFilter = b.dataset.type;
    setPref('type', typeFilter);
    window.scrollTo(0, 0);
    render({ morph: true });
  });

  function openSearch() {
    searching = true;
    document.body.classList.add('searching');
    window.scrollTo(0, 0);
    draw();
    $('#search').focus();
  }
  function closeSearch() {
    searching = false;
    query = '';
    $('#search').value = '';
    document.body.classList.remove('searching');
  }
  $('#searchBtn').onclick = openSearch;
  $('#searchClose').onclick = () => { closeSearch(); render({ morph: true }); };
  $('#search').addEventListener('input', (e) => { query = e.target.value; draw(); });
  window.addEventListener('scroll', () => $('#top').classList.toggle('solid', window.scrollY > 60), { passive: true });

  $('#addBtn').onclick = addSheet;
  $('#lookBtn').onclick = lookSheet;
  $('#menuBtn').onclick = menuSheet;
  $('#updBtn').onclick = () => (update ? installUpdate() : checkUpdate(true));
  $('#sheetWrap').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeSheet(); });

  if (isNative && Plugins.App) {
    Plugins.App.addListener('backButton', () => {
      if (sheetOpen()) closeSheet();
      else if (!$('#ask').classList.contains('hidden')) hideAsk();
      else if (searching) { closeSearch(); render({ morph: true }); }
      else if (dayFilter != null) { dayFilter = null; render({ morph: true }); }
      else Plugins.App.exitApp();
    });
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden || !series.length || sheetOpen()) return; render(); askFinished(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheetOpen()) closeSheet(); });

  // ---------- start: intro animation + data load ----------
  function playIntro() {
    const intro = $('#intro');
    document.body.classList.add('intro-on');
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        intro.classList.add('out');
        document.body.classList.remove('intro-on');
        resolve();
        setTimeout(() => intro.remove(), 600);
      };
      intro.addEventListener('click', finish);
      setTimeout(finish, calm() ? 200 : 1750);
    });
  }

  const loaded = Store.load().then(async (list) => {
    series = list;
    await Promise.all(series.map((s) => Posters.src(s)));
  });
  Promise.all([loaded, playIntro()]).then(() => {
    render({ animate: true });
    askFinished();
    if (isNative && Plugins.App) Plugins.App.getInfo().then((i) => { appVersion = 'v' + i.version; }).catch(() => {});
  });
})();
