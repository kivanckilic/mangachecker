// Quiet full-screen transitions: a dark veil with one thin neon edge. It opens as
// a circle when a chapter opens, glides across between pages, and +1 sends out a
// single soft ring. Without WebGL2 every call simply runs its callback.
(function () {
  'use strict';
  const FRAG = `#version 300 es
precision highp float;
uniform vec2 V,C; uniform float p,T,fade,rad; uniform int mode; uniform vec3 col; in vec2 q; out vec4 o;
void main(){
  vec2 u=(q*V-C)/V.y; float r=length(u); vec3 c=vec3(0),deep=vec3(.045,.035,.065)+col*.035; float a=0.,e;
  vec3 line=mix(col,vec3(1),.35);
  if(mode==2){ e=r-p*.62; c=line*(exp(-abs(e)*150.)*.55+exp(-abs(e)*22.)*.13)*(1.-p)*(1.-p); }
  else {
    float f; // distance inside the veil, in screen heights
    if(mode==0)f=rad-r;
    else { float bend=.10*sin(q.x*3.14159); float y=1.-q.y; float up=rad*1.25-.0-(y-bend+.10),lo=(y-bend+.10)-(rad-1.)*1.25; f=min(up,lo); }
    a=smoothstep(-.001,.002,f); c=deep*a+line*(exp(-abs(f)*230.)*.7+exp(-abs(f)*26.)*.16);
  }
  o=vec4(c,a)*fade;
}`;
  let cv, gl = null, U, job = null, raf = 0;
  function init(canvas) {
    cv = canvas;
    gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl) return;
    const mk = (k, s) => { const o = gl.createShader(k); gl.shaderSource(o, s); gl.compileShader(o); return o; };
    const p = gl.createProgram(), f = mk(gl.FRAGMENT_SHADER, FRAG);
    gl.attachShader(p, mk(gl.VERTEX_SHADER, '#version 300 es\nout vec2 q;void main(){q=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(q*2.-1.,0,1);q.y=1.-q.y;}'));
    gl.attachShader(p, f); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.warn(gl.getShaderInfoLog(f)); gl = null; return; }
    gl.useProgram(p); gl.bindVertexArray(gl.createVertexArray());
    U = {}; ['V', 'C', 'p', 'T', 'fade', 'rad', 'mode', 'col'].forEach((n) => (U[n] = gl.getUniformLocation(p, n)));
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); gl = null; settle(); });
  }
  // The screen is covered now (or the show was cut short): run the callback exactly once.
  const reach = (j) => { if (!j.met) { j.met = true; j.mid(); } };
  function settle() { const j = job; job = null; cv.style.display = 'none'; if (j) reach(j); }
  function play(mode, o) {
    if (job) settle();
    const mid = o.mid || (() => {});
    if (!gl) return mid();
    job = { mode, x: o.x ?? window.innerWidth / 2, y: o.y ?? window.innerHeight / 2, col: o.color || [1, 0.35, 0.45], mid, met: false, t0: 0, dur: [900, 820, 850][mode], at: [0.6, 0.5, 0][mode] };
    // A covered page must never wait for a frame that does not come (app in the background).
    const j = job; setTimeout(() => reach(j), j.dur * j.at + 260); setTimeout(() => { if (job === j) settle(); }, j.dur + 900);
    cv.style.display = 'block';
    if (!raf) raf = requestAnimationFrame(frame);
  }
  function frame(now) {
    raf = 0;
    const j = job;
    if (!j || !gl) return;
    if (!j.t0) j.t0 = now;
    const p = (now - j.t0) / j.dur;
    if (p >= 1) return settle();
    const k = Math.min(1.25, window.devicePixelRatio || 1) * 0.8, W = Math.round(window.innerWidth * k), H = Math.round(window.innerHeight * k);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    gl.viewport(0, 0, W, H);
    const ease = (x) => { x = Math.min(1, Math.max(0, x)); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
    // Sweep: 0 to 1 covers the page, 1 to 2 uncovers it.
    const rad = j.mode === 0 ? ease(p / 0.6) * 1.35 - 0.02 : ease(p / 0.48) + ease((p - 0.52) / 0.48);
    gl.uniform2f(U.V, W, H); gl.uniform2f(U.C, j.x * k, j.y * k); gl.uniform1f(U.p, p); gl.uniform1f(U.T, (now - j.t0) / 1000 + 3);
    gl.uniform1f(U.rad, rad); gl.uniform1f(U.fade, j.mode === 0 ? Math.min(1, (1 - p) / 0.3) : 1); gl.uniform1i(U.mode, j.mode); gl.uniform3fv(U.col, j.col);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    raf = requestAnimationFrame(frame);
    if (p >= j.at) reach(j);
  }
  window.Rift = { init, portal: (o) => play(0, o), sweep: (o) => play(1, o), burst: (o) => play(2, o), get ready() { return !!gl; } };
})();
