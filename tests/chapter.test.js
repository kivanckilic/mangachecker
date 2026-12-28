const assert = require('node:assert/strict');
const test = require('node:test');
const C = require('../www/chapter.js');

// [link, its chapter, other chapter, expected link for the other chapter]
const pairs = [
  ["https://vortexscans.org/series/reincarnator's-stream/chapter-74", '74', '75',
    "https://vortexscans.org/series/reincarnator's-stream/chapter-75"],
  ['https://asurascans.com/comics/return-of-the-disaster-class-hero-a2cee785/chapter/131', '131', '130',
    'https://asurascans.com/comics/return-of-the-disaster-class-hero-a2cee785/chapter/130'],
  ['https://witchhatateliermanga.com/manga/witch-hat-atelier-chapter-48/', '48', '47',
    'https://witchhatateliermanga.com/manga/witch-hat-atelier-chapter-47/'],
  ['https://ww6.frieren.online/manga/sousou-no-frieren-chapter-71/', '71', '72',
    'https://ww6.frieren.online/manga/sousou-no-frieren-chapter-72/'],
  ['https://www.swordmastersson.com/manga/swordmasters-youngest-son-chapter-223/', '223', '224',
    'https://www.swordmastersson.com/manga/swordmasters-youngest-son-chapter-224/'],
  ['https://kingofshojo.com/the-legendary-hero-is-an-academy-honors-student-chapter-115/', '115', '116',
    'https://kingofshojo.com/the-legendary-hero-is-an-academy-honors-student-chapter-116/'],
  ['https://kingofshojo.com/magic-academys-genius-blinker-chapter-103/', '103', '104',
    'https://kingofshojo.com/magic-academys-genius-blinker-chapter-104/'],
  ['https://w56.blue-lock-manga.com/manga/blue-lock-chapter-370/', '370', '371',
    'https://w56.blue-lock-manga.com/manga/blue-lock-chapter-371/'],
];

for (const [url, ch, other, expected] of pairs) {
  test(`detects ${C.hostOf(url)} ch ${ch}`, () => {
    const r = C.detect(url, ch);
    assert.equal(r.status, 'ok');
    assert.equal(C.buildUrl(r.template, ch), url);
    assert.equal(C.buildUrl(r.template, other), expected);
  });
}

test('blue lock part link: chapter 371.2 round-trips, 371 drops the part', () => {
  const url = 'https://w58.blue-lock-manga.com/manga/blue-lock-chapter-371-2/';
  const dec = C.detect(url, '371.2');
  assert.equal(dec.status, 'ok');
  assert.equal(C.buildUrl(dec.template, '371.2'), url);
  assert.equal(C.buildUrl(dec.template, '372'), 'https://w58.blue-lock-manga.com/manga/blue-lock-chapter-372/');
  const whole = C.detect(url, '371');
  assert.equal(whole.status, 'ok');
  assert.equal(C.buildUrl(whole.template, '372'), 'https://w58.blue-lock-manga.com/manga/blue-lock-chapter-372/');
});

test('domain number is never taken as the chapter (ww6 / chapter 6)', () => {
  const r = C.detect('https://ww6.frieren.online/manga/sousou-no-frieren-chapter-6/', '6');
  assert.equal(r.status, 'ok');
  assert.equal(C.buildUrl(r.template, '7'), 'https://ww6.frieren.online/manga/sousou-no-frieren-chapter-7/');
});

test('number twice, keyword wins', () => {
  const r = C.detect('https://x.com/manga-45/chapter-45/', '45');
  assert.equal(r.status, 'ok');
  assert.equal(C.buildUrl(r.template, '46'), 'https://x.com/manga-45/chapter-46/');
});

test('number twice, no keyword -> ambiguous', () => {
  const r = C.detect('https://x.com/45/read/45', '45');
  assert.equal(r.status, 'ambiguous');
  assert.equal(r.candidates.length, 2);
});

test('not in link', () => {
  assert.equal(C.detect('https://x.com/read/abc123', '45').status, 'notfound');
});

test('zero padding kept', () => {
  const r = C.detect('https://x.com/s/chapter-009', '9');
  assert.equal(C.buildUrl(r.template, '10'), 'https://x.com/s/chapter-010');
});

test('chapter input parsing', () => {
  assert.equal(C.normalizeChapter('75,5'), '75.5');
  assert.equal(C.normalizeChapter(' 007 '), '7');
  assert.equal(C.normalizeChapter('abc'), null);
  assert.equal(C.nextChapter('75.5'), '76');
  assert.equal(C.prevChapter('75'), '74');
});

test('site change helpers', () => {
  assert.equal(C.toOrigin('w60.blue-lock-manga.com'), 'https://w60.blue-lock-manga.com');
  assert.equal(C.toOrigin('https://w60.blue-lock-manga.com/manga/x/'), 'https://w60.blue-lock-manga.com');
  assert.equal(C.replaceOrigin('https://w56.blue-lock-manga.com/manga/blue-lock-chapter-', 'https://w60.blue-lock-manga.com'),
    'https://w60.blue-lock-manga.com/manga/blue-lock-chapter-');
  assert.equal(C.siteName('w56.blue-lock-manga.com'), 'blue-lock-manga.com');
  assert.equal(C.siteName('www.swordmastersson.com'), 'swordmastersson.com');
});

test('sites with their own page numbers (TCB Scans)', () => {
  const r = C.detect('https://tcbonepiecechapters.com/chapters/7977/one-piece-chapter-1180', '1180');
  assert.equal(C.isIndexed(r.template), true);
  assert.equal(C.isIndexed(C.detect('https://x.com/manga/one-piece-chapter-1180/', '1180').template), false);
  assert.equal(C.isIndexed(C.detect('https://x.com/title/123/chapter-5', '5').template), false);
  assert.equal(C.listPath('<a href="/mangas/5/one-piece">View All Chapters</a>'), '/mangas/5/one-piece');
  const ix = C.parseIndex(`<a href="/chapters/7978/one-piece-chapter-1181" class="x"></a>
    <a href="/chapters/7977/one-piece-chapter-1180"></a>
    <a href="/chapters/7389/one-piece-chapter-1086-review-1688718749"></a>
    <a href="/chapters/8008/black-clover-chapter-391.5"></a>
    <a href="/chapters/43/bleach-chapter-686-5-review-1687770229"></a>
    <a href="/chapters/7723/black-clover-chapter-370and371"></a>`);
  assert.equal(ix['1181'], '/chapters/7978/one-piece-chapter-1181');
  assert.equal(ix['1086'], '/chapters/7389/one-piece-chapter-1086-review-1688718749');
  assert.ok(ix['391.5'] && ix['686.5'] && ix['370'] && ix['370'] === ix['371']);
  assert.equal(ix['1179'], undefined);
});
