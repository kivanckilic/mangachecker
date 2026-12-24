// Colours and camera of every scene; changing these needs no shader rebuild.
// zenith, middle, horizon, sun (+ strength), sun direction, cloud lit / body / shadow, fog, water,
// k: [fog, stars, cloud threshold, cloud base, cloud top, camera height, pitch, focal, seed]
const LOOKS = [
  { name: 'sunset', zen: 0x16184f, mid: 0xb03f82, hor: 0xff9a55, sun: [0xffd9a0, 3.2], dir: [-.13, .075, 1], lit: 0xffd2a1, body: 0xf0718a, shade: 0x4b2f78, fog: 0xff9a72, water: 0x1a1440, k: [.010, .45, .33, 1.1, 9.5, .42, .17, .82, 3], expo: .52 },
  { name: 'moon', zen: 0x050a2a, mid: 0x182560, hor: 0x7a4f9a, sun: [0xffe6cf, 1.5], dir: [.03, .42, 1], lit: 0xa99fe6, body: 0x4a4aa6, shade: 0x10123c, fog: 0x5a4585, water: 0x0a0d2a, k: [.006, 1, .20, -6.6, -2.7, 0, .10, .80, 11], expo: .46 },
  { name: 'city', zen: 0x10123f, mid: 0x6a3a86, hor: 0xff8f70, sun: [0xffc09a, 2.2], dir: [.34, .05, 1], lit: 0xffb7a0, body: 0xb0558f, shade: 0x2b2362, fog: 0xc9668a, water: 0x0f1236, k: [.011, .9, .42, 1.5, 7.0, .5, .15, .86, 21], expo: .7 },
  { name: 'gate', zen: 0x070a26, mid: 0x1f1a55, hor: 0x9a3f6c, sun: [0xffa8a8, 1.2], dir: [.02, .52, 1], lit: 0xffa8b4, body: 0x6a3f96, shade: 0x11103a, fog: 0x553066, water: 0x0c0a24, k: [.016, .35, .36, 2.6, 6.5, .5, .16, .80, 31], expo: .7 },
  { name: 'dawn', zen: 0x2b3c86, mid: 0xc77fae, hor: 0xffa98c, sun: [0xffdcae, 2.8], dir: [-.42, .12, 1], lit: 0xffe0c0, body: 0xf39aa8, shade: 0x6a5aa0, fog: 0xf7ae9c, water: 0x24305f, k: [.004, .12, .56, 2.4, 5.4, .38, .13, .86, 41], expo: .6 },
  { name: 'meadow', zen: 0x14206a, mid: 0x6f56b5, hor: 0xff9f86, sun: [0xffdcae, 3], dir: [.30, .10, 1], lit: 0xffe3c4, body: 0xf08aa0, shade: 0x4a3f92, fog: 0xf29a94, water: 0x24305f, k: [.010, .7, .30, .9, 10.5, .3, .24, .80, 53], expo: .6 },
  // aura.glsl: zen dark, mid sky, hor glow, sun light, lit flame core, body flame, shade flame edge
  { name: 'monarch', zen: 0x07061c, mid: 0x1d1a55, hor: 0x3a2a8c, sun: [0xcfd6ff, 1], dir: [0, .4, 1], lit: 0xbfd2ff, body: 0x5a3dff, shade: 0x2a0f7a, fog: 0, water: 0, k: [0, 0, 0, 0, 0, 0, 0, 0, 3], expo: .85 },
  { name: 'eclipse', zen: 0x0d0410, mid: 0x4a0f22, hor: 0xa3262a, sun: [0xffd9b8, 1.3], dir: [0, .4, 1], lit: 0xffc9a0, body: 0xff3a2c, shade: 0x6a0a1e, fog: 0, water: 0, k: [0, 0, 0, 0, 0, 0, 0, 0, 7], expo: .62 },
  { name: 'ascend', zen: 0x081426, mid: 0x1c4a66, hor: 0x2f7a86, sun: [0xfff0c4, 1.3], dir: [0, .4, 1], lit: 0xfff2c0, body: 0xffb02e, shade: 0x5a3a2a, fog: 0, water: 0, k: [0, 0, 0, 0, 0, 0, 0, 0, 5], expo: .8 },
];
const lin = (h, m = 1) => [16, 8, 0].map((b) => Math.pow(((h >> b) & 255) / 255, 2.2) * m);
function setLook(gl, u, l) {
  const P = [lin(l.zen), lin(l.mid), lin(l.hor), lin(l.sun[0], l.sun[1]), l.dir, lin(l.lit), lin(l.body), lin(l.shade), lin(l.fog), lin(l.water), [0, 0, 0]].flat();
  gl.uniform3fv(u('P'), P); gl.uniform1fv(u('F'), [...l.k, 0]); gl.uniform1f(u('EXPO'), l.expo);
}

