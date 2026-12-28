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
    { id: 'planned', label: 'To read', hint: 'Not started yet' },
    { id: 'reading', label: 'Reading', hint: 'I’m following this one' },
    { id: 'onhold', label: 'Paused', hint: 'Taking a break, I’ll be back' },
    { id: 'completed', label: 'Finished', hint: 'I read the last chapter' },
    { id: 'dropped', label: 'Dropped', hint: 'I quit, not going back' },
    { id: 'disliked', label: 'Didn’t like', hint: 'Tried it, not for me' },
  ];
  const statusLabel = (id) => (STATUSES.find((s) => s.id === id) || STATUSES[1]).label;
  const isPlanned = (s) => s.status === 'planned';
  const TYPES = [{ id: 'manga', label: 'Manga' }, { id: 'manhwa', label: 'Manhwa' }];
  const typeOf = (s) => s.type || 'manga';
  const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
  const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  const pref = (k, d) => { try { return localStorage.getItem(k) || d; } catch (_) { return d; } };
  const setPref = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };

  let series = [];
  let filter = 'reading'; // the shelf shows what is being read; the rest has its own tabs
  let typeFilter = pref('type', 'all');
  let query = '';
  let sort = pref('sort', 'updated');
  let view = pref('look', 'gallery'); // gallery | grid | list
  if (!['gallery', 'grid', 'list'].includes(view)) view = 'gallery';
  let fx = pref('fx', 'on') === 'on';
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

  function chapterUrl(s, ch = s.chapter) {
    if (s.template) return C.buildUrl(s.template, ch);
    return s.url || null;
  }
  // Sites with their own page numbers: look the chapter up in the site's list. The part of
  // the list around the current chapter is remembered, so most opens need no request.
  async function siteLink(s, ch) {
    const t = s.template, ix = s.index || {};
    const full = (path) => new URL(path, t.prefix).href;
    const known = ix.links && ix.links[ch];
    if (known && Date.now() - ix.at < 7 * 864e5) return full(known);
    let all, list = ix.list;
    try {
      if (!list) list = C.listPath(String((await httpGet(C.buildUrl(t, ch), 'text')).data));
      if (list) all = C.parseIndex(String((await httpGet(full(list), 'text')).data));
      if (!all || !Object.keys(all).length) throw new Error('No chapter list');
    } catch (e) {
      console.warn(e);
      if (known) return full(known);
      const err = new Error('Couldn’t look up the chapter, opening the site instead');
      err.page = list ? full(list) : C.buildUrl(t, ch);
      throw err;
    }
    if (s.template === t) {
      const near = Object.entries(all).filter(([n]) => n >= Number(ch) - 3 && n <= Number(ch) + 60);
      s.index = { list, at: Date.now(), links: Object.fromEntries(near) };
      persist();
    }
    if (all[ch]) return full(all[ch]);
    const newest = Math.max(...Object.keys(all).map(Number));
    throw new Error(Number(ch) > newest ? `Chapter ${ch} isn’t out yet, the newest is ${newest}` : `Chapter ${ch} isn’t on this site`);
  }
  const hostOfSeries = (s) => C.hostOf(s.template ? s.template.prefix : s.url);

  // Last time the user opened / advanced this series.
  const readTime = (s) => (isPlanned(s) ? s.createdAt : s.readAt || s.updatedAt) || 0;
  const whenText = (s) => (isPlanned(s) ? 'added ' : '') + relTime(readTime(s));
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
    if (s.status !== 'reading') return false;
    if (new Date().getDay() !== s.releaseDay) return false;
    return readTime(s) < startOfToday();
  }
  const STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.83 5.74 6.33.92-4.58 4.46 1.08 6.3L12 17.25l-5.66 2.97 1.08-6.3L2.84 9.46l6.33-.92z"/></svg>';
  function starsHtml(r, cls = '') {
    const pct = (Math.max(0, Math.min(5, r || 0)) / 5) * 100;
    return `<span class="stars ${cls}"><span class="s-off">${STAR.repeat(5)}</span><span class="s-on" style="width:${pct}%">${STAR.repeat(5)}</span></span>`;
  }
  const fmtRating = (r) => (r % 1 ? r.toFixed(1) : String(r));

  // ---------- chapter number ----------
  const chHtml = (s) =>
    `<span class="chn" style="--len:${String(s.chapter).length}"><small>Last read</small><i>Ch.</i><b>${esc(s.chapter)}</b></span>`;

  // ---------- covers for series without a poster: 13 rendered scenes ----------
  const COVERS = { manga: [0, 9, 11, 2, 1, 12, 10, 4], manhwa: [6, 5, 3, 8, 4, 7, 2, 1] };
  const sceneOrder = (name, type) => {
    const h = [...name].reduce((a, ch) => Math.imul(a ^ ch.charCodeAt(0), 16777619) >>> 0, 2166136261);
    const set = COVERS[type] || COVERS.manga;
    return set.map((_, i) => set[((h >>> 9) + i) % set.length]);
  };
  const sceneSrc = (name, type) => `art/c${sceneOrder(name, type)[0]}.webp`;
  // Series share a cover only once all of them are taken; the ones added first choose first.
  function shareScenes() {
    const used = Array(13).fill(0), out = new Map();
    const bare = series.filter((x) => !posterSrc.get(x.id)).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || (a.id < b.id ? -1 : 1));
    for (const x of bare) {
      const wish = sceneOrder(x.name, typeOf(x)), low = Math.min(...wish.map((i) => used[i]));
      const pick = wish.find((i) => used[i] === low);
      used[pick]++;
      out.set(x.id, `art/c${pick}.webp`);
    }
    return out;
  }
  let shared = null; // worked out again on every draw
  function coverSrc(s) {
    if (posterSrc.get(s.id)) return posterSrc.get(s.id);
    shared = shared || shareScenes();
    return shared.get(s.id) || sceneSrc(s.name, typeOf(s));
  }
  const artHtml = (s) => `<span class="art"><img src="${esc(coverSrc(s))}" alt="" decoding="async"></span>`;
  const posterHtml = (s) => `<div class="poster">${artHtml(s)}</div>`;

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
    if (C.isIndexed(s.template)) {
      await siteLink(s, s.chapter).catch(() => {});
      if (!s.index) throw new Error('Couldn’t reach the site');
      const page = new URL(s.index.list, start).href;
      const html = String((await httpGet(page, 'text')).data);
      const pic = [...html.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)].map((m) => m[1]).find((x) => !/logo/i.test(x));
      if (!pic) throw new Error('No cover found on the site');
      return imageFromUrl(new URL(pic.replace(/&amp;/g, '&'), page).href, page);
    }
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
    const el = $('#toast'); // already up: only the text changes, it does not pop in again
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
      (filter === 'planned' ? isPlanned(s) : q || (filter === 'all' ? !isPlanned(s) : s.status === filter)) && // search finds everything
      (dayFilter == null || s.releaseDay === dayFilter) &&
      (!q || s.name.toLowerCase().includes(q) || hostOfSeries(s).includes(q)));
    const byName = (a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
    const cmp = sort === 'name' ? byName
      : sort === 'rating' ? (a, b) => (b.rating || 0) - (a.rating || 0) || byName(a, b)
      : (a, b) => readTime(b) - readTime(a);
    list.sort((a, b) => (isToday(b) - isToday(a)) || cmp(a, b));
    return list;
  }
  // What the 3D showcase holds: out today first, then the ones with chapters waiting.
  function showcase(list) {
    if (filter === 'planned' || sort !== 'updated' || query || searching || dayFilter != null) return [];
    const reading = list.filter((s) => s.status === 'reading');
    const ready = reading.filter((s) => isToday(s) || (!s.hiatus && !s.caughtUp));
    return (ready.length ? ready : reading).slice(0, 8);
  }

  function renderFilters() {
    const planning = filter === 'planned', shelf = series.filter((s) => !isPlanned(s)), here = filter === 'all' ? shelf : series.filter((s) => s.status === filter), waiting = series.filter(isPlanned).length;
    $('#planBtn').classList.toggle('on', planning);
    $('#planBtn').setAttribute('aria-pressed', planning);
    $('#planCount').textContent = waiting || '';
    $('#planHead').classList.toggle('hidden', !planning || searching);
    $('#planHead').innerHTML = `<h1>To read</h1><p>${waiting ? `${waiting} ${waiting === 1 ? 'story is' : 'stories are'} waiting for you` : 'Save what you want to read next'}</p>`;
    $('#typeSeg').innerHTML = [{ id: 'all', label: 'All' }, ...TYPES].map((t) => {
      const n = t.id === 'all' ? here.length : here.filter((s) => typeOf(s) === t.id).length;
      return `<button class="${typeFilter === t.id ? 'on' : ''}" data-type="${t.id}" aria-pressed="${typeFilter === t.id}">${t.label}<b>${n}</b></button>`;
    }).join('');
    const pool = shelf.filter(inType);
    const counts = { all: pool.length };
    STATUSES.forEach((st) => (counts[st.id] = pool.filter((s) => s.status === st.id).length));
    const el = $('#filters');
    const left = el.scrollLeft;
    el.innerHTML = [...STATUSES.filter((x) => x.id !== 'planned'), { id: 'all', label: 'All series' }]
      .filter((it) => it.id === 'all' || it.id === 'reading' || it.id === filter || counts[it.id])
      .map((it) => `<button class="chip ${filter === it.id ? 'on' : ''}" data-filter="${it.id}" aria-pressed="${filter === it.id}">${it.label}<b>${counts[it.id]}</b></button>`)
      .join('');
    el.scrollLeft = left;
    el.classList.toggle('hidden', planning || shelf.length === 0);

    // Release week: only once at least one series has a day.
    const timed = pool.filter((s) => s.releaseDay != null && !s.hiatus && s.status === 'reading');
    const week = $('#week');
    week.classList.toggle('hidden', planning || !!query || searching || (!timed.length && dayFilter == null));
    const now = new Date().getDay();
    week.innerHTML = DAY_ORDER.map((d) => {
      const on = timed.filter((s) => s.releaseDay === d);
      return `<button data-day="${d}" class="${d === now ? 'now' : ''} ${dayFilter === d ? 'on' : ''}" aria-pressed="${dayFilter === d}" aria-label="${DAY_LONG[d]}, ${on.length} series">
        <span class="moon">${on.length ? artHtml(on[0]) : ''}${on.length > 1 ? `<em>${on.length}</em>` : ''}</span>${d === now ? 'Today' : DAY_SHORT[d]}</button>`;
    }).join('');
  }

  const ICON_DOTS = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';

  const ratingHtml = (s) => (s.rating ? `<span class="rating">${starsHtml(s.rating, 'sm')}<span>${fmtRating(s.rating)}</span></span>` : '');
  const tagHtml = (s) => (isToday(s) ? '<span class="tag today">New today</span>' : s.caughtUp ? '<span class="tag caught">Up to date</span>' : '');
  // Outside its own tab a series says where it belongs.
  const placeText = (s) => ((filter === 'all' || query) && s.status !== 'reading' ? statusLabel(s.status) + ', ' : '');
  const stampHtml = (s) => (s.hiatus ? '<span class="rest">Hiatus</span>' : '');
  const hitHtml = (s) => `<button class="hit" ${isPlanned(s) ? `data-act="edit" aria-label="${esc(s.name)}, details"` : `data-act="open" aria-label="${esc(s.name)}, open chapter ${esc(s.chapter)}"`}></button>`;
  const dotsHtml = (s) => `<button class="dots" data-act="edit" aria-label="Edit ${esc(s.name)}">${ICON_DOTS}</button>`;
  const plusHtml = (s) => isPlanned(s) ? `<button class="plus go" data-act="start" aria-label="Start reading ${esc(s.name)}">Start</button>` : `<button class="plus" data-act="inc" aria-label="${esc(s.name)}, next chapter">+1</button>`;
  // data-id for clicks, --vt so the item can travel between layouts.
  const attrs = (s, i, animate) => `data-id="${s.id}" data-vt style="--vt:v-${s.id};${animate ? `--i:${i}` : ''}"`;
  const cls = (s, i, animate) => (s.hiatus ? ' on-break' : '') + (isToday(s) ? ' today-ring' : '') + (animate && i < 6 ? ' enter' : '');
  const foil = (s) => (s.rating >= 4.5 ? ' foil' : '');

  const tileHtml = (s, i, animate) => {
    const cap = view === 'gallery';
    const text = `<span class="title">${esc(s.name)}</span>`;
    const meta = `<span class="meta">${placeText(s)}${whenText(s)}</span>`;
    return `<article class="tile${cls(s, i, animate)}" ${attrs(s, i, animate)}>
      <div class="cover${foil(s)}">${artHtml(s)}<span class="veil"></span><span class="rim"></span>${stampHtml(s)}${tagHtml(s)}${hitHtml(s)}
        ${cap ? `<div class="cap">${text}${isPlanned(s) ? '' : chHtml(s)}${ratingHtml(s)}${meta}</div>` : isPlanned(s) ? '' : chHtml(s)}${dotsHtml(s)}${plusHtml(s)}</div>
      ${cap ? '' : text + meta}
    </article>`;
  };

  function rowHtml(s, i, animate) {
    const meta = [placeText(s) + whenText(s), C.siteName(hostOfSeries(s)) || 'no link'];
    return `<article class="row${cls(s, i, animate)}" ${attrs(s, i, animate)}>
      ${hitHtml(s)}<div class="poster${foil(s)}">${artHtml(s)}</div>
      <div class="info"><div class="title">${esc(s.name)}</div><div class="meta">${esc(meta.join(', '))}</div>${ratingHtml(s)}
        ${s.hiatus ? '<span class="tag hiatus">Hiatus</span> ' : ''}${tagHtml(s)}</div>
      ${isPlanned(s) ? '' : chHtml(s)}${plusHtml(s)}${dotsHtml(s)}
    </article>`;
  }

  // ---------- 3D showcase ----------
  const Hero = {
    ids: [], key: '', at: -1, raf: 0,
    draw(items) {
      const root = $('#hero');
      root.className = items.length ? 'hero' : 'hidden';
      Hero.ids = items.map((s) => s.id);
      if (!items.length) { Hero.key = ''; root.innerHTML = ''; return setAmbient(null); }
      const key = JSON.stringify(items.map((s) => [s.id, s.name, s.poster, s.rating, typeOf(s), s.hiatus]));
      if (key !== Hero.key) {
        Hero.key = key;
        Hero.at = -1;
        root.innerHTML = `<div class="hscroll">${items.map((s, i) => `<div class="hcard${s.hiatus ? ' on-break' : ''}"><div class="hc">
            <span class="halo glow"></span><span class="halo"></span>
            <div class="face${foil(s)}">${artHtml(s)}<span class="vlabel">${typeOf(s) === 'manhwa' ? 'Manhwa' : 'Manga'}</span>${stampHtml(s)}<span class="rim"></span></div>
            <span class="dim"></span><button data-hero="${i}" data-id="${s.id}" aria-label="${esc(s.name)}"></button>
          </div></div>`).join('')}</div><div class="hinfo"></div>`;
        const sc = $('.hscroll', root);
        sc.addEventListener('scroll', () => { if (!Hero.raf) Hero.raf = requestAnimationFrame(Hero.place); }, { passive: true });
        sc.onclick = (e) => {
          const b = e.target.closest('[data-hero]');
          if (!b) return;
          const i = Number(b.dataset.hero);
          const s = series.find((x) => x.id === b.dataset.id);
          if (i === Hero.at) openSeries(s, b);
          else sc.scrollTo({ left: i * b.offsetWidth, behavior: 'smooth' });
        };
      }
      Hero.place(true);
    },
    // Turns each cover towards the middle, depending on how far it is from it.
    place(force) {
      Hero.raf = 0;
      const sc = $('#hero .hscroll');
      if (!sc) return;
      const cards = sc.children;
      const w = cards[0].offsetWidth || 1;
      const pos = sc.scrollLeft / w;
      for (let i = 0; i < cards.length; i++) {
        const d = Math.max(-3, Math.min(3, i - pos)), a = Math.abs(d), n = Math.min(1, a);
        cards[i].style.zIndex = 20 - Math.round(a * 4);
        const c = cards[i].firstElementChild;
        c.style.transform = `perspective(900px) translate3d(${(-d * 21).toFixed(2)}%,0,${(-n * 130 - a * 30).toFixed(1)}px) rotateY(calc(${(-Math.sign(d) * n * 42).toFixed(2)}deg + var(--ty, 0) * 1deg)) rotateX(calc(var(--tx, 0) * 1deg))`;
        c.style.setProperty('--dim', (n * 0.5).toFixed(3));
      }
      const at = Math.max(0, Math.min(cards.length - 1, Math.round(pos)));
      if (at === Hero.at && force !== true) return;
      const moved = at !== Hero.at;
      Hero.at = at;
      const s = series.find((x) => x.id === Hero.ids[at]);
      if (!s) return;
      const site = C.siteName(hostOfSeries(s));
      $('#hero .hinfo').innerHTML = `<div class="${moved ? 'swap' : ''}">${chHtml(s)}
        <h2>${esc(s.name)}</h2>
        <p class="sub">${tagHtml(s)}<span>${relTime(readTime(s))}</span>${site ? `<span>${esc(site)}</span>` : ''}${ratingHtml(s)}</p></div>
        <div class="acts" data-id="${s.id}">
          <button class="orb" data-act="edit" aria-label="Edit">${ICON_DOTS}</button>
          <button class="cta" data-act="open">Open chapter ${esc(s.chapter)}</button>
          <button class="orb" data-act="inc" aria-label="Next chapter">+1</button>
        </div>`;
      setAmbient(s);
    },
  };

  // The scene behind everything: follows the time of day, or the one picked in Layout.
  let scene = pref('scene', 'auto');
  const sceneNow = () => (scene === 'auto' || !Backdrop.SCENES.some((x) => x.id === scene) ? Backdrop.byHour(new Date().getHours()) : scene);
  const applyScene = () => Backdrop.show(sceneNow());
  // The scene leans slightly towards the colours of the cover in front.
  let ambient = '';
  function setAmbient(s) {
    const src = s ? coverSrc(s) : '';
    if (src === ambient) return;
    ambient = src;
    if (src) Backdrop.grade(src);
  }

  // After +1: only this series is redrawn, where it stands. The number rolls in place
  // and the covers stay untouched, so tapping quickly keeps hitting the same button.
  function refresh(s) {
    document.querySelectorAll('#shelf [data-id]').forEach((old) => {
      if (old.dataset.id !== s.id) return;
      const box = document.createElement('template');
      box.innerHTML = (view === 'list' ? rowHtml : tileHtml)(s, 0, false);
      const el = box.content.firstElementChild;
      const art = $('.art', old);
      if (art) $('.art', el).replaceWith(art);
      $('.chn', el)?.classList.add('tick');
      old.replaceWith(el);
    });
    if (Hero.ids[Hero.at] === s.id) {
      Hero.place(true);
      $('#hero .chn')?.classList.add('tick');
    }
  }

  function draw({ animate = false } = {}) {
    shared = null;
    renderFilters();
    const list = visible();
    Hero.key = '';
    Hero.draw(showcase(list));
    const shelf = $('#shelf');
    shelf.className = view;
    shelf.innerHTML = list.map((s, i) => (view === 'list' ? rowHtml : tileHtml)(s, i, animate)).join('');

    const empty = $('#empty');
    empty.classList.toggle('hidden', list.length > 0);
    if (filter === 'planned' && list.length === 0 && !query) {
      empty.innerHTML = '<div class="frame"><span class="art"><img src="art/c9.webp" alt=""></span></div><b>Nothing saved yet</b>Heard about a good one? Tap + and save it here. A name is enough, the link can wait.';
    } else if (series.length === 0) {
      empty.innerHTML = `<div class="frame"><span class="art"><img src="art/c12.webp" alt=""></span></div>
        <b>Your shelf is waiting</b>Tap + and paste a link to the chapter you’re on. The app works out the rest.`;
    } else if (list.length === 0) {
      empty.innerHTML = query ? `Nothing matches “${esc(query)}”.`
        : dayFilter != null ? `No releases on ${DAY_LONG[dayFilter]} here.`
        : filter === 'reading' ? 'Nothing on the go here right now. Your other series are in the tabs above.' : 'No series here yet.';
    }
  }

  // morph: let items glide to their new spot instead of redrawing (falls back to a plain redraw).
  const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let morphing = 0;
  function render({ animate = false, morph = false } = {}) {
    if (!morph || !document.startViewTransition || document.hidden || calm()) return draw({ animate });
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
    if (keep) refresh(s); else render();
  }

  // Changes the page behind a gliding veil.
  function sweep(change) {
    if (!fx || calm() || document.hidden) return change();
    Rift.sweep({ color: Backdrop.color, mid: change });
  }

  // ---------- coming back from Chrome ----------
  const READING_KEY = 'reading_now';
  let opening = false;
  // from: the button or cover that was tapped; the circle opens there.
  async function openSeries(s, from) {
    let url = chapterUrl(s);
    if (!url) { toast('No link yet, add one here'); return editSheet(s.id); }
    if (opening) return;
    opening = true;
    hideAsk();
    if (C.isIndexed(s.template)) {
      const wait = setTimeout(() => toast(`Finding chapter ${s.chapter}…`), 250);
      try { url = await siteLink(s, s.chapter); hideToast(); } catch (e) {
        toast(e.message);
        if (!e.page) { opening = false; return; }
        url = e.page;
      } finally { clearTimeout(wait); }
    }
    const go = () => {
      opening = false;
      setPref(READING_KEY, JSON.stringify({ id: s.id, chapter: s.chapter, at: Date.now() }));
      patchSeries(s.id, { readAt: Date.now(), ...(isPlanned(s) ? { status: 'reading' } : {}) });
      openUrl(url);
    };
    if (!fx || calm() || !Rift.ready) return go();
    const face = from && (from.closest('#hero') ? $('#hero .hscroll') : from.closest('.tile, .row') || from);
    const r = face ? face.getBoundingClientRect() : { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    if (navigator.vibrate) navigator.vibrate(12);
    Rift.portal({ x: r.left + r.width / 2, y: r.top + r.height / 2, color: Backdrop.color, mid: go });
  }
  // From the reading list to the shelf. Without a chapter link it asks for one first.
  function startSeries(s, from) {
    if (!s.template) return addSheet(s);
    openSeries(s, from);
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
    el.innerHTML = `<div class="who">${posterHtml(s)}<p><small>${esc(s.name)}</small>Finished chapter ${esc(s.chapter)}?</p></div>
      <div class="acts"><button class="no" type="button">Not yet</button><button class="cta" type="button">Yes, go to ${esc(C.nextChapter(s.chapter))}</button></div>`;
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
    patchSeries(s.id, { chapter: next, readAt: Date.now() }, { keep: true });
    if (navigator.vibrate) navigator.vibrate(10);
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
    $('#sheet').classList.remove('planning');
    $('#sheet').classList.toggle('hero', html.includes('class="s-head"'));
    $('#sheet').innerHTML = '<div class="grab"></div><div class="sheet-body">' + html + '</div>' +
      (foot ? `<div class="sheet-foot">${foot}</div>` : '');
    $('#sheet .sheet-body').scrollTop = 0;
    wrap.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    Backdrop.setLive(false);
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
      applyFx();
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
      if (C.isIndexed(result.template)) {
        box.innerHTML = '<div class="t">✓ Link understood</div>This site gives every chapter its own page number, so the app finds the right one in the site’s chapter list.';
        return;
      }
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

  // later: a series from the reading list that is being started and still needs its chapter link.
  function addSheet(later) {
    let pendingPoster = null;
    let plan = !later && filter === 'planned';
    openSheet(`
      <h2>${later ? 'Start reading' : 'New series'}</h2>
      ${later ? '' : `<div class="seg two" id="aWhere"><button type="button" data-w="0" class="${plan ? '' : 'on'}">Reading now</button><button type="button" data-w="1" class="${plan ? 'on' : ''}">To read later</button></div>`}
      <div class="poster-edit">
        <div id="aPoster"><div class="poster"></div></div>
        <div class="poster-actions">
          <div class="field" style="margin:0"><label for="fName">Series name</label><input id="fName" autocomplete="off" placeholder="e.g. Solo Leveling" value="${esc(later ? later.name : '')}"></div>
          <button type="button" class="small-btn ${later ? 'hidden' : ''}" id="aPick">Add a poster (optional)</button>
        </div>
      </div>
      <div class="field"><label>Type</label>
        <div class="seg two" id="aType">${TYPES.map((t, i) => `<button type="button" data-t="${t.id}" class="${(later ? typeOf(later) === t.id : typeFilter === 'all' ? i === 0 : typeFilter === t.id) ? 'on' : ''}">${t.label}</button>`).join('')}</div>
      </div>
      <div class="field"><label for="fUrl" id="aUrlLabel">Link to any chapter</label><input id="fUrl" type="url" value="${esc((later && later.url) || '')}" inputmode="url" autocomplete="off" placeholder="https://…/chapter-74"></div>
      <div class="field" id="aChField"><label for="fCh">Chapter number in that link</label><input id="fCh" inputmode="decimal" autocomplete="off" placeholder="74"></div>
      <div class="detect hidden" id="fDetect"></div>
      <button class="btn primary" id="fSave">${later ? 'Move to shelf' : 'Add to shelf'}</button>
      <button class="btn ghost" data-close>Cancel</button>`, (root) => {
      const d = wireDetect(root, '#fUrl', '#fCh', '#fDetect');
      const urlInput = $('#fUrl', root);
      const nameInput = $('#fName', root);
      let type = later ? typeOf(later) : typeFilter === 'all' ? 'manga' : typeFilter;
      const drawWhere = () => {
        root.querySelectorAll('#aWhere [data-w]').forEach((x) => x.classList.toggle('on', (x.dataset.w === '1') === plan));
        $('#sheet').classList.toggle('planning', plan);
        $('#aUrlLabel', root).textContent = plan ? 'Link (optional)' : 'Link to any chapter';
        if (!later) $('#fSave', root).textContent = plan ? 'Save for later' : 'Add to shelf';
      };
      drawWhere();
      root.querySelectorAll('#aWhere [data-w]').forEach((b) => (b.onclick = () => { plan = b.dataset.w === '1'; drawWhere(); }));
      const drawPoster = () => {
        const name = nameInput.value.trim();
        $('#aPoster', root).innerHTML = `<div class="poster"><span class="art"><img src="${pendingPoster || (later ? coverSrc(later) : sceneSrc(name, type))}" alt=""></span></div>`;
      };
      drawPoster();
      nameInput.addEventListener('input', drawPoster);

      root.querySelectorAll('#aType [data-t]').forEach((b) => (b.onclick = () => {
        type = b.dataset.t;
        drawPoster();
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
        let r = d.get();
        if (!name) return toast('Enter the series name');
        if (plan && !r) {
          const url = urlInput.value.trim();
          if (url && !/^https?:\/\//i.test(url)) return toast('The link must start with https://');
          r = { chapter: '1', template: null, url };
        }
        if (!r) return toast('A link and chapter number are required');
        const now = Date.now();
        if (later) {
          filter = 'reading';
          closeSheet();
          setTimeout(() => sweep(() => { window.scrollTo(0, 0); patchSeries(later.id, { name, type, ...r, index: null, status: 'reading', readAt: Date.now() }); }), 200);
          return toast(`${name} is on your shelf`);
        }
        const s = { id: uid(), name, chapter: r.chapter, template: r.template, url: r.url, status: plan ? 'planned' : 'reading', type, poster: 0, createdAt: now, updatedAt: now, readAt: now };
        if (pendingPoster) { try { await Posters.save(s, pendingPoster); } catch (e) { toast('Couldn’t save the poster'); } }
        series.push(s);
        persist();
        dayFilter = null;
        closeSearch();
        if (!plan && filter !== 'all') filter = 'reading';
        if (C.isIndexed(s.template)) siteLink(s, s.chapter).catch(() => {}); // remember the list right away
        if (typeFilter !== 'all' && typeFilter !== type) typeFilter = 'all';
        closeSheet();
        render({ animate: true });
        toast(plan ? `${name} saved to To read` : `${name} added to your shelf`);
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
        <div><h2>${esc(s.name)}</h2><p>${isPlanned(s) ? 'Added' : 'Last read'} ${relTime(readTime(s))}<br>${esc(fullDate(readTime(s)))}</p></div>
      </div>

      <h3>Chapter</h3>
      <div class="stepper big"><button type="button" id="eMinus" aria-label="Decrease">−</button><input id="eCh" aria-label="Current chapter" inputmode="decimal" value="${esc(s.chapter)}"><button type="button" id="ePlus" aria-label="Increase">+</button></div>
      ${manual ? `<div class="field"><label for="eManual">${s.url ? 'Link to this chapter (can’t be built automatically for this site)' : 'Link to this chapter'}</label><input id="eManual" type="url" inputmode="url" value="${esc(s.url || '')}" autocomplete="off"></div>` : ''}
      <div class="detect" id="ePreview"></div>

      <h3>My rating</h3>
      <div class="rate">
        <div class="rate-stars" id="rStars" role="slider" aria-label="Rating" aria-valuemin="0" aria-valuemax="5">${starsHtml(st.rating, 'lg')}</div>
        <span class="rate-val" id="rVal"></span>
        <button type="button" class="small-btn" id="rClear">Clear</button>
      </div>

      <h3>Status</h3>
      <div class="choices" id="eStatus">${STATUSES.map((x) => `<button type="button" data-v="${x.id}" class="${st.status === x.id ? 'on' : ''}"><b>${x.label}</b><small>${x.hint}</small></button>`).join('')}</div>
      <h3>Extra marks</h3>
      <div class="toggles">
        <button type="button" class="toggle ${st.caughtUp ? 'on' : ''}" id="tCaught"><span class="tg-ic">✓</span><span><b>Up to date</b><small>I read the newest chapter, waiting for the next</small></span><i class="sw"></i></button>
        <button type="button" class="toggle ${st.hiatus ? 'on' : ''}" id="tHiatus"><span class="tg-ic">II</span><span><b>Hiatus</b><small>The author paused it, no new chapters for now</small></span><i class="sw"></i></button>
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
        box.innerHTML = C.isIndexed(s.template) ? `Opens chapter ${esc(ch)}, found in the site’s chapter list` : url ? `Opens: <code>${esc(url)}</code>` : 'No link';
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
        const moved = patch.status !== s.status && filter !== 'all' && patch.status !== filter;
        patchSeries(s.id, patch);
        closeSheet();
        if (moved) toast(`${s.name} moved to ${statusLabel(s.status)}`);
      };
      $('#eOpen', root).onclick = () => {
        const patch = collect();
        if (!patch) return;
        patchSeries(s.id, patch);
        closeSheet();
        setTimeout(() => (isPlanned(s) ? startSeries(s) : openSeries(s)), 220);
      };

      const d = wireDetect(root, '#nUrl', '#nCh', '#nDetect');
      $('#nSave', root).onclick = () => {
        const r = d.get();
        if (!r) return toast('A new link and chapter number are required');
        patchSeries(s.id, { template: r.template, url: r.url, chapter: r.chapter, index: null });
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
    }, '<button class="btn ghost" id="eOpen">' + (isPlanned(s) ? 'Start reading' : 'Open chapter') + '</button><button class="btn primary" id="eSave">Save</button>');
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
          s.index = null;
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
    { id: 'gallery', label: 'Gallery', art: 'M0 0h46v44H0zM54 12h46v44H54zM0 51h46v18H0zM54 63h46v6H54z' },
    { id: 'grid', label: 'Grid', art: 'M0 0h30v32H0zM35 0h30v32H35zM70 0h30v32H70zM0 37h30v32H0zM35 37h30v32H35zM70 37h30v32H70z' },
    { id: 'list', label: 'List', art: 'M0 0h14v19H0zM20 3h52v5H20zM20 12h32v4H20zM84 5h16v9H84zM0 25h14v19H0zM20 28h44v5H20zM20 37h36v4H20zM84 30h16v9H84zM0 50h14v19H0zM20 53h56v5H20zM20 62h28v4H20zM84 55h16v9H84z' },
  ];
  const SORTS = [{ id: 'updated', label: 'Last read' }, { id: 'name', label: 'Name' }, { id: 'rating', label: 'Rating' }];
  function lookSheet() {
    openSheet(`
      <h2>Layout</h2>
      <div class="looks">${LOOKS.map((l) => `<button data-look="${l.id}" class="${view === l.id ? 'on' : ''}"><svg viewBox="0 0 100 69" preserveAspectRatio="none" aria-hidden="true"><path d="${l.art}"/></svg>${l.label}</button>`).join('')}</div>
      <h3>Sort by</h3>
      <div class="seg three">${SORTS.map((o) => `<button data-sort="${o.id}" class="${sort === o.id ? 'on' : ''}">${o.label}</button>`).join('')}</div>
      <h3>Backdrop</h3>
      <div class="scenes">${[{ id: 'auto', label: 'By time' }, ...Backdrop.SCENES].map((x) => `<button data-scene="${x.id}" class="${scene === x.id ? 'on' : ''}"><img src="art/${x.id === 'auto' ? Backdrop.byHour(new Date().getHours()) : x.id}-t.webp" alt="" decoding="async"><span>${x.label}</span></button>`).join('')}</div>`, (root) => {
      root.querySelectorAll('[data-scene]').forEach((b) => (b.onclick = () => {
        scene = b.dataset.scene;
        setPref('scene', scene);
        root.querySelectorAll('[data-scene]').forEach((x) => x.classList.toggle('on', x === b));
        applyScene();
        Petals.list = [];
      }));
      const pick = (attr, set) => root.querySelectorAll(`[${attr}]`).forEach((b) => (b.onclick = () => {
        set(b.getAttribute(attr));
        root.querySelectorAll(`[${attr}]`).forEach((x) => x.classList.toggle('on', x === b));
        closeSheet();
        setTimeout(() => sweep(() => draw({ animate: true })), 200);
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
      <button class="menu-item ${fx ? 'sw-on' : ''}" id="mFx" aria-pressed="${fx}"><span class="ic"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3.500l2.200 6.300 6.300 2.200-6.300 2.200L12 20.500l-2.200-6.300L3.500 12l6.300-2.200z"/></svg></span><span><b>Motion and effects</b><small>Turn off to save battery</small></span><i class="sw"></i></button>
      <div class="ver">MangaTracker ${esc(appVersion || 'web')}</div>`, (root) => {
      $('#mSites', root).onclick = () => { closeSheet(); setTimeout(sitesSheet, 230); };
      $('#mFx', root).onclick = (e) => {
        fx = !fx;
        setPref('fx', fx ? 'on' : 'off');
        e.currentTarget.classList.toggle('sw-on', fx);
        e.currentTarget.setAttribute('aria-pressed', fx);
        applyFx();
      };
      $('#mUpdate', root).onclick = () => {
        closeSheet();
        if (update) installUpdate();
        else checkUpdate(true);
      };
    });
  }

  // ---------- petals on the wind, and covers that lean with the phone ----------
  // Three depths: sharp in the middle, soft and large close to the eye.
  const Petals = {
    on: false, list: [], last: 0, sprites: {},
    start() { if (!Petals.on) { Petals.on = true; Petals.last = 0; requestAnimationFrame(Petals.frame); } },
    stop() { Petals.on = false; },
    sprite(kind, z) {
      const key = kind + z;
      if (Petals.sprites[key]) return Petals.sprites[key];
      const c = document.createElement('canvas'); c.width = c.height = 96;
      const g = c.getContext('2d');
      g.translate(48, 48);
      if (kind === 'petal') {
        if (z === 2) g.filter = 'blur(5px)'; else if (z === 0) g.filter = 'blur(1px)';
        const f = g.createLinearGradient(0, 30, 0, -30);
        f.addColorStop(0, '#e2628f'); f.addColorStop(0.4, '#ffb0c6'); f.addColorStop(1, '#fff0f2');
        g.fillStyle = f;
        g.beginPath(); g.moveTo(0, 30); g.bezierCurveTo(-26, 12, -21, -26, -5, -30); g.lineTo(0, -22); g.lineTo(5, -30); g.bezierCurveTo(21, -26, 26, 12, 0, 30); g.fill();
        g.strokeStyle = 'rgba(214,80,130,.35)'; g.lineWidth = 1.2;
        for (const x of [-7, 0, 7]) { g.beginPath(); g.moveTo(0, 26); g.quadraticCurveTo(x, 4, x * 1.3, -16); g.stroke(); }
      } else {
        const col = { ember: ['255,236,220', '255,110,150'], gold: ['255,248,220', '255,180,60'] }[kind] || ['255,255,255', '190,180,255'];
        const f = g.createRadialGradient(0, 0, 0, 0, 0, 40);
        f.addColorStop(0, `rgba(${col[0]},1)`); f.addColorStop(0.12, `rgba(${col[0]},.85)`); f.addColorStop(0.3, `rgba(${col[1]},.35)`); f.addColorStop(1, `rgba(${col[1]},0)`);
        g.fillStyle = f; g.fillRect(-48, -48, 96, 96);
      }
      return (Petals.sprites[key] = c);
    },
    frame(t) {
      if (!Petals.on) return;
      requestAnimationFrame(Petals.frame);
      if (sheetOpen()) { Petals.last = t; return; }
      const cv = $('#petals'), k = Math.min(2, window.devicePixelRatio || 1);
      const W = window.innerWidth, H = window.innerHeight;
      if (cv.width !== Math.round(W * k) || cv.height !== Math.round(H * k)) { cv.width = Math.round(W * k); cv.height = Math.round(H * k); }
      const dt = Math.min(50, t - (Petals.last || t)) / 1000;
      Petals.last = t;
      const kind = (Backdrop.SCENES.find((x) => x.id === Backdrop.current) || {}).air || 'petal';
      const up = kind !== 'petal';
      const make = (y) => { const r = Math.random(), z = r < 0.5 ? 0 : r < 0.9 ? 1 : 2; return { x: Math.random() * W * (up ? 1 : 1.4), y, z, s: [0.13, 0.24, 0.62][z] * (0.8 + Math.random() * 0.5) * (up ? 0.6 : 1), r: Math.random() * 6, f: Math.random() * 6, v: 0.6 + Math.random() }; };
      while (Petals.list.length < 26) Petals.list.push(make(Math.random() * H));
      const g = cv.getContext('2d');
      g.setTransform(k, 0, 0, k, 0, 0);
      g.clearRect(0, 0, W, H);
      const wind = 18 + Math.sin(t / 3100) * 15;
      Petals.list.forEach((p, i) => {
        const sp = [0.7, 1.1, 2.1][p.z];
        if (up) { p.y -= dt * 15 * sp; p.x += dt * Math.sin(t / 1300 + p.f) * 12; } else { p.y += dt * 30 * sp; p.x -= dt * (wind * sp + Math.sin(t / 900 + p.f) * 14); }
        p.r += dt * p.v;
        if (p.y > H + 60 || p.y < -60 || p.x < -60) { Petals.list[i] = make(up ? H + 40 : -40); return; }
        g.save();
        g.translate(p.x, p.y);
        if (!up) { g.rotate(p.r); g.scale(1, 0.3 + 0.7 * Math.abs(Math.cos(t / 1100 * p.v + p.f))); }
        g.globalAlpha = up ? (0.45 + 0.45 * Math.sin(t / 700 * p.v + p.f)) : [0.75, 0.95, 0.6][p.z];
        const d = 96 * p.s;
        g.drawImage(Petals.sprite(kind, p.z), -d / 2, -d / 2, d, d);
        g.restore();
      });
    },
  };
  function applyFx() {
    document.body.classList.toggle('calm', !fx);
    const alive = fx && !calm() && !document.hidden;
    if (alive) Petals.start(); else Petals.stop();
    Backdrop.setLive(alive && !sheetOpen());
    if (!fx) { const h = $('#hero').style; h.removeProperty('--tx'); h.removeProperty('--ty'); Backdrop.setLean(0, 0); }
  }
  let rest = null, tiltRaf = 0;
  window.addEventListener('deviceorientation', (e) => {
    if (!fx || e.beta == null || e.gamma == null || calm()) return;
    // The resting pose follows slowly, so any way of holding the phone counts as straight.
    if (!rest) rest = { b: e.beta, g: e.gamma };
    rest.b += (e.beta - rest.b) * 0.02;
    rest.g += (e.gamma - rest.g) * 0.02;
    if (tiltRaf) return;
    const lim = (v) => Math.max(-14, Math.min(14, v));
    const x = lim((rest.b - e.beta) * 0.6), y = lim((e.gamma - rest.g) * 0.6);
    tiltRaf = requestAnimationFrame(() => {
      tiltRaf = 0;
      const h = $('#hero').style;
      h.setProperty('--tx', x.toFixed(2));
      h.setProperty('--ty', y.toFixed(2));
      Backdrop.setLean(y / 14, x / 14);
    });
  });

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
    if (btn.dataset.act === 'open') openSeries(s, btn);
    else if (btn.dataset.act === 'start') startSeries(s, btn);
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
    sweep(() => { window.scrollTo(0, 0); draw({ animate: true }); });
  });
  function goPlan(on) {
    filter = on ? 'planned' : 'reading';
    dayFilter = null;
    closeSearch();
    sweep(() => { window.scrollTo(0, 0); draw({ animate: true }); });
  }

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
  window.addEventListener('scroll', () => {
    $('#top').classList.toggle('solid', window.scrollY > 30);
    $('#sky').style.setProperty('--deep', Math.min(1, window.scrollY / 700).toFixed(3));
    Backdrop.setScroll(Math.min(1, window.scrollY / 1600));
  }, { passive: true });

  $('#addBtn').onclick = () => addSheet();
  $('#planBtn').onclick = () => goPlan(filter !== 'planned');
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
      else if (filter === 'planned') goPlan(false);
      else if (filter !== 'reading') { filter = 'reading'; render({ morph: true }); }
      else Plugins.App.exitApp();
    });
  }
  window.addEventListener('resize', () => Hero.place());
  document.addEventListener('visibilitychange', () => {
    applyFx();
    if (!document.hidden) applyScene();
    if (document.hidden || !series.length || sheetOpen()) return; render(); askFinished(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheetOpen()) closeSheet(); });

  // ---------- start: intro animation + data load ----------
  Backdrop.init($('#scene'), $('#sceneStill'));
  Rift.init($('#rift'));
  applyScene();
  applyFx();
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
        setTimeout(() => intro.remove(), 900);
      };
      intro.addEventListener('click', finish);
      setTimeout(finish, calm() ? 200 : 2050);
    });
  }

  const loaded = Store.load().then(async (list) => {
    series = list;
    await Promise.all(series.map((s) => Posters.src(s)));
  });
  Promise.all([loaded, playIntro()]).then(() => {
    draw({ animate: true });
    askFinished();
    if (isNative && Plugins.App) Plugins.App.getInfo().then((i) => { appVersion = 'v' + i.version; }).catch(() => {});
  });
})();
