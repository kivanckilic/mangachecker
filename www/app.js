(function () {
  'use strict';
  const C = window.ChapterLink;
  const Cap = window.Capacitor;
  const Plugins = (Cap && Cap.Plugins) || {};
  const isNative = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());

  const STORE_KEY = 'series_v1';
  const STATUSES = [
    { id: 'reading', label: 'Okuyorum' },
    { id: 'onhold', label: 'Beklemede' },
    { id: 'completed', label: 'Bitti' },
    { id: 'dropped', label: 'Bıraktım' },
  ];
  const statusLabel = (id) => (STATUSES.find((s) => s.id === id) || STATUSES[0]).label;

  let series = [];
  let filter = 'all';
  let query = '';
  let sort = 'updated';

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
  try { localStorage.setItem('sort', localStorage.getItem('sort') || 'updated'); sort = localStorage.getItem('sort'); } catch (_) {}

  // ---------- helpers ----------
  const $ = (sel, el = document) => el.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  function chapterUrl(s, ch = s.chapter) {
    if (s.template) return C.buildUrl(s.template, ch);
    return s.url || null;
  }
  function hostOfSeries(s) {
    return C.hostOf(s.template ? s.template.prefix : s.url);
  }

  async function openUrl(url) {
    if (!url) return toast('Bu seri için link yok');
    try {
      if (isNative && Plugins.AppLauncher) {
        await Plugins.AppLauncher.openUrl({ url });
        return;
      }
    } catch (e) {
      console.warn('AppLauncher failed', e);
    }
    window.open(url, '_blank', 'noopener');
  }

  // ---------- toast ----------
  let toastTimer = null;
  function toast(msg, undo) {
    const el = $('#toast');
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
    let list = series.filter((s) => (filter === 'all' || s.status === filter) &&
      (!q || s.name.toLocaleLowerCase('tr').includes(q) || hostOfSeries(s).includes(q)));
    if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name, 'tr'));
    else list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return list;
  }

  function renderFilters() {
    const counts = { all: series.length };
    STATUSES.forEach((st) => (counts[st.id] = series.filter((s) => s.status === st.id).length));
    const items = [{ id: 'all', label: 'Tümü' }, ...STATUSES];
    $('#filters').innerHTML = items
      .map((it) => `<button class="chip ${filter === it.id ? 'on' : ''}" data-filter="${it.id}">${it.label}<b>${counts[it.id]}</b></button>`)
      .join('');
  }

  function render() {
    renderFilters();
    $('#sort').value = sort;
    const list = visible();
    $('#list').innerHTML = list.map((s) => `
      <article class="card" data-id="${s.id}">
        <button class="card-main" data-act="open" aria-label="${esc(s.name)} chapter ${esc(s.chapter)} aç">
          <span class="title">${esc(s.name)}</span>
          <span class="meta">
            <span>${esc(C.siteName(hostOfSeries(s)) || 'link yok')}</span>
            <span class="badge ${s.status}">${statusLabel(s.status)}</span>
            ${s.template ? '' : '<span class="badge manual">link elle</span>'}
          </span>
        </button>
        <div class="card-side">
          <div class="ch"><small>Chapter</small><b>${esc(s.chapter)}</b></div>
          <button class="inc" data-act="inc" aria-label="Sonraki chapter">+1</button>
          <button class="more" data-act="edit" aria-label="Düzenle">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>
          </button>
        </div>
      </article>`).join('');

    const empty = $('#empty');
    if (series.length === 0) {
      empty.innerHTML = '<b>Henüz seri yok</b>Sağ alttaki + ile okuduğun bir chapterın linkini, numarasını ve serinin adını ekle.';
      empty.classList.remove('hidden');
    } else if (list.length === 0) {
      empty.innerHTML = 'Bu filtrede seri yok.';
      empty.classList.remove('hidden');
    } else empty.classList.add('hidden');
  }

  function update(id, patch, { touch = true } = {}) {
    const s = series.find((x) => x.id === id);
    if (!s) return;
    Object.assign(s, patch, touch ? { updatedAt: Date.now() } : {});
    persist();
    render();
  }

  function increment(s) {
    const before = { chapter: s.chapter, updatedAt: s.updatedAt };
    const next = C.nextChapter(s.chapter);
    update(s.id, { chapter: next });
    const note = s.template ? '' : ' · linki düzenle’den güncelle';
    toast(`${s.name}: chapter ${next}${note}`, () => update(s.id, before, { touch: false }));
  }

  // ---------- sheet ----------
  const sheetStack = [];
  function openSheet(html, onMount) {
    $('#sheet').innerHTML = '<div class="grab"></div>' + html;
    $('#sheetWrap').classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    sheetStack.length = 0;
    sheetStack.push(true);
    if (onMount) onMount($('#sheet'));
  }
  function closeSheet() {
    $('#sheetWrap').classList.add('hidden');
    $('#sheet').innerHTML = '';
    document.body.style.overflow = '';
    sheetStack.length = 0;
  }
  const sheetOpen = () => !$('#sheetWrap').classList.contains('hidden');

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
        box.innerHTML = `<div class="t">Chapter numarası linkte yok</div>Bu sitede link otomatik bulunamaz. Seri yine eklenir, chapter değişince yeni linki düzenle ekranından yapıştırırsın.`;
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
      const t = result.template;
      box.classList.add('ok');
      box.innerHTML = `<div class="t">✓ Link anlaşıldı</div>Sonraki chapter: <code>${esc(C.buildUrl(t, C.nextChapter(ch)))}</code>`;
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

  function addSheet() {
    openSheet(`
      <h2>Yeni seri</h2>
      <div class="field"><label for="fName">Seri adı</label><input id="fName" autocomplete="off" placeholder="ör. Solo Leveling"></div>
      <div class="field"><label for="fUrl">Bir chapterın linki</label><input id="fUrl" type="url" inputmode="url" autocomplete="off" placeholder="https://…/chapter-74"></div>
      <div class="field"><label for="fCh">Bu linkteki chapter no</label><input id="fCh" inputmode="decimal" autocomplete="off" placeholder="74"></div>
      <div class="detect hidden" id="fDetect"></div>
      <button class="btn primary" id="fSave">Ekle</button>
      <button class="btn ghost" data-close>Vazgeç</button>`, (root) => {
      const d = wireDetect(root, '#fUrl', '#fCh', '#fDetect');
      const urlInput = $('#fUrl', root);
      // Pasting a link fills the chapter number when it is obvious.
      urlInput.addEventListener('input', () => {
        const chEl = $('#fCh', root);
        if (chEl.value) return;
        const m = /(?:chapter|chap|ch|bolum|bölüm|episode|ep)[-_/. ]*(\d+(?:[.-]\d{1,2})?)(?=$|[/?#])/i.exec(urlInput.value);
        if (m) { chEl.value = m[1].replace('-', '.'); d.run(); }
      });
      $('#fSave', root).onclick = () => {
        const name = $('#fName', root).value.trim();
        const r = d.get();
        if (!name) return toast('Seri adını yaz');
        if (!r) return toast('Link ve chapter no gerekli');
        const now = Date.now();
        series.push({ id: uid(), name, chapter: r.chapter, template: r.template, url: r.url, status: 'reading', createdAt: now, updatedAt: now });
        persist();
        if (filter !== 'all' && filter !== 'reading') filter = 'all';
        closeSheet();
        render();
        toast(`${name} eklendi`);
      };
      setTimeout(() => $('#fName', root).focus(), 150);
    });
  }

  function editSheet(id) {
    const s = series.find((x) => x.id === id);
    if (!s) return;
    const manual = !s.template;
    openSheet(`
      <h2>${esc(s.name)}</h2>
      <div class="field"><label for="eName">Seri adı</label><input id="eName" value="${esc(s.name)}" autocomplete="off"></div>
      <div class="field"><label for="eCh">Kaldığım chapter</label>
        <div class="stepper"><button type="button" id="eMinus" aria-label="Bir azalt">−</button><input id="eCh" inputmode="decimal" value="${esc(s.chapter)}"><button type="button" id="ePlus" aria-label="Bir artır">+</button></div>
      </div>
      ${manual ? `<div class="field"><label for="eManual">Bu chapterın linki (bu sitede otomatik bulunamıyor)</label><input id="eManual" type="url" inputmode="url" value="${esc(s.url || '')}" autocomplete="off"></div>` : ''}
      <div class="field"><label>Durum</label>
        <div class="seg">${STATUSES.map((st) => `<button type="button" data-status="${st.id}" class="${s.status === st.id ? 'on' : ''}">${st.label}</button>`).join('')}</div>
      </div>
      <div class="detect" id="ePreview"></div>
      <div class="row-btns"><button class="btn ghost" id="eOpen">Chapterı aç</button><button class="btn primary" id="eSave">Kaydet</button></div>

      <h3>Linki güncelle</h3>
      <p class="hint">Site adres değiştirdiyse ya da seriyi başka sitede okumaya başladıysan: yeni siteden herhangi bir chapter linki yapıştır ve numarasını yaz.</p>
      <div class="field"><input id="nUrl" type="url" inputmode="url" placeholder="https://yeni-site…/chapter-80" autocomplete="off"></div>
      <div class="field"><input id="nCh" inputmode="decimal" placeholder="Bu linkteki chapter no" autocomplete="off"></div>
      <div class="detect hidden" id="nDetect"></div>
      <button class="btn ghost" id="nSave">Yeni linki kaydet</button>

      <button class="btn danger" id="eDelete" style="margin-top:22px">Seriyi sil</button>`, (root) => {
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
        update(s.id, patch);
        closeSheet();
      };
      $('#eOpen', root).onclick = () => {
        const patch = collect();
        if (!patch) return;
        update(s.id, patch);
        closeSheet();
        openUrl(chapterUrl(series.find((x) => x.id === id)));
      };

      const d = wireDetect(root, '#nUrl', '#nCh', '#nDetect');
      $('#nSave', root).onclick = () => {
        const r = d.get();
        if (!r) return toast('Yeni link ve chapter no gerekli');
        update(s.id, { template: r.template, url: r.url, chapter: r.chapter });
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
        toast(`${removed.name} silindi`, () => { series.splice(idx, 0, removed); persist(); render(); });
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
        const host = hosts[Number(i)];
        const origin = C.toOrigin(inp.value);
        const prev = $(`[data-prev="${i}"]`, root);
        prev.classList.remove('hidden');
        const sample = groups.get(host)[0];
        prev.className = 'detect' + (origin ? ' ok' : ' warn');
        prev.innerHTML = origin
          ? `Örnek: <code>${esc(C.replaceOrigin(chapterUrl(sample) || '', origin))}</code>`
          : 'Adres anlaşılmadı. Örnek: <code>w58.blue-lock-manga.com</code>';
      }));
      root.querySelectorAll('[data-apply]').forEach((b) => (b.onclick = () => {
        const i = Number(b.dataset.apply);
        const host = hosts[i];
        const origin = C.toOrigin($(`[data-input="${i}"]`, root).value);
        if (!origin) return toast('Yeni adresi yaz');
        const list = groups.get(host);
        for (const s of list) {
          if (s.template) s.template = { ...s.template, prefix: C.replaceOrigin(s.template.prefix, origin) };
          else if (s.url) s.url = C.replaceOrigin(s.url, origin);
        }
        persist();
        closeSheet();
        render();
        toast(`${list.length} seri ${C.toOrigin(origin).replace(/^https?:\/\//, '')} adresine taşındı`);
      }));
    });
  }

  // ---------- events ----------
  $('#list').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const id = btn.closest('.card').dataset.id;
    const s = series.find((x) => x.id === id);
    if (!s) return;
    if (btn.dataset.act === 'open') {
      update(s.id, {}, { touch: true });
      openUrl(chapterUrl(s));
    } else if (btn.dataset.act === 'inc') increment(s);
    else if (btn.dataset.act === 'edit') editSheet(id);
  });
  $('#filters').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    filter = b.dataset.filter;
    render();
  });
  $('#search').addEventListener('input', (e) => { query = e.target.value; render(); });
  $('#sort').addEventListener('change', (e) => {
    sort = e.target.value;
    try { localStorage.setItem('sort', sort); } catch (_) {}
    render();
  });
  $('#addBtn').onclick = addSheet;
  $('#sitesBtn').onclick = sitesSheet;
  $('#sheetWrap').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeSheet(); });

  if (isNative && Plugins.App) {
    Plugins.App.addListener('backButton', () => {
      if (sheetOpen()) closeSheet();
      else if (query) { query = ''; $('#search').value = ''; render(); }
      else Plugins.App.exitApp();
    });
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheetOpen()) closeSheet(); });

  // ---------- start ----------
  Store.load().then((list) => {
    series = list;
    render();
  });
})();