// Covers for series without a poster: [scene, changes, top of the crop (0-1), mirrored, hue turn]
const COVERS = [
  [0, { k: [.010, .45, .33, 1.1, 9.5, .42, .17, .82, 8] }, .28],
  [0, { zen: 0x060d30, mid: 0x223c8c, hor: 0x8db6ee, sun: [0xdbe8ff, 1.7], lit: 0xc6d8ff, body: 0x5f7fce, shade: 0x141c4e, fog: 0x6f97d8, water: 0x070e2c, k: [.010, 1, .33, 1.1, 9.5, .42, .17, .82, 14] }, .26, true],
  [1, { k: [.006, 1, .20, -6.6, -2.7, 0, .10, .80, 17] }, .08],
  [1, { zen: 0x12040f, mid: 0x3f0f28, hor: 0xb03a3e, sun: [0xff8064, 1.7], lit: 0xe8887c, body: 0x7c2c48, shade: 0x220a24, fog: 0x7a2438, k: [.006, 1, .22, -6.6, -2.7, 0, .10, .80, 29] }, .10, true],
  [2, { k: [.011, .9, .42, 1.5, 7, .5, .15, .86, 27] }, .22],
  [2, { zen: 0x04102c, mid: 0x174a78, hor: 0xffa078, lit: 0xffcdb4, body: 0x5f7bb0, shade: 0x10244e, fog: 0x4f7ea4, water: 0x061428, k: [.011, 1, .40, 1.5, 7, .5, .15, .86, 34] }, .30, true],
  [3, { k: [.016, .35, .36, 2.6, 6.5, .5, .16, .80, 36] }, .22],
  [3, { k: [.016, .35, .36, 2.6, 6.5, .5, .16, .80, 44] }, .20, true, 48],
  [3, { k: [.016, .35, .36, 2.6, 6.5, .5, .16, .80, 47] }, .24, false, -62],
  [4, {}, .06],
  [4, { zen: 0x070d34, mid: 0x3a3f92, hor: 0xf08aa8, sun: [0xffc9b4, 1.5], lit: 0xffc4cc, body: 0x9a6ab4, shade: 0x262662, fog: 0x9a74b4, water: 0x0c1234, k: [.004, 1, .52, 2.4, 5.4, .38, .13, .86, 61] }, .10, true],
  [5, {}, .30],
  [5, { zen: 0x2a1450, mid: 0xc24a72, hor: 0xffb068, sun: [0xffd08a, 3], lit: 0xffd9a8, body: 0xf0705e, shade: 0x6a2a68, fog: 0xff9a68, k: [.010, .5, .34, .9, 10.5, .3, .24, .80, 71] }, .32, true],
  [6, { k: [0, 0, 0, 0, 0, 0, 0, 0, 12] }, .22],
  [6, { zen: 0x03120f, mid: 0x0c3a34, hor: 0x146a55, lit: 0xd0ffe6, body: 0x12d98a, shade: 0x064a3e, k: [0, 0, 0, 0, 0, 0, 0, 0, 19] }, .22, true],
  [7, {}, .12],
  [7, { zen: 0x060818, mid: 0x18225c, hor: 0x5a3aa0, sun: [0xe4ecff, 1.3], lit: 0xd8e2ff, body: 0x5a7bff, shade: 0x1a1560, k: [0, 0, 0, 0, 0, 0, 0, 0, 15] }, .12, true],
  [8, {}, .16],
  [8, { zen: 0x140a2a, mid: 0x4a2470, hor: 0x8a3a8c, sun: [0xffe0f0, 1.3], lit: 0xffd8ee, body: 0xff4fa0, shade: 0x4a1450, k: [0, 0, 0, 0, 0, 0, 0, 0, 9] }, .16, true],
];
