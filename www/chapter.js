// Chapter link logic: learn a URL template from one chapter link + its number,
// then build the link for any other chapter number.
(function (root) {
  'use strict';

  // Words that usually sit right before the chapter number in a link.
  const KEYWORD_BEFORE = /(chapter|chap|ch|bolum|bölüm|episode|ep|capitulo|cap)[-_/. ]*$/i;

  // "75" | "75.5" | "75,5" | "75-5"  ->  { int: "75", frac: "5" | null }
  function parseChapter(input) {
    if (input == null) return null;
    const s = String(input).trim().replace(',', '.');
    const m = /^0*(\d+)(?:[.\-](\d+))?$/.exec(s);
    if (!m) return null;
    return { int: m[1] === '' ? '0' : String(Number(m[1])), frac: m[2] || null };
  }

  function formatChapter(ch) {
    return ch.frac ? ch.int + '.' + ch.frac : ch.int;
  }

  function normalizeChapter(input) {
    const ch = parseChapter(input);
    return ch ? formatChapter(ch) : null;
  }

  // Next whole chapter: 75 -> 76, 75.5 -> 76
  function nextChapter(input) {
    const ch = parseChapter(input);
    if (!ch) return null;
    return String(Number(ch.int) + 1);
  }

  function prevChapter(input) {
    const ch = parseChapter(input);
    if (!ch) return null;
    if (ch.frac) return ch.int;
    return String(Math.max(0, Number(ch.int) - 1));
  }

  function splitUrl(url) {
    // Returns index where the path starts (after scheme://host[:port]).
    const m = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i.exec(url);
    return m ? m[0].length : 0;
  }

  // Find every place in the link where the chapter number appears.
  function findCandidates(url, chInput) {
    const ch = parseChapter(chInput);
    if (!ch || !url) return [];
    const pathStart = splitUrl(url);
    const out = [];
    const re = /\d+/g;
    let m;
    while ((m = re.exec(url))) {
      const start = m.index;
      if (start < pathStart) continue; // never inside the domain (w56., ww6. ...)
      const digits = m[0];
      if (String(Number(digits)) !== ch.int) continue;
      let end = start + digits.length;
      const after = url.slice(end);
      let sep = null;
      let partLen = 0;

      if (ch.frac) {
        const fm = /^([.\-_])(\d+)(?!\d)/.exec(after);
        if (!fm || fm[2] !== ch.frac) continue;
        sep = fm[1];
        end += fm[0].length;
      } else {
        // "chapter-371-2/" when the user typed 371: the "-2" is a part number, not the template.
        const pm = /^[.\-_]\d{1,2}(?=$|[/?#])/.exec(after);
        if (pm) partLen = pm[0].length;
        // A decimal that belongs to the number itself, like "12.5" for chapter 12: skip.
        if (!pm && /^\.\d/.test(after)) continue;
      }

      const before = url.slice(pathStart, start);
      out.push({
        start,
        end,
        partLen,
        digits,
        sep,
        keyword: KEYWORD_BEFORE.test(before),
      });
    }
    return out;
  }

  function guessSep(prefix, sep) {
    if (sep) return sep;
    const last = prefix.slice(-1);
    return last === '-' || last === '_' ? '-' : '.';
  }

  function makeTemplate(url, cand, chInput) {
    const ch = parseChapter(chInput);
    const prefix = url.slice(0, cand.start);
    const intDigits = cand.digits;
    const pad = intDigits.length > ch.int.length ? intDigits.length : 0;
    return {
      prefix,
      suffix: url.slice(cand.end + cand.partLen),
      pad,
      sep: guessSep(prefix, cand.sep),
    };
  }

  // Main entry: { status: 'ok' | 'ambiguous' | 'notfound' | 'invalid', template?, candidates? }
  function detect(url, chInput) {
    url = (url || '').trim();
    if (!/^https?:\/\/[^/]+/i.test(url) || !parseChapter(chInput)) {
      return { status: 'invalid' };
    }
    const cands = findCandidates(url, chInput);
    if (cands.length === 0) return { status: 'notfound' };

    const withKw = cands.filter((c) => c.keyword);
    let pick = null;
    if (withKw.length >= 1) pick = withKw[withKw.length - 1];
    else if (cands.length === 1) pick = cands[0];

    const all = cands.map((c) => ({ ...c, template: makeTemplate(url, c, chInput) }));
    if (pick) {
      return { status: 'ok', template: makeTemplate(url, pick, chInput), candidates: all };
    }
    return { status: 'ambiguous', candidates: all, template: all[all.length - 1].template };
  }

  function buildUrl(template, chInput) {
    const ch = parseChapter(chInput);
    if (!template || !ch) return null;
    let n = ch.int;
    if (template.pad && n.length < template.pad) n = n.padStart(template.pad, '0');
    if (ch.frac) n += (template.sep || '.') + ch.frac;
    return template.prefix + n + template.suffix;
  }

  // "https://w56.blue-lock-manga.com/..." -> "w56.blue-lock-manga.com"
  function hostOf(url) {
    const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#:]+)/i.exec(url || '');
    return m ? m[1].toLowerCase() : '';
  }

  // Strip rotating prefixes like www., w56., ww6. to show the site's real name.
  function siteName(host) {
    return (host || '').replace(/^(www\d*|ww\d+|w\d+|m)\./i, '');
  }

  // Replace scheme+host of a URL with a new origin ("https://w58.site.com").
  function replaceOrigin(url, newOrigin) {
    const i = splitUrl(url);
    return newOrigin.replace(/\/+$/, '') + url.slice(i);
  }

  // Accepts "w58.site.com", "https://w58.site.com/anything" -> "https://w58.site.com"
  function toOrigin(input) {
    let s = (input || '').trim();
    if (!s) return null;
    if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
    const m = /^(https?:\/\/[^/?#\s]+)/i.exec(s);
    if (!m || !/\./.test(m[1])) return null;
    return m[1].toLowerCase();
  }

  // Some sites (TCB Scans) number every page themselves: /chapters/7977/one-piece-chapter-1180.
  // Only that id decides which page opens, so the link has to come from the site's own list.
  const isIndexed = (template) => !!template && /\/chapters\/\d+\/[^/?#]+-chapter-$/i.test(template.prefix);

  // The series page a chapter page links back to: "/mangas/5/one-piece"
  function listPath(html) {
    const m = /href=["'](?:https?:\/\/[^/"']+)?(\/mangas\/\d+\/[^"'?#]+)["']/i.exec(html || '');
    return m ? m[1] : null;
  }

  // Every chapter on a series page: { "1180": "/chapters/7977/one-piece-chapter-1180", ... }
  function parseIndex(html) {
    const out = {};
    const re = /href=["'](?:https?:\/\/[^/"']+)?(\/chapters\/\d+\/[^"'?#]*?-chapter-0*(\d+)(?:and0*(\d+)|[.-](\d{1,2}))?(?:-review-\d+)?)["']/gi;
    let m;
    while ((m = re.exec(html || ''))) {
      const names = m[3] ? [m[2], m[3]] : [m[4] ? m[2] + '.' + m[4] : m[2]];
      for (const n of names) if (!out[n]) out[n] = m[1];
    }
    return out;
  }

  const api = {
    isIndexed,
    listPath,
    parseIndex,
    parseChapter,
    normalizeChapter,
    nextChapter,
    prevChapter,
    detect,
    buildUrl,
    hostOf,
    siteName,
    replaceOrigin,
    toOrigin,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ChapterLink = api;
})(typeof window !== 'undefined' ? window : globalThis);
