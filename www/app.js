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
    { id: 'reading', label: 'Okuyorum' },
    { id: 'onhold', label: 'Beklemede' },
    { id: 'completed', label: 'Bitti' },
    { id: 'dropped', label: 'Bıraktım' },
  ];
  const statusLabel = (id) => (STATUSES.find((s) => s.id === id) || STATUSES[0]).label;

  const pref = (k, d) => { try { return localStorage.getItem(k) || d; } catch (_) { return d; } };
  const setPref = (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} };

  let series = [];
  let filter = 'all';
  let query = '';
  let sort = pref('sort', 'updated');
  let view = pref('view', 'grid');
  let bumpId = null;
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
  const persist = () => Store.save(series).catch((e) => toast('Kaydedilemedi: ' + e.message));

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
  const hue = (name) => [...name].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 360, 7);
  const initials = (name) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toLocaleUpperCase('tr');

  function chapterUrl(s, ch = s.chapter) {
    if (s.template) return C.buildUrl(s.template, ch);
    return s.url || null;
  }
  const hostOfSeries = (s) => C.hostOf(s.template ? s.template.prefix : s.url);

  function posterHtml(s) {
    const src = posterSrc.get(s.id);
    return `<div class="poster" style="--h:${hue(s.name)}">${src ? `<img src="${esc(src)}" alt="" loading="lazy">` : `<span class="ini">${esc(initials(s.name))}</span>`}</div>`;
  }

  async function openUrl(url) {
    if (!url) return toast('Bu seri için link yok');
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
      im.onerror = () => rej(new Error('Resim açılamadı'));
      im.src = src;
    });
  }
  async function toPoster(src) {
    const im = await loadImage(src);
    const W = 360, H = 540;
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
    r.onerror = () => rej(new Error('Dosya okunamadı'));
    r.readAsDataURL(file);
  });
  function headerOf(headers, name) {
    if (!headers) return '';
    const k = Object.keys(headers).find((x) => x.toLowerCase() === name);
    return k ? String(headers[k]) : '';
  }
  async function httpGet(url, responseType, referer) {
    if (!(isNative && Plugins.CapacitorHttp)) throw new Error('Bu özellik telefonda çalışır');
    const headers = { 'User-Agent': UA };
    if (referer) headers.Referer = referer;
    const r = await Plugins.CapacitorHttp.request({ url, method: 'GET', responseType, headers, connectTimeout: 15000, readTimeout: 20000 });
    if (r.status >= 400) throw new Error('Site ' + r.status + ' hatası verdi');
    return r;
  }
  async function imageFromUrl(url, referer) {
    const r = await httpGet(url, 'blob', referer);
    const ct = headerOf(r.headers, 'content-type').split(';')[0] || 'image/jpeg';
    if (!/^image\//.test(ct)) throw new Error('Bu link bir resim değil');
    return toPoster(`data:${ct};base64,${r.data}`);
  }
  // Look for the cover in the page's og:image, trying the chapter page then its parent pages.
  async function findPosterOnSite(s) {
    const start = chapterUrl(s);
    if (!start) throw new Error('Link yok');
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
    throw new Error('Sitede kapak bulunamadı');
  }

  // ---------- toast ----------
  let toastTimer = null;
  function toast(msg, undo) {
    const el = $('#toast');
    el.classList.add('hidden');
    void el.offsetWidth; // restart the pop-in animation
    el.innerHTML = `<span>${esc(msg)}</span>` + (undo ? '<button type="button">Geri al</button>' : '');
    el.classList.remove('hidden');
    if (undo) $('button', el).onclick = () => { hideToast(); undo(); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, undo ? 5000 : 3000);
  }
  function hideToast() { $('#toast').classList.add('hidden'); }

  // ---------- list ----------
  function visible() {
    const q = query.trim().toLocaleLowerCase('tr');
    const list = series.filter((s) => (filter === 'all' || s.status === filter) &&
      (!q || s.name.toLocaleLowerCase('tr').includes(q) || hostOfSeries(s).includes(q)));
    if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name, 'tr'));
    else list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return list;
  }

  function renderFilters() {
    const counts = { all: series.length };
    STATUSES.forEach((st) => (counts[st.id] = series.filter((s) => s.status === st.id).length));
    $('#filters').innerHTML = [{ id: 'all', label: 'Tümü' }, ...STATUSES]
      .map((it) => `<button class="chip ${filter === it.id ? 'on' : ''}" data-filter="${it.id}">${it.label}<b>${counts[it.id]}</b></button>`)
      .join('');
  }

  const ICON_GRID = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/></svg>';
  const ICON_LIST = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="4" y="4.5" width="5" height="6" rx="1.5"/><rect x="4" y="13.5" width="5" height="6" rx="1.5"/><path d="M12 6.5h8M12 9h5M12 15.5h8M12 18h5"/></svg>';
  const ICON_DOTS = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';

  function itemHtml(s, i, animate) {
    const anim = animate ? ` enter" style="--i:${Math.min(i, 14)}` : '';
    const bump = s.id === bumpId ? ' class="bump"' : '';
    const site = esc(C.siteName(hostOfSeries(s)) || 'link yok');
    if (view === 'grid') {
      return `<article class="tile${anim}" data-id="${s.id}">
        <button class="tile-main" data-act="open" aria-label="${esc(s.name)} chapter ${esc(s.chapter)} aç">
          ${posterHtml(s)}
          <span class="shade"></span>
          <span class="chpill">Ch. <b${bump}>${esc(s.chapter)}</b></span>
          <span class="sdot ${s.status}" title="${statusLabel(s.status)}"></span>
          <span class="tinfo"><span class="title">${esc(s.name)}</span><span class="meta">${site}${s.template ? '' : ' · link elle'}</span></span>
        </button>
        <button class="tinc" data-act="inc" aria-label="Sonraki chapter">+1</button>
        <button class="tmore" data-act="edit" aria-label="Düzenle">${ICON_DOTS}</button>
      </article>`;
    }
    return `<article class="card${anim}" data-id="${s.id}">
      <button class="card-main" data-act="open" aria-label="${esc(s.name)} chapter ${esc(s.chapter)} aç">
        ${posterHtml(s)}
        <span class="info">
          <span class="title">${esc(s.name)}</span>
          <span class="meta"><span>${site}</span><span class="badge ${s.status}">${statusLabel(s.status)}</span>${s.template ? '' : '<span class="badge manual">link elle</span>'}</span>
        </span>
      </button>
      <div class="card-side">
        <div class="ch"><small>Chapter</small><b${bump}>${esc(s.chapter)}</b></div>
        <button class="inc" data-act="inc" aria-label="Sonraki chapter">+1</button>
        <button class="more" data-act="edit" aria-label="Düzenle">${ICON_DOTS}</button>
      </div>
    </article>`;
  }

  function render({ animate = false } = {}) {
    renderFilters();
    $('#sort').value = sort;
    $('#viewBtn').innerHTML = view === 'grid' ? ICON_LIST : ICON_GRID;
    const listEl = $('#list');
    listEl.className = view;
    const list = visible();
    listEl.innerHTML = list.map((s, i) => itemHtml(s, i, animate)).join('');
    bumpId = null;

    const empty = $('#empty');
    if (series.length === 0) {
      empty.innerHTML = `<svg class="art" viewBox="0 0 120 120"><rect x="26" y="24" width="60" height="80" rx="8" fill="#21212b"/><rect x="36" y="40" width="30" height="5" rx="2.5" fill="#2c2c38"/><rect x="36" y="52" width="40" height="5" rx="2.5" fill="#2c2c38"/><path d="M70 18 h22 v52 l-11 -9 l-11 9 z" fill="#ff8a4c"/></svg>
        <b>Raf boş görünüyor</b>Sağ alttaki <b style="display:inline;font-size:inherit">+</b> ile okuduğun bir chapterın linkini, numarasını ve serinin adını ekle.`;
      empty.classList.remove('hidden');
    } else if (list.length === 0) {
      empty.innerHTML = 'Bu filtrede seri yok.';
      empty.classList.remove('hidden');
    } else empty.classList.add('hidden');
  }

  function patchSeries(id, patch, { touch = true } = {}) {
    const s = series.find((x) => x.id === id);
    if (!s) return;
    Object.assign(s, patch, touch ? { updatedAt: Date.now() } : {});
    persist();
    render();
  }

  function increment(s) {
    const before = { chapter: s.chapter, updatedAt: s.updatedAt };
    const next = C.nextChapter(s.chapter);
    bumpId = s.id;
    patchSeries(s.id, { chapter: next });
    if (navigator.vibrate) navigator.vibrate(12);
    const note = s.template ? '' : ' · linki düzenle’den güncelle';
    toast(`${s.name}: chapter ${next}${note}`, () => patchSeries(s.id, before, { touch: false }));
  }

  // ---------- sheet ----------
  function openSheet(html, onMount) {
    const wrap = $('#sheetWrap');
    wrap.classList.remove('closing');
    $('#sheet').innerHTML = '<div class="grab"></div>' + html;
    $('#sheet').scrollTop = 0;
    wrap.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    if (onMount) onMount($('#sheet'));
  }
  let closeTimer = null;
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
        box.innerHTML = '<div class="t">Link ve chapter no gir</div>Link https:// ile başlamalı, chapter no sayı olmalı (ör. 75 ya da 75.5).';
        return;
      }
      if (result.status === 'notfound') {
        box.classList.add('warn');
        box.innerHTML = '<div class="t">Chapter numarası linkte yok</div>Bu sitede link otomatik bulunamaz. Seri yine eklenir, chapter değişince yeni linki düzenle ekranından yapıştırırsın.';
        return;
      }
      if (chosen >= result.candidates.length) chosen = result.candidates.length - 1;
      if (result.status === 'ambiguous') {
        const t = result.candidates[chosen].template;
        box.classList.add('warn');
        box.innerHTML = `<div class="t">Numara linkte ${result.candidates.length} yerde geçiyor, chapter olanı seç:</div>
          <div class="cands">${result.candidates.map((c, i) => `
            <button type="button" class="cand ${i === chosen ? 'on' : ''}" data-cand="${i}"><code>${esc(url.slice(0, c.start))}<mark>${esc(url.slice(c.start, c.end))}</mark>${esc(url.slice(c.end))}</code></button>`).join('')}
          </div>
          <div style="margin-top:8px">Sonraki chapter: <code>${esc(C.buildUrl(t, C.nextChapter(ch)))}</code></div>`;
        box.querySelectorAll('[data-cand]').forEach((b) => (b.onclick = () => { chosen = Number(b.dataset.cand); run(); }));
        return;
      }
      box.classList.add('ok');
      box.innerHTML = `<div class="t">✓ Link anlaşıldı</div>Sonraki chapter: <code>${esc(C.buildUrl(result.template, C.nextChapter(ch)))}</code>`;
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
      <h2>Yeni seri</h2>
      <div class="poster-edit">
        <div id="aPoster"><div class="poster" style="--h:20"><span class="ini">+</span></div></div>
        <div class="poster-actions">
          <div class="field" style="margin:0"><label for="fName">Seri adı</label><input id="fName" autocomplete="off" placeholder="ör. Solo Leveling"></div>
          <button type="button" class="small-btn" id="aPick">🖼️ Poster seç (opsiyonel)</button>
        </div>
      </div>
      <div class="field"><label for="fUrl">Bir chapterın linki</label><input id="fUrl" type="url" inputmode="url" autocomplete="off" placeholder="https://…/chapter-74"></div>
      <div class="field"><label for="fCh">Bu linkteki chapter no</label><input id="fCh" inputmode="decimal" autocomplete="off" placeholder="74"></div>
      <div class="detect hidden" id="fDetect"></div>
      <button class="btn primary" id="fSave">Rafa ekle</button>
      <button class="btn ghost" data-close>Vazgeç</button>`, (root) => {
      const d = wireDetect(root, '#fUrl', '#fCh', '#fDetect');
      const urlInput = $('#fUrl', root);
      const nameInput = $('#fName', root);
      const drawPoster = () => {
        const name = nameInput.value.trim() || '+';
        $('#aPoster', root).innerHTML = `<div class="poster" style="--h:${hue(name)}">${pendingPoster ? `<img src="${pendingPoster}" alt="">` : `<span class="ini">${esc(initials(name) || '+')}</span>`}</div>`;
      };
      nameInput.addEventListener('input', drawPoster);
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
        if (!name) return toast('Seri adını yaz');
        if (!r) return toast('Link ve chapter no gerekli');
        const now = Date.now();
        const s = { id: uid(), name, chapter: r.chapter, template: r.template, url: r.url, status: 'reading', poster: 0, createdAt: now, updatedAt: now };
        if (pendingPoster) { try { await Posters.save(s, pendingPoster); } catch (e) { toast('Poster kaydedilemedi'); } }
        series.push(s);
        persist();
        if (filter !== 'all' && filter !== 'reading') filter = 'all';
        closeSheet();
        render({ animate: true });
        toast(`${name} rafa eklendi`);
      };
      setTimeout(() => nameInput.focus(), 350);
    });
  }

  function editSheet(id) {
    const s = series.find((x) => x.id === id);
    if (!s) return;
    const manual = !s.template;
    openSheet(`
      <div class="poster-edit">
        <div id="ePosterBox">${posterHtml(s)}</div>
        <div class="poster-actions">
          <h2 style="margin:0 0 4px">${esc(s.name)}</h2>
          <button type="button" class="small-btn" id="pGallery">🖼️ Galeriden seç</button>
          <button type="button" class="small-btn" id="pSite">✨ Siteden bul</button>
          <button type="button" class="small-btn" id="pLinkToggle">🔗 Resim linkiyle ekle</button>
          ${s.poster ? '<button type="button" class="small-btn danger" id="pRemove">Posteri kaldır</button>' : ''}
        </div>
      </div>
      <div class="poster-url hidden" id="pLinkRow"><input id="pLink" type="url" inputmode="url" placeholder="Resim linki (görsele basılı tut → linki kopyala)"><button type="button" class="small-btn" id="pLinkGo">Ekle</button></div>

      <h3>Okuma</h3>
      <div class="field"><label for="eCh">Kaldığım chapter</label>
        <div class="stepper"><button type="button" id="eMinus" aria-label="Bir azalt">−</button><input id="eCh" inputmode="decimal" value="${esc(s.chapter)}"><button type="button" id="ePlus" aria-label="Bir artır">+</button></div>
      </div>
      ${manual ? `<div class="field"><label for="eManual">Bu chapterın linki (bu sitede otomatik bulunamıyor)</label><input id="eManual" type="url" inputmode="url" value="${esc(s.url || '')}" autocomplete="off"></div>` : ''}
      <div class="field"><label>Durum</label>
        <div class="seg">${STATUSES.map((st) => `<button type="button" data-status="${st.id}" class="${s.status === st.id ? 'on' : ''}">${st.label}</button>`).join('')}</div>
      </div>
      <div class="field"><label for="eName">Seri adı</label><input id="eName" value="${esc(s.name)}" autocomplete="off"></div>
      <div class="detect" id="ePreview"></div>
      <div class="row-btns"><button class="btn ghost" id="eOpen">Chapterı aç</button><button class="btn primary" id="eSave">Kaydet</button></div>

      <h3>Linki güncelle</h3>
      <p class="hint">Site adres değiştirdiyse ya da seriyi başka sitede okumaya başladıysan: yeni siteden herhangi bir chapter linki yapıştır ve numarasını yaz.</p>
      <div class="field"><input id="nUrl" type="url" inputmode="url" placeholder="https://yeni-site…/chapter-80" autocomplete="off"></div>
      <div class="field"><input id="nCh" inputmode="decimal" placeholder="Bu linkteki chapter no" autocomplete="off"></div>
      <div class="detect hidden" id="nDetect"></div>
      <button class="btn ghost" id="nSave">Yeni linki kaydet</button>

      <button class="btn danger" id="eDelete" style="margin-top:24px">Seriyi sil</button>`, (root) => {
      // --- poster ---
      const refreshPoster = () => { $('#ePosterBox', root).innerHTML = posterHtml(s); render(); };
      const withBusy = async (btn, fn) => {
        const old = btn.innerHTML;
        btn.disabled = true;
        btn.innerHTML = '<span class="spin"></span> Yükleniyor…';
        try { await fn(); } catch (e) { toast(e.message || 'Olmadı'); } finally { btn.disabled = false; btn.innerHTML = old; }
      };
      const savePoster = async (dataUrl) => { await Posters.save(s, dataUrl); persist(); refreshPoster(); toast('Poster eklendi'); };
      $('#pGallery', root).onclick = async () => { const p = await pickImage(); if (p) await savePoster(p); };
      $('#pSite', root).onclick = (e) => withBusy(e.currentTarget, async () => savePoster(await findPosterOnSite(s)));
      $('#pLinkToggle', root).onclick = () => { $('#pLinkRow', root).classList.toggle('hidden'); $('#pLink', root).focus(); };
      $('#pLinkGo', root).onclick = (e) => withBusy(e.currentTarget, async () => {
        const url = $('#pLink', root).value.trim();
        if (!/^https?:\/\//i.test(url)) throw new Error('Geçerli bir resim linki yapıştır');
        await savePoster(await imageFromUrl(url, chapterUrl(s)));
      });
      const rm = $('#pRemove', root);
      if (rm) rm.onclick = async () => { await Posters.remove(s); persist(); refreshPoster(); rm.remove(); toast('Poster kaldırıldı'); };

      // --- reading ---
      let status = s.status;
      const chEl = $('#eCh', root);
      const preview = () => {
        const ch = C.normalizeChapter(chEl.value);
        const box = $('#ePreview', root);
        if (!ch) { box.className = 'detect warn'; box.innerHTML = 'Geçerli bir chapter no yaz (ör. 75 ya da 75.5).'; return; }
        const url = manual ? $('#eManual', root).value.trim() : C.buildUrl(s.template, ch);
        box.className = 'detect';
        box.innerHTML = url ? `Açılacak link: <code>${esc(url)}</code>` : 'Link yok';
      };
      chEl.addEventListener('input', preview);
      if (manual) $('#eManual', root).addEventListener('input', preview);
      $('#eMinus', root).onclick = () => { chEl.value = C.prevChapter(chEl.value) ?? chEl.value; preview(); };
      $('#ePlus', root).onclick = () => { chEl.value = C.nextChapter(chEl.value) ?? chEl.value; preview(); };
      root.querySelectorAll('[data-status]').forEach((b) => (b.onclick = () => {
        status = b.dataset.status;
        root.querySelectorAll('[data-status]').forEach((x) => x.classList.toggle('on', x === b));
      }));
      preview();

      const collect = () => {
        const ch = C.normalizeChapter(chEl.value);
        const name = $('#eName', root).value.trim();
        if (!ch) { toast('Geçerli bir chapter no yaz'); return null; }
        if (!name) { toast('Seri adı boş olamaz'); return null; }
        const patch = { name, chapter: ch, status };
        if (manual) patch.url = $('#eManual', root).value.trim();
        return patch;
      };
      $('#eSave', root).onclick = () => {
        const patch = collect();
        if (!patch) return;
        if (patch.chapter !== s.chapter) bumpId = s.id;
        patchSeries(s.id, patch);
        closeSheet();
      };
      $('#eOpen', root).onclick = () => {
        const patch = collect();
        if (!patch) return;
        patchSeries(s.id, patch);
        closeSheet();
        openUrl(chapterUrl(s));
      };

      const d = wireDetect(root, '#nUrl', '#nCh', '#nDetect');
      $('#nSave', root).onclick = () => {
        const r = d.get();
        if (!r) return toast('Yeni link ve chapter no gerekli');
        patchSeries(s.id, { template: r.template, url: r.url, chapter: r.chapter });
        closeSheet();
        toast(r.template ? 'Link güncellendi' : 'Link kaydedildi (bu sitede otomatik bulunamıyor)');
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
        toast(`${removed.name} silindi`, () => { clearTimeout(t); series.splice(idx, 0, removed); persist(); render(); });
      };
    });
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
      <h2>Siteler</h2>
      <p class="hint">Bir site adres değiştirdiğinde (ör. <code>w56.</code> → <code>w58.</code> ya da <code>.com</code> → <code>.org</code>) buradan bir kerede tüm serilerini taşı. Linklerin geri kalanı aynı kalır.</p>
      ${hosts.length === 0 ? '<p class="hint">Henüz site yok.</p>' : hosts.map((h, i) => `
        <div class="site" data-host="${esc(h)}">
          <div class="site-head">
            <div><div class="name">${esc(C.siteName(h))}</div>${C.siteName(h) !== h ? `<div class="host">${esc(h)}</div>` : ''}</div>
            <span class="count">${groups.get(h).length} seri</span>
            <button class="small-btn" data-toggle="${i}">Adresi değiştir</button>
          </div>
          <div class="change hidden" id="chg${i}">
            <div class="field"><input inputmode="url" placeholder="Yeni adres ya da o siteden bir link" autocomplete="off" data-input="${i}"></div>
            <div class="detect hidden" data-prev="${i}"></div>
            <button class="btn primary" data-apply="${i}">Taşı</button>
          </div>
        </div>`).join('')}
      <button class="btn ghost" data-close>Kapat</button>`, (root) => {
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
          ? `Örnek: <code>${esc(C.replaceOrigin(chapterUrl(sample) || '', origin))}</code>`
          : 'Adres anlaşılmadı. Örnek: <code>w58.blue-lock-manga.com</code>';
      }));
      root.querySelectorAll('[data-apply]').forEach((b) => (b.onclick = () => {
        const i = Number(b.dataset.apply);
        const origin = C.toOrigin($(`[data-input="${i}"]`, root).value);
        if (!origin) return toast('Yeni adresi yaz');
        const list = groups.get(hosts[i]);
        for (const s of list) {
          if (s.template) s.template = { ...s.template, prefix: C.replaceOrigin(s.template.prefix, origin) };
          else if (s.url) s.url = C.replaceOrigin(s.url, origin);
        }
        persist();
        closeSheet();
        render();
        toast(`${list.length} seri ${origin.replace(/^https?:\/\//, '')} adresine taşındı`);
      }));
    });
  }

  function menuSheet() {
    openSheet(`
      <h2>Menü</h2>
      <button class="menu-item" id="mSites"><span class="ic">🌐</span><span><b>Siteler</b><small>Adresi değişen siteyi topluca taşı</small></span></button>
      <button class="menu-item" id="mUpdate"><span class="ic">${update ? '✨' : '🔄'}</span><span><b>${update ? `Yeni sürüm: ${esc(update.tag)}` : 'Güncellemeleri denetle'}</b><small>${update ? 'İndirip kurmak için dokun' : 'Yeni sürüm var mı bak'}</small></span></button>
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
    if (!(isNative && Plugins.App)) { if (manual) toast('Güncelleme telefondaki uygulamada çalışır'); return; }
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
        if (manual) toast(`Güncelsin (${appVersion})`);
      }
    } catch (e) {
      if (manual) toast('Güncelleme kontrol edilemedi: ' + e.message);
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
      bar.innerHTML = `<div class="txt"><b>✨ Yeni sürüm hazır</b>${esc(update.tag)} · listen silinmez</div><button type="button" id="upGo">Güncelle</button>`;
      $('#upGo').onclick = installUpdate;
    } else {
      bar.innerHTML = `<div class="txt"><b>İndiriliyor… %${progress}</b><div class="bar"><i style="width:${progress}%"></i></div></div>`;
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
      if (r.status === 'permission') toast('MangaTracker’a “uygulama yükleme” izni ver, sonra tekrar Güncelle’ye bas');
      showUpdateBar();
    } catch (e) {
      toast(e.message || 'Güncelleme indirilemedi');
      showUpdateBar();
    } finally {
      installing = false;
      if (listener) listener.remove();
    }
  }

  // ---------- events ----------
  $('#list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.closest('[data-id]').dataset.id;
    const s = series.find((x) => x.id === id);
    if (!s) return;
    if (btn.dataset.act === 'open') {
      patchSeries(s.id, {});
      openUrl(chapterUrl(s));
    } else if (btn.dataset.act === 'inc') increment(s);
    else if (btn.dataset.act === 'edit') editSheet(id);
  });
  $('#filters').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (!b || b.dataset.filter === filter) return;
    filter = b.dataset.filter;
    render({ animate: true });
  });
  $('#search').addEventListener('input', (e) => { query = e.target.value; render(); });
  $('#sort').addEventListener('change', (e) => { sort = e.target.value; setPref('sort', sort); render({ animate: true }); });
  $('#viewBtn').onclick = () => { view = view === 'grid' ? 'list' : 'grid'; setPref('view', view); render({ animate: true }); };
  $('#addBtn').onclick = addSheet;
  $('#menuBtn').onclick = menuSheet;
  $('#updBtn').onclick = () => (update ? installUpdate() : checkUpdate(true));
  $('#sheetWrap').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeSheet(); });

  if (isNative && Plugins.App) {
    Plugins.App.addListener('backButton', () => {
      if (sheetOpen()) closeSheet();
      else if (query) { query = ''; $('#search').value = ''; render(); }
      else Plugins.App.exitApp();
    });
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheetOpen()) closeSheet(); });

  // ---------- start: intro animation + data load ----------
  function playIntro() {
    const intro = $('#intro');
    const word = $('#introWord');
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    word.innerHTML = [...'MangaTracker'].map((ch, i) =>
      `<span class="${i >= 5 ? 'hl' : ''}" style="animation-delay:${0.55 + i * 0.045}s">${ch}</span>`).join('');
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
      setTimeout(finish, reduce ? 200 : 1900);
    });
  }

  const loaded = Store.load().then(async (list) => {
    series = list;
    await Promise.all(series.map((s) => Posters.src(s)));
  });
  Promise.all([loaded, playIntro()]).then(() => {
    render({ animate: true });
    if (isNative && Plugins.App) Plugins.App.getInfo().then((i) => { appVersion = 'v' + i.version; }).catch(() => {});
  });
})();
