// Foregrounds painted stroke by stroke over the rendered scenes.
// Everything is laid out on a 1000 x 2000 page and scaled to the canvas.
function paint(name, canvas, mapOnly) {
  const g = canvas.getContext('2d'); g.save(); g.scale(canvas.width / 1000, canvas.height / 2000); g.lineCap = g.lineJoin = 'round';
  let seed = 7 + name.length * 131 + name.charCodeAt(0);
  const R = (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); };
  const G = () => (R() + R() + R() + R() - 2) * 0.95;
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * Math.min(1, Math.max(0, t)));
  const css = (c, a = 1) => `rgba(${c.map((v) => Math.round(v)).join(',')},${a})`;

  // --- blossom: soft dabs from shadow to light, then single petals on top
  function cluster(x, y, r, lx, ly, pal, n = 220, dab = 0.16) {
    const pts = []; for (let i = 0; i < n; i++) { const a = R(0, 6.283), d = Math.sqrt(R()) * r; const px = Math.cos(a) * d * 1.18, py = Math.sin(a) * d * 0.82; pts.push([px, py, (px * lx + py * ly) / r + R(-0.5, 0.5)]); }
    pts.sort((a, b) => a[2] - b[2]);
    for (const [px, py, l] of pts) {
      const c = l < 0 ? mix(pal[0], pal[1], l + 1) : mix(pal[1], pal[2], l * 1.15);
      g.fillStyle = css(c, 0.86); const s = r * dab * R(0.45, 1.15);
      g.beginPath(); g.ellipse(x + px, y + py, s, s * R(0.5, 0.85), R(0, 3.14), 0, 6.29); g.fill();
    }
  }
  function flower(x, y, r, c, c2) {
    const rot = R(0, 6.28), sq = R(0.55, 1); g.save(); g.translate(x, y); g.rotate(R(0, 6.28)); g.scale(1, sq); g.rotate(rot);
    for (let i = 0; i < 5; i++) {
      g.rotate(1.2566); const gr = g.createLinearGradient(0, 0, 0, -r); gr.addColorStop(0, css(c2)); gr.addColorStop(0.45, css(c)); gr.addColorStop(1, css(mix(c, [255, 255, 255], 0.35)));
      g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.bezierCurveTo(-r * 0.62, -r * 0.35, -r * 0.42, -r * 1.05, -r * 0.09, -r); g.lineTo(0, -r * 0.86); g.lineTo(r * 0.09, -r); g.bezierCurveTo(r * 0.42, -r * 1.05, r * 0.62, -r * 0.35, 0, 0); g.fill();
    }
    g.fillStyle = css([190, 60, 90]); g.beginPath(); g.arc(0, 0, r * 0.11, 0, 6.3); g.fill();
    g.strokeStyle = css([255, 220, 190], 0.9); g.lineWidth = r * 0.035; for (let i = 0; i < 9; i++) { const a = i * 0.7, d = r * R(0.25, 0.42); g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * d, Math.sin(a) * d); g.stroke(); }
    g.restore();
  }
  function limb(x, y, a, len, w, depth, tips, dark, rim, lx) {
    const n = 7; let px = x, py = y;
    for (let i = 0; i < n; i++) {
      a += R(-0.16, 0.16); const nx = px + Math.cos(a) * len / n, ny = py + Math.sin(a) * len / n, ww = w * (1 - 0.45 * i / n);
      g.strokeStyle = css(dark); g.lineWidth = ww; g.beginPath(); g.moveTo(px, py); g.lineTo(nx, ny); g.stroke();
      if (ww > 2.5) { g.strokeStyle = css(rim, 0.75); g.lineWidth = Math.max(0.8, ww * 0.13); const o = ww * 0.36 * Math.sign(lx); g.beginPath(); g.moveTo(px + o * Math.abs(Math.sin(a)), py - Math.abs(o * Math.cos(a))); g.lineTo(nx + o * Math.abs(Math.sin(a)), ny - Math.abs(o * Math.cos(a))); g.stroke(); }
      px = nx; py = ny; if (depth < 3 && i > 2) tips.push([px, py, depth]);
    }
    if (depth <= 0) { tips.push([px, py, 0]); return; }
    const k = depth > 2 ? 3 : 2; for (let i = 0; i < k; i++) limb(px, py, a + (i - (k - 1) / 2) * R(0.55, 0.95) + R(-0.15, 0.15), len * R(0.62, 0.82), w * 0.56, depth - 1, tips, dark, rim, lx);
  }

  // --- a person seen from behind, coat and hair in the wind. h = height, dir = wind side
  function figure(x, y, h, o) {
    const d = o.dir || 1, k = h / 100; g.save(); g.translate(x, y); g.scale(k * d, k);
    const body = () => {
      g.beginPath(); // legs and boots
      g.moveTo(-7, -46); g.lineTo(-8.4, -4); g.quadraticCurveTo(-9.6, 0, -11, 0.3); g.lineTo(-3.6, 0.3); g.lineTo(-2.2, -30); g.lineTo(0.8, -30); g.lineTo(3.2, 0.3); g.lineTo(10, 0.3); g.quadraticCurveTo(8.6, -1.6, 8, -4); g.lineTo(7, -46); g.closePath(); g.fill();
      g.beginPath(); // coat, flaring with the wind
      g.moveTo(-3, -82.5); g.bezierCurveTo(-8, -81.5, -11.2, -80, -12, -76); g.lineTo(-13.6, -52); g.quadraticCurveTo(-13.6, -48, -11.6, -47.5); g.lineTo(-10.6, -57);
      if (o.coat !== false) { g.bezierCurveTo(-11, -44, -13, -30, -12.4, -18); g.quadraticCurveTo(-7, -14.5, -1, -17); g.quadraticCurveTo(6, -12, 13, -16); g.quadraticCurveTo(20, -13.5, 29, -21); g.bezierCurveTo(20, -31, 13, -44, 10.4, -57); } else { g.lineTo(-9.4, -42); g.lineTo(9.4, -42); g.lineTo(9.8, -57); }
      g.lineTo(11.8, -47.5); g.quadraticCurveTo(13.8, -48, 13.6, -52); g.lineTo(12, -76); g.bezierCurveTo(11.2, -80, 8, -81.5, 3, -82.5); g.closePath(); g.fill();
      g.beginPath(); g.ellipse(0, -90, 6.1, 7.2, 0, 0, 6.3); g.fill(); g.fillRect(-2.4, -85, 4.8, 5);
      g.beginPath(); // messy hair
      const hair = o.long
        ? [[-7, -88], [-8.6, -95], [-4, -99.5], [2, -100], [7.4, -96.5], [9, -91], [15, -84], [25, -80], [16, -78.5], [28, -70], [14, -73], [19, -63], [8, -72], [5, -66], [0, -73], [-5, -68], [-7.4, -78]]
        : [[-7.2, -86], [-9.6, -89], [-7.6, -91], [-10, -96], [-6, -96.6], [-6.4, -101], [-1.6, -99], [1, -103], [3.6, -99.4], [8.6, -101.5], [7.8, -97], [12.4, -96], [8.8, -92], [11.6, -88.6], [7.2, -87], [7, -83], [3.4, -85], [0, -81.6], [-3.4, -84.6], [-6.4, -82.4]];
      hair.forEach(([a, b], i) => { const [c, e] = hair[(i + 1) % hair.length]; if (!i) g.moveTo((a + c) / 2, (b + e) / 2); else g.quadraticCurveTo(a, b, (a + c) / 2 + (o.long ? 0 : (a - c) * 0.18), (b + e) / 2); }); g.closePath(); g.fill();
    };
    if (o.sword) { g.save(); g.fillStyle = css(o.dark); g.translate(-13, -50); g.rotate(0.24); g.fillRect(-0.9, -9, 1.8, 9); g.fillRect(-4.4, -0.8, 8.8, 1.8); g.beginPath(); g.moveTo(-1.5, 1); g.lineTo(1.5, 1); g.lineTo(1.1, 45); g.lineTo(0, 49); g.lineTo(-1.1, 45); g.closePath(); g.fill(); g.strokeStyle = css(o.rim, 0.95); g.lineWidth = 0.6; g.beginPath(); g.moveTo(1.2, 2); g.lineTo(0.9, 45); g.stroke(); g.restore(); }
    if (o.scarf) { g.fillStyle = css(mix(o.dark, o.scarf, 0.8)); g.beginPath(); g.moveTo(-5.5, -84); g.quadraticCurveTo(0, -78, 5.5, -84); g.bezierCurveTo(16, -87, 24, -78, 40, -87); g.bezierCurveTo(33, -78, 26, -74, 15, -78); g.bezierCurveTo(20, -74, 26, -70, 35, -72); g.bezierCurveTo(24, -66, 12, -72, 5, -78.4); g.quadraticCurveTo(0, -75, -5.5, -79); g.closePath(); g.fill(); }
    // rim light: the shape drawn once bright and once dark, slightly shifted
    const s = o.light * d; g.save(); g.fillStyle = css(o.rim); g.translate(s * 0.85, -0.55); body(); g.restore();
    const gr = g.createLinearGradient(0, -100, 0, 0); gr.addColorStop(0, css(o.dark)); gr.addColorStop(1, css(mix(o.dark, o.rim, 0.10))); g.fillStyle = gr; body();
    if (o.scarf) { g.fillStyle = css(o.scarf); g.beginPath(); g.moveTo(-6, -84.5); g.quadraticCurveTo(0, -79.5, 6, -84.5); g.lineTo(6.4, -80.5); g.quadraticCurveTo(0, -75.5, -6.4, -80.5); g.closePath(); g.fill(); }
    g.restore();
  }

  function grass(top, y0, y1, n, far, near, tip, wind, hMax = 90) {
    for (let i = 0; i < n; i++) {
      const t = Math.pow(i / n, 0.8), x = R(-30, 1030), y = top(x) + (y1 - y0) * t, h = (8 + hMax * t * t) * R(0.5, 1.25), lean = wind * h * R(0.25, 0.8);
      const gust = 0.5 + 0.5 * Math.sin(x * 0.011 + y * 0.02) , c = mix(mix(far, near, t * 1.15), tip, R() < 0.35 ? gust * (1 - t * 0.55) * 0.8 : 0.03);
      g.strokeStyle = css(c, 0.92); g.lineWidth = 0.9 + 3.6 * t * R(0.5, 1); g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + lean * 0.2, y - h * 0.65, x + lean, y - h); g.stroke();
    }
  }
  function birds(x, y, n, s, c) { g.strokeStyle = c; for (let i = 0; i < n; i++) { const bx = x + G() * 150, by = y + G() * 60, k = s * R(0.6, 1.2), f = R(0.2, 0.75); g.lineWidth = k * 0.17; g.beginPath(); g.moveTo(bx - k, by - k * f); g.quadraticCurveTo(bx - k * 0.35, by - k * f * 0.9, bx, by); g.quadraticCurveTo(bx + k * 0.35, by - k * f * 0.9, bx + k, by - k * f * 0.8); g.stroke(); } }
  function rock(pts, dark, rim) { g.fillStyle = css(dark); g.beginPath(); pts.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b))); g.lineTo(1100, 2100); g.lineTo(-100, 2100); g.closePath(); g.fill(); g.strokeStyle = css(rim, 0.85); g.lineWidth = 3.2; g.beginPath(); pts.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b))); g.stroke();
    for (let i = 0; i < 700; i++) { const a = R(-20, 1020); let b = 2000; for (let j = 0; j < pts.length - 1; j++) if (a >= pts[j][0] && a < pts[j + 1][0]) b = pts[j][1] + (pts[j + 1][1] - pts[j][1]) * (a - pts[j][0]) / (pts[j + 1][0] - pts[j][0]); const t = Math.pow(R(), 1.6), y = b + 6 + t * (2000 - b); g.strokeStyle = css(mix(dark, rim, R(0.02, 0.22) * (1 - t)), 0.8); g.lineWidth = R(2, 9); g.beginPath(); g.moveTo(a, y); g.lineTo(a + R(10, 44), y + R(-14, 20)); g.stroke(); } }

  if (name === 'sunset') {
    birds(720, 620, 9, 15, 'rgba(50,16,52,.85)');
  } else if (name === 'moon') {
    rock([[-60, 1660], [70, 1640], [150, 1600], [260, 1592], [372, 1604], [430, 1650], [520, 1700], [600, 1790], [700, 1850], [830, 1960], [900, 2040], [1080, 2080]], [9, 9, 30], [176, 168, 238]);
    figure(262, 1597, 235, { dir: 1, light: 1, dark: [10, 9, 32], rim: [224, 214, 255], scarf: [168, 44, 78] });
  } else if (name === 'city') {
    // rooftop edge with a rail
    g.fillStyle = 'rgb(14,11,34)'; g.fillRect(-10, 1822, 1020, 200); g.fillStyle = 'rgba(255,150,120,.75)'; g.fillRect(-10, 1819, 1020, 3.5);
    g.strokeStyle = 'rgb(17,13,38)'; g.lineWidth = 10; for (const y of [1660, 1715, 1768]) { g.beginPath(); g.moveTo(-10, y); g.lineTo(1010, y); g.stroke(); } g.lineWidth = 13; for (let x = 60; x < 1000; x += 176) { g.beginPath(); g.moveTo(x, 1652); g.lineTo(x, 1826); g.stroke(); }
    g.strokeStyle = 'rgba(255,158,128,.8)'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(-10, 1655); g.lineTo(1010, 1655); g.stroke();
    figure(690, 1836, 330, { dir: -1, light: 1, long: true, dark: [15, 11, 34], rim: [255, 176, 146] });
  } else if (name === 'gate') {
    rock([[-60, 1770], [60, 1752], [180, 1764], [290, 1722], [420, 1700], [560, 1692], [680, 1706], [760, 1748], [880, 1764], [1080, 1800]], [9, 6, 26], [236, 110, 176]);
    figure(500, 1700, 330, { dir: 1, light: -1, sword: true, dark: [10, 7, 28], rim: [255, 150, 200] });
  } else if (name === 'dawn') {
    const tips = [], dark = [44, 22, 46], rim = [255, 190, 170];
    limb(1060, 60, 2.62, 330, 34, 3, tips, dark, rim, -1); limb(1050, 330, 2.95, 210, 20, 2, tips, dark, rim, -1);
    const pal = [[120, 46, 104], [232, 120, 160], [255, 214, 220]];
    tips.forEach(([x, y, d]) => { if (R() < 0.62) cluster(x + G() * 16, y + G() * 14, R(26, 50), -0.8, -0.5, pal, 60, 0.2); });
    tips.forEach(([x, y]) => { for (let i = 0; i < 4; i++) flower(x + G() * 44, y + G() * 36, R(13, 23), mix([246, 150, 180], [255, 214, 222], R()), [214, 78, 122]); });
    birds(300, 700, 6, 12, 'rgba(70,40,90,.75)');
    // a rowing boat on the still water, with its reflection
    const boat = (flip, alpha) => { g.save(); g.globalAlpha = alpha; g.translate(330, 1500); g.scale(1, flip);
      g.fillStyle = 'rgb(48,28,58)'; g.beginPath(); g.moveTo(-105, -26); g.quadraticCurveTo(0, -4, 112, -32); g.quadraticCurveTo(84, 10, 40, 12); g.lineTo(-52, 12); g.quadraticCurveTo(-88, 8, -105, -26); g.fill();
      g.strokeStyle = 'rgba(255,196,170,.9)'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(-105, -26); g.quadraticCurveTo(0, -4, 112, -32); g.stroke();
      g.strokeStyle = 'rgb(48,28,58)'; g.lineWidth = 4; g.beginPath(); g.moveTo(22, -46); g.lineTo(98, 14); g.stroke();
      g.fillStyle = 'rgb(44,25,56)'; g.beginPath(); g.moveTo(-22, -10); g.quadraticCurveTo(-28, -58, -6, -64); g.quadraticCurveTo(16, -62, 18, -12); g.fill(); g.beginPath(); g.ellipse(-2, -76, 12, 14, 0, 0, 6.3); g.fill();
      g.fillStyle = 'rgb(214,150,104)'; g.beginPath(); g.moveTo(-34, -78); g.quadraticCurveTo(-2, -108, 32, -80); g.quadraticCurveTo(-2, -88, -34, -78); g.fill(); g.restore(); };
    boat(-0.8, 0.28); boat(1, 1);
    g.strokeStyle = 'rgba(255,224,206,.55)'; for (const [x, y, w] of [[330, 1514, 250], [360, 1528, 330], [300, 1546, 220]]) { g.lineWidth = 2; g.beginPath(); g.moveTo(x - w / 2, y); g.quadraticCurveTo(x, y + 7, x + w / 2, y); g.stroke(); }
  } else if (name === 'meadow') {
    const hill = (x) => 1520 - 150 * Math.exp(-Math.pow((x - 720) / 330, 2)) + 26 * Math.sin(x * 0.006);
    const gr = g.createLinearGradient(0, 1370, 0, 2000); gr.addColorStop(0, 'rgb(150,84,128)'); gr.addColorStop(0.35, 'rgb(74,44,104)'); gr.addColorStop(1, 'rgb(20,14,46)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(-10, 2010); for (let x = -10; x <= 1010; x += 10) g.lineTo(x, hill(x)); g.lineTo(1010, 2010); g.fill();
    // tree
    const tips = [], dark = [46, 22, 52], rim = [255, 176, 140];
    limb(770, 1392, -1.62, 235, 44, 4, tips, dark, rim, 1);
    const pal = [[104, 38, 104], [226, 104, 152], [255, 214, 206]];
    const sorted = tips.sort((a, b) => b[1] - a[1]);
    sorted.forEach(([x, y]) => { if (R() < 0.75) cluster(x + G() * 26, y + G() * 20, R(34, 66), 0.55, -0.8, pal, 90, 0.15); });
    sorted.forEach(([x, y]) => { for (let i = 0; i < 26; i++) { g.fillStyle = css(mix([238, 130, 168], [255, 236, 226], R()), 0.95); g.beginPath(); g.ellipse(x + G() * 74, y + G() * 58, R(2.5, 5.5), R(1.6, 3.4), R(0, 3), 0, 6.3); g.fill(); } });
    grass(hill, 1500, 2030, 9500, [206, 120, 140], [24, 16, 52], [255, 196, 150], -1);
    figure(520, 1462, 150, { dir: -1, light: 1, long: true, dark: [34, 18, 50], rim: [255, 206, 170], scarf: [206, 58, 84] });
    figure(596, 1452, 164, { dir: -1, light: 1, coat: false, dark: [34, 18, 50], rim: [255, 206, 170] });
    grass((x) => hill(x) + 60, 1560, 2060, 4200, [150, 84, 128], [18, 12, 44], [255, 186, 150], -1, 120);
    // flowers in the grass
    for (let i = 0; i < 420; i++) { const x = R(0, 1000), t = Math.pow(R(), 0.7), y = hill(x) + 30 + t * 430, r = 2 + 9 * t * t; g.fillStyle = css(mix([255, 150, 170], [255, 236, 214], R()), 0.85 - t * 0.25); g.beginPath(); g.ellipse(x, y, r, r * 0.7, R(0, 3), 0, 6.3); g.fill(); }
  }
  // loose petals crossing the picture
  if (!mapOnly && (name === 'meadow' || name === 'dawn' || name === 'sunset')) for (let i = 0; i < 70; i++) { const s = Math.pow(R(), 3) * 13 + 3; g.fillStyle = css(mix([240, 130, 165], [255, 226, 226], R()), 0.85); g.save(); g.translate(R(0, 1000), R(200, 1750)); g.rotate(R(0, 6)); g.beginPath(); g.ellipse(0, 0, s, s * R(0.25, 0.65), 0, 0, 6.3); g.fill(); g.restore(); }
  g.restore();
}
