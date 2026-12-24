// The living backdrop. Each scene is a painting plus a small map of its depth,
// water and clouds; the shader uses the map to let clouds drift, water ripple,
// stars flicker and near things move more than far ones when the phone leans.
(function () {
  'use strict';
  const SCENES = [
    { id: 'dawn', label: 'Dawn', air: 'petal' },
    { id: 'meadow', label: 'Meadow', air: 'petal' },
    { id: 'sunset', label: 'Sunset', air: 'petal' },
    { id: 'city', label: 'City', air: 'petal' },
    { id: 'moon', label: 'Moon', air: 'mote' },
    { id: 'gate', label: 'Gate', air: 'ember', swirl: [0.508, 0.243, 0.105] }, // centre x, y and radius (of the height)
    { id: 'eclipse', label: 'Eclipse', air: 'mote' },
    { id: 'ascend', label: 'Ascend', air: 'gold' },
  ];
  const byHour = (h) => (h >= 5 && h < 10 ? 'dawn' : h >= 10 && h < 16 ? 'meadow' : h >= 16 && h < 20 ? 'sunset' : h >= 20 && h < 23 ? 'city' : 'moon');
  const FRAG = `#version 300 es
precision highp float;
uniform sampler2D A, B, MA, MB; uniform vec2 V; uniform float t, mixv, scroll; uniform vec2 lean; uniform vec3 swA, swB, tint; in vec2 q; out vec4 o;
float h(vec2 p){vec3 a=fract(vec3(p.xyx)*.1031);a+=dot(a,a.yzx+33.33);return fract((a.x+a.y)*a.z);}
float n(vec2 x){vec2 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
vec3 scene(sampler2D T,sampler2D M,vec3 sw){
  // cover fit for a 1:2 painting, slightly enlarged so edges never show
  vec2 s=V.x/V.y>.5?vec2(1.,V.y/V.x*.5):vec2(V.x/V.y*2.,1.); vec2 u=(q-.5)*s*.93+.5;
  float d=texture(M,u).r; u+=lean*(.25+d)*.022; u.y+=scroll*(.3+d*1.2)*.05;
  vec3 m=texture(M,u).rgb;
  float w=m.g*smoothstep(.35,.9,m.r+.25);
  u.x+=w*(sin(u.y*260.+t*1.7+n(u*vec2(14.,60.)+t*.35)*7.)*.0022)*(.5+m.r*1.6);
  u.y+=w*(n(u*vec2(24.,130.)+vec2(t*.25,-t*.8))-.5)*.0042*(.5+m.r*1.6);
  vec3 c;
  vec2 g=(u-sw.xy)*vec2(.5,1.); float r=length(g)/max(sw.z,.001);
  if(sw.z>0.&&r<1.35){ // the gate keeps turning
    float k=smoothstep(1.35,.75,r)*1.5/(.35+r); float a=fract(t*.05),b=fract(t*.05+.5); vec3 cc=vec3(0);
    for(int i=0;i<2;i++){float p=i==0?a:b;float an=(p-.5)*k;mat2 R=mat2(cos(an),-sin(an),sin(an),cos(an));cc+=texture(T,sw.xy+R*g*vec2(1.)/vec2(.5,1.)).rgb*(1.-abs(p*2.-1.));}
    c=cc;
  } else {
    // clouds: two copies sliding along the wind, faded into each other
    float a=fract(t*.021),b=fract(t*.021+.5); vec2 f=vec2(.030,.004)*m.b*(1.+.6*n(u*5.));
    c=mix(texture(T,u-f*(b-.5)).rgb,texture(T,u-f*(a-.5)).rgb,1.-abs(a*2.-1.));
  }
  float l=dot(c,vec3(.3,.59,.11)),bl=dot(textureLod(T,u,3.5).rgb,vec3(.3,.59,.11));
  float sky=1.-smoothstep(.02,.06,m.r+m.g); float star=smoothstep(.05,.2,l-bl)*sky*(1.-m.b);
  c*=1.+star*(.35+.55*sin(t*2.6+h(floor(u*vec2(75.,150.)))*40.));
  c+=c*c*w*smoothstep(.62,.95,n(u*vec2(90.,420.)+vec2(0.,t*1.9)))*1.1; // glitter
  c+=c*(.05*sin(t*.5))*smoothstep(.55,1.,bl); // breathing light
  return c;
}
void main(){
  vec3 c=scene(A,MA,swA); if(mixv<1.)c=mix(scene(B,MB,swB),c,smoothstep(0.,1.,mixv));
  c=mix(c,c*tint*1.7,.22);
  o=vec4(c,1.);
}`;
  const tex = new Map();
  let gl = null, U = null, cur = null, prev = null, t0 = 0, mixAt = 0, last = 0, clock = 0, live = false, dirty = true;
  const lean = [0, 0]; let scroll = 0; const tint = [0.6, 0.6, 0.6], tintTo = [0.6, 0.6, 0.6];
  const neon = [1, 0.35, 0.45];
  let cv, still, res = 0.85, slow = 0.033, seen = 0;

  function init(canvas, img) {
    cv = canvas; still = img;
    gl = cv.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'low-power' });
    if (!gl) return;
    const mk = (k, s) => { const o = gl.createShader(k); gl.shaderSource(o, s); gl.compileShader(o); return o; };
    const p = gl.createProgram();
    gl.attachShader(p, mk(gl.VERTEX_SHADER, '#version 300 es\nout vec2 q;void main(){q=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(q*2.-1.,0,1);q.y=1.-q.y;}'));
    const f = mk(gl.FRAGMENT_SHADER, FRAG);
    gl.attachShader(p, f); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.warn(gl.getShaderInfoLog(f)); gl = null; return; }
    gl.useProgram(p); gl.bindVertexArray(gl.createVertexArray());
    U = (n) => gl.getUniformLocation(p, n);
    const names = {}; const loc = U; U = (n) => (n in names ? names[n] : (names[n] = loc(n)));
    ['A', 'B', 'MA', 'MB'].forEach((n, i) => gl.uniform1i(U(n), i));
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); gl = null; cv.style.opacity = 0; });
  }
  const load = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  async function textures(id) {
    if (tex.has(id)) return tex.get(id);
    const [a, m] = await Promise.all([load(`art/${id}.webp`), load(`art/${id}-map.webp`)]);
    if (!gl) return null;
    const up = (im, mip) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, im);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); if (mip) gl.generateMipmap(gl.TEXTURE_2D);
      return t;
    };
    gl.activeTexture(gl.TEXTURE0);
    const r = [up(a, true), up(m, false)];
    tex.set(id, r);
    return r;
  }
  async function show(id) {
    if (id === cur) return;
    still.src = `art/${id}.webp`;
    if (!gl) { cur = id; return; }
    const was = cur; cur = id;
    try { await textures(id); } catch (e) { console.warn(e); return; }
    if (cur !== id) return;
    prev = was && tex.has(was) ? was : null;
    mixAt = performance.now();
    // Keep only the two scenes on screen in video memory.
    for (const [k, v] of tex) if (k !== cur && k !== prev) { v.forEach((x) => gl.deleteTexture(x)); tex.delete(k); }
    dirty = true;
    cv.style.opacity = 1;
    kick();
  }
  let raf = 0;
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
  const sw = (id) => (SCENES.find((s) => s.id === id) || {}).swirl || [0, 0, 0];
  function frame(now) {
    raf = 0;
    if (!gl || !cur || !tex.has(cur)) return;
    const mixing = prev && now - mixAt < 1800;
    if (live || mixing) kick();
    if (!dirty && now - last < 31) return; // about 30 frames a second is plenty for clouds
    const dt = Math.min(100, now - (last || now)) / 1000; last = now; dirty = false;
    if (live) clock += dt;
    // A phone that cannot keep up gets a softer picture instead of a stuttering one.
    if (live && !mixing && dt < 0.1) { slow += (dt - slow) * 0.05; if (++seen > 60 && slow > 0.052 && res > 0.5) { res *= 0.75; seen = 0; slow = 0.033; } }
    const k = Math.min(1.5, window.devicePixelRatio || 1) * res, W = Math.round(window.innerWidth * k), H = Math.round(window.innerHeight * k);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    gl.viewport(0, 0, W, H);
    for (let i = 0; i < 3; i++) tint[i] += (tintTo[i] - tint[i]) * (live ? 0.06 : 1);
    const bind = (u, t) => { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, t); };
    const a = tex.get(cur), b = tex.get(prev) || a;
    bind(0, a[0]); bind(1, b[0]); bind(2, a[1]); bind(3, b[1]);
    gl.uniform2f(U('V'), W, H); gl.uniform1f(U('t'), clock + 20); gl.uniform1f(U('mixv'), prev ? Math.min(1, (now - mixAt) / 1700) : 1);
    gl.uniform1f(U('scroll'), scroll); gl.uniform2f(U('lean'), lean[0], lean[1]);
    gl.uniform3fv(U('swA'), sw(cur)); gl.uniform3fv(U('swB'), sw(prev)); gl.uniform3fv(U('tint'), tint);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  // From the cover in front: its average shifts the hue of the scene, its most vivid colour lights the neon.
  const tiny = document.createElement('canvas'); tiny.width = tiny.height = 12;
  async function grade(src) {
    try {
      const im = await load(src), x = tiny.getContext('2d', { willReadFrequently: true });
      x.drawImage(im, 0, 0, 12, 12);
      const d = x.getImageData(0, 0, 12, 12).data, s = [0, 0, 0], v = [0, 0, 0]; let vw = 1e-6;
      for (let i = 0; i < d.length; i += 4) {
        const hi = Math.max(d[i], d[i + 1], d[i + 2]), lo = Math.min(d[i], d[i + 1], d[i + 2]), w = Math.pow((hi - lo) / 255, 2) * (hi / 255) + 1e-5;
        vw += w;
        for (let c = 0; c < 3; c++) { s[c] += d[i + c]; v[c] += d[i + c] * w; }
      }
      const m = Math.max(1, (s[0] + s[1] + s[2]) / 3);
      for (let c = 0; c < 3; c++) tintTo[c] = 0.6 * Math.min(1.6, Math.max(0.5, s[c] / m));
      const a = v.map((c) => c / vw), hi = Math.max(...a, 1), lo = Math.min(...a);
      if (hi - lo > 14) for (let c = 0; c < 3; c++) neon[c] = 0.10 + 0.90 * Math.pow((a[c] - lo) / (hi - lo), 1.15);
      else [1, 0.35, 0.45].forEach((c, i) => (neon[i] = c)); // black and white cover
      document.documentElement.style.setProperty('--neon', neon.map((c) => Math.round(c * 255)).join(' '));
      dirty = true; kick();
    } catch (_) {}
  }
  window.Backdrop = {
    SCENES, byHour, init, show, grade,
    get current() { return cur; },
    get color() { return neon.slice(); },
    setLive(on) { live = on; dirty = true; kick(); },
    setLean(x, y) { lean[0] = x; lean[1] = y; if (!live) { dirty = true; kick(); } },
    setScroll(v) { scroll = v; if (!live) { dirty = true; kick(); } },
  };
})();
