// Full-screen transitions drawn over the whole app: a portal that swallows the
// screen when a chapter opens, a sheet of flame that sweeps between pages, and
// a shock wave for +1. Without WebGL2 every call simply runs its callback.
(function () {
  'use strict';
  const FRAG = `#version 300 es
precision highp float;
uniform vec2 V,C; uniform float p,T,fade,rad; uniform int mode; uniform vec3 col; in vec2 q; out vec4 o;
float h(vec2 p){vec3 a=fract(vec3(p.xyx)*.1031);a+=dot(a,a.yzx+33.33);return fract((a.x+a.y)*a.z);}
float n(vec2 x){vec2 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fb(vec2 x){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*n(x);x=mat2(.8,-.6,.6,.8)*x*2.03+7.1;a*=.5;}return s;}
void main(){
  vec2 u=(q*V-C)/V.y; float r=length(u),an=atan(u.y,u.x); vec2 d=vec2(cos(an),sin(an));
  vec3 hot=mix(col,vec3(1),.72),deep=col*.05+vec3(.012,.008,.025); vec3 c=vec3(0); float a=0.;
  if(mode==0){ // portal
    float k=r/rad; float sw=an+2.6/(k+.35)-T*3.6; vec2 s=vec2(cos(sw),sin(sw));
    float w=fb(s*1.7+k*2.6-T*.7),w2=fb(s*4.2+k*5.-T*1.6); float rr=k+(w-.47)*.55;
    a=smoothstep(1.02,.95,rr);
    vec3 ins=mix(deep,col*.85,smoothstep(.42,.75,w)*smoothstep(.05,.8,k)); ins+=hot*pow(w2*1.35,6.)*1.2*smoothstep(.0,.5,k); ins+=hot*exp(-k*k*(60.-46.*p))*(.5+p);
    c=ins*a; float ring=exp(-abs(rr-1.)*11.); c+=(col*1.5+hot*pow(ring,4.)*1.4)*ring;
    c+=col*exp(-max(rr-1.,0.)*3.2)*.5*(1.-a); a=max(a,ring*.7);
    float ray=pow(n(vec2(an*17.,T*3.)),9.)*smoothstep(1.,1.4,k)*exp(-(k-1.)*1.1); c+=hot*ray*1.5;
    for(int i=0;i<4;i++){float f=float(i),b=f*1.7+floor(T*9.+f)*2.4; vec2 e=vec2(cos(b),sin(b)); float x=dot(u,e)/rad,y=dot(u,vec2(-e.y,e.x))/rad; float z=abs(y-(fb(vec2(x*4.+f*9.,floor(T*18.)))-.47)*.9*max(x-.8,0.)); c+=hot*exp(-z*60.)*smoothstep(.85,1.,x)*smoothstep(2.1,1.2,x)*1.3;}
  } else if(mode==1){ // flame sweep, from the bottom corner up
    float s=(q.x*.32+(1.-q.y))/1.32; vec2 g=vec2(q.x*V.x/V.y*5.,q.y*3.4+T*2.4); float w=fb(g+fb(g*.7)*1.4); float t=pow(1.-abs(2.*n(vec2(q.x*V.x/V.y*9.+w,q.y*2.+T*3.))-1.),2.);
    float e=s-(w-.47)*.34-t*.07; float f=p*3.-.25-e,l=e-(p*3.-1.75);
    a=smoothstep(0.,.012,f)*smoothstep(0.,.012,l); float ed=min(f,l);
    c=(mix(deep,col*.55,smoothstep(.48,.8,fb(vec2(q.x*9.,q.y*2.5+T*2.))))+col*1.5*exp(-ed*9.)+hot*exp(-ed*34.)*1.3)*a;
    c+=col*exp(-max(-ed,0.)*13.)*.55*(1.-a);
    vec2 sp=vec2(q.x*V.x/V.y*26.,q.y*26.+T*16.); vec2 si=floor(sp); c+=hot*step(.955,h(si))*exp(-dot(fract(sp)-.5,fract(sp)-.5)*38.)*exp(-max(-ed,0.)*5.);
  } else { // power up
    float x=p*1.15,w=fb(d*3.+T); float rr=r-(w-.47)*.07*p; float ring=exp(-abs(rr-x)*(34.-18.*p)); float out1=1.-p;
    c=(col*1.4+hot*pow(ring,3.))*ring*out1*1.5; float x2=max(p-.13,0.)*.85; c+=col*exp(-abs(rr-x2)*46.)*out1*.9;
    float ray=pow(n(vec2(an*13.,3.))*.6+n(vec2(an*37.,7.))*.5,7.); c+=hot*ray*2.6*smoothstep(x+.05,x-.35,r)*smoothstep(.07,.2,r)*out1*out1;
    c+=col*exp(-r*5.)*out1*.9; a=0.;
  }
  c=min(c,vec3(1.)); o=vec4(c,clamp(a,0.,1.))*fade;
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
    job = { mode, x: o.x ?? window.innerWidth / 2, y: o.y ?? window.innerHeight / 2, col: o.color || [1, 0.35, 0.45], mid, met: false, t0: 0, dur: [1150, 900, 900][mode], at: [0.62, 0.535, 0][mode] };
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
    // Portal: opens, holds for a breath, then rushes at you.
    const open = Math.min(1, p / 0.3), rush = Math.min(1, Math.max(0, (p - 0.28) / 0.34));
    const rad = 0.001 + 0.17 * (1 - Math.pow(1 - open, 3)) + 2.6 * rush * rush * rush;
    gl.uniform2f(U.V, W, H); gl.uniform2f(U.C, j.x * k, j.y * k); gl.uniform1f(U.p, p); gl.uniform1f(U.T, (now - j.t0) / 1000 + 3);
    gl.uniform1f(U.rad, rad); gl.uniform1f(U.fade, j.mode === 0 ? Math.min(1, (1 - p) / 0.3) : 1); gl.uniform1i(U.mode, j.mode); gl.uniform3fv(U.col, j.col);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    raf = requestAnimationFrame(frame);
    if (p >= j.at) reach(j);
  }
  window.Rift = { init, portal: (o) => play(0, o), sweep: (o) => play(1, o), burst: (o) => play(2, o), get ready() { return !!gl; } };
})();
