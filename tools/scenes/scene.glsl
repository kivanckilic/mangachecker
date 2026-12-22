precision highp float; precision highp int;
uniform vec2 R; flat in vec2 O; uniform int MODE; uniform float EXPO; out vec4 outc;
#define PI 3.14159265
float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float h31(vec3 p){p=fract(p*.1031);p+=dot(p,p.zyx+31.32);return fract((p.x+p.y)*p.z);}
vec3 h33(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.xxy+p.yxx)*p.zyx);}
float n2(vec2 x){vec2 i=floor(x),f=fract(x);f=f*f*f*(f*(f*6.-15.)+10.);
 return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*f*(f*(f*6.-15.)+10.);vec2 e=vec2(0,1);
 return mix(mix(mix(h31(i),h31(i+e.yxx),f.x),mix(h31(i+e.xyx),h31(i+e.yyx),f.x),f.y),
            mix(mix(h31(i+e.xxy),h31(i+e.yxy),f.x),mix(h31(i+e.xyy),h31(i+e.yyy),f.x),f.y),f.z);}
const mat2 M2=mat2(.8,-.6,.6,.8);
float fbm2(vec2 p,int o){float a=.5,s=0.;for(int i=0;i<o;i++){s+=a*n2(p);p=M2*p*2.03+7.1;a*=.5;}return s;}
float fbm3(vec3 p,int o){float a=.5,s=0.;for(int i=0;i<o;i++){s+=a*n3(p);p.xz=M2*p.xz;p=p*2.03+3.7;a*=.5;}return s;}
float worley(vec3 p){vec3 i=floor(p),f=fract(p);float d=1.;
 for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){vec3 g=vec3(x,y,z);vec3 r=g+h33(i+g)-f;d=min(d,dot(r,r));}
 return sqrt(d);}
vec3 rgb(int h){return pow(vec3((h>>16)&255,(h>>8)&255,h&255)/255.,vec3(2.2));}

// ------------------------------------------------------------------ look
struct Look{vec3 zen,mid,hor,sun,sunD,cLit,cMid,cSh,fog;float fogK,stars,cov,B,T,camY,pitch,foc;vec3 water;float seed;};
Look L;
uniform vec3 P[11]; uniform float F[10];
void setup(){L=Look(P[0],P[1],P[2],P[3],normalize(P[4]),P[5],P[6],P[7],P[8],F[0],F[1],F[2],F[3],F[4],F[5],F[6],F[7],P[9],F[8]);}

// ------------------------------------------------------------------ clouds
float cdens(vec3 p,bool fine){
 float h=(p.y-L.B)/(L.T-L.B); if(h<0.||h>1.)return 0.;
 vec2 q=p.xz*.13+L.seed;
 float c=fbm2(q,3);
#if SCENE==1
 float H=.12+.95*smoothstep(L.cov,L.cov+.34,fbm2(p.xz*.30+L.seed,4));
#else
 float H=smoothstep(L.cov,L.cov+.30,c);
 if(H<=0.)return 0.;
#endif
#if SCENE==2||SCENE==3||SCENE==4||SCENE==5
 { float el=p.y/max(p.z,.1);
#if SCENE==5
 float z=smoothstep(1.02,.74,el)*smoothstep(8.,13.,p.z);
#elif SCENE==4
 float z=smoothstep(.78,.5,el)*smoothstep(6.,12.,p.z);
#else
 float z=smoothstep(.60,.40,el)*smoothstep(17.,21.,p.z);
#endif
 H*=z; if(z<.02||H<.03)return 0.; }
#endif
#if SCENE==0
 {float z=smoothstep(15.,20.,p.z)*mix(.35,1.,smoothstep(1.,9.,abs(p.x+1.5))); H*=z; if(z<.02||H<.03)return 0.;}
#endif
#if SCENE==3
 { float g=smoothstep(.27,.50,length(p.xy/max(p.z,.1)-L.sunD.xy/L.sunD.z)); H*=g; if(g<.02||p.z<3.||H<.03)return 0.; }
#endif
 float w=1.-worley(p*.62+L.seed);
 float w2=1.-worley(p*1.45+5.);
 float s=w*.62+w2*.27;
 if(fine) s+=(1.-worley(p*3.4))*.13+(fbm3(p*6.,3)-.45)*.10; else s+=.06;
 float d=H*1.18-h*1.0+(s-.60)*1.05;
 d*=smoothstep(0.,.07,h);
 return clamp(d*8.,0.,1.);
}
// rgb premultiplied, a = transmittance
vec4 clouds(vec3 ro,vec3 rd,float tmax,int N,float jit,bool refl0){
 float a=(L.B-ro.y)/rd.y,b=(L.T-ro.y)/rd.y; float t0=max(min(a,b),0.),t1=min(max(a,b),min(tmax,52.));
 if(max(a,b)<0.||t1<=t0)return vec4(0,0,0,1);
 float dt=(t1-t0)/float(N),T=1.,t=t0+dt*jit; vec3 C=vec3(0); dt=min(dt,refl0?.6:.30);
 float mu=max(dot(rd,L.sunD),0.);
 float hg=.55+1.1*pow(mu,6.)+2.6*pow(mu,40.);
 for(int i=0;i<N;i++){
  if(t>t1||T<.015)break;
  vec3 p=ro+rd*t; float d=cdens(p,true);
  if(d>.01){
   float od=0.,sl=.16; vec3 q=p;
   for(int k=0;k<6;k++){q+=L.sunD*sl;od+=cdens(q,k<2)*sl;sl*=1.55;}
   float lit=exp(-od*3.0); float h=(p.y-L.B)/(L.T-L.B);
   // painted look: soft bands between shadow, body and lit side
   float k1=smoothstep(.02,.30,lit),k2=smoothstep(.34,.80,lit);
   vec3 col=mix(L.cSh*(.65+.9*h),L.cMid,k1); col=mix(col,L.cLit*1.15,k2);
   float edge=1.-smoothstep(.0,.55,d);
   col+=L.sun*hg*edge*lit*.30;
#if SCENE==3
   float gl=exp(-length(p.xy/p.z-L.sunD.xy/L.sunD.z)*3.4); col+=rgb(0xff7a90)*gl*2.6*(.25+edge);
#endif
   float f=1.-exp(-max(t-3.,0.)*L.fogK*3.2);
   vec3 hz=mix(L.fog,L.mid,smoothstep(.0,.35,rd.y)); col=mix(col,hz,f*.85);
   float al=1.-exp(-d*dt*13.); C+=T*al*col; T*=1.-al;
   t+=dt*.62;
  } else t+=dt*2.;
 }
 return vec4(C,T);
}

// ------------------------------------------------------------------ sky
float seg(vec2 p,vec2 a,vec2 b){vec2 d=b-a;return length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.,1.));}
vec3 sky(vec3 rd,bool refl){
 float e=max(rd.y,0.);
 vec3 c=mix(L.hor,L.mid,smoothstep(.0,.26,e)); c=mix(c,L.zen,smoothstep(.14,.74,e));
 float mu=max(dot(rd,L.sunD),0.);
 c+=L.sun*(.10*pow(mu,5.)+.16*pow(mu,28.));
 vec2 s=rd.xy/rd.z;
#if SCENE!=1 && SCENE!=3
 c+=L.sun*(smoothstep(.99935,.99965,mu)*3.+.5*pow(mu,700.));
#endif
 if(!refl){
  // stars, three sizes, and a band of milky way
  float night=L.stars*smoothstep(.12,.5,e); 
  for(int k=0;k<3;k++){float sc=90.+float(k)*85.;vec2 g=s*sc,i=floor(g);vec2 f=fract(g)-.5;float r=h21(i+float(k)*17.);
   vec2 o=(vec2(h21(i+3.1),h21(i+7.7))-.5)*.7;float m=smoothstep(.978,1.,r);float d=length(f-o);
   vec3 tint=mix(vec3(1.,.82,.7),vec3(.72,.84,1.),h21(i+9.9));
   c+=tint*night*m*(exp(-d*d*(70.-float(k)*14.))*2.4+exp(-d*11.)*.03);}
  vec2 b=mat2(.82,-.57,.57,.82)*(s-vec2(-.05,.72));
  float band=exp(-b.y*b.y*16.); float neb=fbm2(b*vec2(3.,6.)+4.,6); float dust=fbm2(b*vec2(5.,11.)+20.,6);
  c+=night*band*(mix(rgb(0x3f3aa8),rgb(0xc77ad8),neb)*smoothstep(.35,.8,neb)*.55-.02*smoothstep(.45,.7,dust));
 }
#if SCENE==1
 { vec2 m=(s-L.sunD.xy/L.sunD.z)/.165; float r=length(m);
   float glow=exp(-max(r-1.,0.)*1.25); c+=rgb(0x9a7fe0)*glow*.38+rgb(0xffc7b0)*exp(-max(r-1.,0.)*5.)*.16;
   if(r<1.){ vec3 n=vec3(m,sqrt(1.-r*r)); float maria=smoothstep(.40,.66,fbm3(n*1.7+2.,5)); float cr=0.;
    for(int k=0;k<3;k++){float q=worley(n*(3.+float(k)*3.6)+float(k)*9.);cr+=(smoothstep(.10,.30,q)-smoothstep(.30,.40,q)*.6)*.16/(1.+float(k)*.5);}
    float tx=.80+cr+.26*(fbm3(n*9.,5)-.5)-maria*.36;
    float ld=smoothstep(-.35,.7,dot(n,normalize(vec3(-.5,.45,.75))));
    vec3 mc=mix(rgb(0xd99a9c),rgb(0xfff3df),clamp(tx,0.,1.))*(.35+1.25*ld)*tx*1.35;
    mc*=L.sun/max(L.sun.r,max(L.sun.g,L.sun.b)); c=mix(c,mc,smoothstep(1.,.985,r)); } }
#endif
#if SCENE==2
 { // comet with a split tail
  vec2 a=vec2(-.21,.60),dir=normalize(vec2(.50,.62)); vec2 q=s-a; float u=dot(q,dir),v=dot(q,vec2(-dir.y,dir.x));
  if(u>-.03){float w=.0035+u*.055; float br=exp(-u*2.7)*smoothstep(-.012,.01,u);
   c+=rgb(0xbfe2ff)*br*exp(-v*v/(w*w))*1.9; float v2=v-u*u*.42-u*.05; float w2=.004+u*.09;
   c+=rgb(0xff9fc6)*br*exp(-v2*v2/(w2*w2))*(1.0+.5*n2(vec2(u*9.,v2*150.)));}
  c+=vec3(1.,.97,.92)*exp(-dot(q,q)*52000.)*7.+rgb(0xcfe4ff)*exp(-length(q)*34.)*.9;
  for(int k=0;k<4;k++){float fk=float(k);vec2 p0=vec2(-.32+.17*fk,.98-.05*fk+.1*h11(fk+2.));float d=seg(s,p0,p0-dir*(.05+.08*h11(fk+5.)));c+=rgb(0xffdfe8)*exp(-d*d*900000.)*.9;} }
#endif
#if SCENE==3
 { // the gate: a ring of torn light around a deep swirl
  vec2 ctr=L.sunD.xy/L.sunD.z; vec2 q=(s-ctr)/vec2(.235,.235); float r=length(q),an=atan(q.y,q.x);
  float sw=an+3.2/(r+.35); vec2 pc=vec2(cos(sw),sin(sw));
  float n=fbm3(vec3(pc*(1.1+r*1.6),r*2.4),7), nn=fbm3(vec3(pc*3.4,r*6.),6);
  float rr=r+(n-.5)*.42; 
  float ring=exp(-pow((rr-.92)*8.5,2.)); float halo=exp(-max(rr-.8,0.)*2.6);
  vec3 inside=mix(rgb(0x0a0624),rgb(0x4a2fd8),smoothstep(.25,.75,n)*smoothstep(.05,.9,r));
  inside+=rgb(0xff5aa6)*pow(nn*smoothstep(.1,1.,r),3.)*3.2; inside+=rgb(0xffe8ff)*exp(-r*r*26.)*2.6;
  c=mix(c,inside,smoothstep(1.0,.86,rr));
  c+=rgb(0xff7a86)*ring*2.6+rgb(0xfff0f4)*pow(ring,5.)*2.8+rgb(0x9a3fc4)*halo*.40;
  float st=pow(n3(vec3(pc*4.6,r*3.)),8.)*exp(-abs(r-1.05)*4.); c+=rgb(0xffb0d8)*st*9.;
  // lightning crawling out of it
  for(int k=0;k<5;k++){float fk=float(k);float a0=fk*1.31+.6;vec2 d=vec2(cos(a0),sin(a0));float u=dot(q,d),v=dot(q,vec2(-d.y,d.x));
   float wob=(fbm2(vec2(u*3.4+fk*9.,fk),5)-.5)*.62*max(u-.8,0.)*2.; float m=smoothstep(.85,.95,u)*smoothstep(1.75+.4*h11(fk),1.1,u); float dd=abs(v-wob);
   c+=(rgb(0xffe6ff)*exp(-dd*150.)*3.4+rgb(0xd86bff)*exp(-dd*18.)*.30)*m;} }
#endif
 return c;
}

// ------------------------------------------------------------------ solids
float ridge(vec2 p,int o){float a=.55,s=0.,w=1.;for(int i=0;i<o;i++){float n=1.-abs(2.*n2(p)-1.);n*=n;s+=a*n*w;w=clamp(n*1.8,0.,1.);p=M2*p*2.07+11.3;a*=.5;}return s;}
float ground(vec2 p,int o){
#if SCENE==0
 float d=length((p-vec2(6.5,30.))/vec2(9.,5.)),e=length((p-vec2(-13.,36.))/vec2(8.,5.)); float m=max(1.-d,0.)+.8*max(1.-e,0.); return m>0.?m*(1.2+2.6*ridge(p*.22,o))-.12:-.3;
#elif SCENE==1
 float m=smoothstep(11.,24.,p.y); float a=ridge(p*.095+3.,o)*4.9; float pk=max(0.,1.-length((p-vec2(-3.4,21.))*vec2(1.,.8))/8.5); float pk2=max(0.,1.-length((p-vec2(6.8,31.))*vec2(1.,.8))/10.); return -4.6+m*a*.75+pk*(3.1+2.0*ridge(p*.33,o))+pk2*(4.0+2.0*ridge(p*.3+4.,o));
#elif SCENE==5
 float far=smoothstep(14.,30.,p.y); return -1.6+far*(ridge(p*.07+5.,o)*3.4-.2);
#elif SCENE==4
 float r=length(p-vec2(1.1,30.)); float an=atan(p.x-1.1,p.y-30.); float cone=6.6*exp(-r*.205)-.62; cone=min(cone,5.05+.12*n2(p*3.)); cone+=(ridge(vec2(an*3.4,r*.09),o)-.35)*.62*smoothstep(.4,5.,r)*smoothstep(22.,3.,r);
 float hills=smoothstep(12.,17.,p.y)*(ridge(p*.13+8.,o)*1.75-.42); float side=smoothstep(3.0,9.,abs(p.x+.3))*smoothstep(3.,9.,p.y)*(ridge(p*.2+2.,o)*2.0-.25); return max(max(cone,hills),side);
#else
 return -1.;
#endif
}
float box(vec3 p,vec3 b){vec3 q=abs(p)-b;return length(max(q,0.))+min(max(q.x,max(q.y,q.z)),0.);}
float cyl(vec3 p,float r,float h){vec2 d=abs(vec2(length(p.xz),p.y))-vec2(r,h);return min(max(d.x,d.y),0.)+length(max(d,0.));}
float torii(vec3 p){
 p-=vec3(.0,0.,10.5); float s=1.12; p/=s; vec3 q=p; q.x=abs(q.x);
 float lean=.055; vec3 a=q; a.x-=1.0-lean*q.y; float d=cyl(a-vec3(0,1.05,0),.118-.012*q.y,1.35);
 d=min(d,cyl(a-vec3(0,.16,0),.165,.12)); d=min(d,cyl(a-vec3(0,2.36,0),.155,.05));
 float cv=.10*q.x*q.x*.55; vec3 b=q-vec3(0,2.52+cv,0); d=min(d,box(b,vec3(1.62+.12*(b.y),.075,.13))-.012);
 b=q-vec3(0,2.69+cv*1.12,0); d=min(d,box(b,vec3(1.80+.35*b.y,.085,.20))-.012); b.y-=.10; d=min(d,box(b,vec3(1.88,.028,.25))-.01);
 d=min(d,box(q-vec3(0,1.93,0),vec3(1.30,.095,.075))-.008); d=min(d,box(q-vec3(0,2.22,0),vec3(.12,.2,.05)));
 // side legs
 vec3 g=q; g.z=abs(g.z); d=min(d,cyl(g-vec3(.94,.52,.62),.075,.62)); d=min(d,box(g-vec3(.95,.92,0.),vec3(.04,.055,.74))); d=min(d,box(g-vec3(.95,.52,0.),vec3(.04,.05,.70)));
 return d*s*.9;
}
vec4 bld(vec2 id){ // half width xz, height, kind
 vec2 sd=vec2(floor(L.seed),0.); float r=h21(id+.5+sd),r2=h21(id+9.3+sd); float far=smoothstep(8.,26.,id.y*1.5);
 float core=exp(-pow((id.x*1.5-1.2)/8.,2.)); float h=mix(.35,1.0,r)+core*pow(r2,2.6)*5.2*(.45+.55*far)+pow(r,9.)*2.2;
#if SCENE==3
 h*=.8;
#endif
 h*=mix(.42,1.,smoothstep(0.,5.,id.y+2.*r2));
 return vec4(.42+.24*h21(id+2.2),.42+.24*h21(id+4.4),h,r2);
}
float city(vec3 p,out vec2 cid){
 float z0=9.; cid=vec2(0); if(p.z<z0-1.)return z0-.6-p.z;
 vec2 g=p.xz-vec2(0,z0+.75); vec2 id=floor(g/1.5+.5); float d=1e3;
 for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){vec2 i=id+vec2(x,y);if(i.y<0.||i.y>30.)continue;vec4 b=bld(i);vec3 q=p-vec3(i.x*1.5,0.,z0+.75+i.y*1.5);
  float k=box(q-vec3(0,b.z*.5,0),vec3(b.x,b.z*.5,b.y)); 
  if(b.w>.55)k=min(k,box(q-vec3(0,b.z*.5+.16,0),vec3(b.x*.62,b.z*.5+.14,b.y*.62)));
  if(b.w>.86)k=min(k,cyl(q-vec3(0,b.z+.55,0),.014,.45));
  if(b.w<.12)k=min(k,box(q-vec3(b.x*.4,b.z+.08,0),vec3(.10,.10,.10)));
  if(k<d){d=k;cid=i;}}
#if SCENE==2
 {vec3 q=p-vec3(-1.9,0.,13.6);float h=6.2;float w=.62*pow(max(1.-q.y/h,0.),1.7)+.035;vec2 a=abs(q.xz);float leg=max(max(a.x,a.y)-w,-(max(a.x,a.y)-w+.07+.05*w));float tw=max(leg,q.y-h);
  tw=min(tw,box(q-vec3(0,2.3,0),vec3(.32,.12,.32)));tw=min(tw,box(q-vec3(0,3.7,0),vec3(.16,.07,.16)));tw=min(tw,cyl(q-vec3(0,h+.4,0),.02,.5)); if(tw<d){d=tw*.8;cid=vec2(-99);}}
#endif
 return d;
}
float map(vec3 p,out vec2 id){id=vec2(0);
#if SCENE==0
 return torii(p);
#elif SCENE==2||SCENE==3
 return city(p,id);
#else
 return 1e3;
#endif
}
// returns t (or -1); kind 1 ground, 2 object
float trace(vec3 ro,vec3 rd,float tmax,out int kind,out vec2 id){
 kind=0;id=vec2(0);float best=tmax;
#if SCENE==0||SCENE==2||SCENE==3
 float t=.05;vec2 k;
 for(int i=0;i<260;i++){vec3 p=ro+rd*t;float d=map(p,k);if(d<.0006*t){best=t;kind=2;id=k;break;}t+=min(d,.8)*.9;if(t>62.||p.y>9.)break;}
#endif
#if SCENE==0||SCENE==1||SCENE==4||SCENE==5
 float s=.5,ps=.5;float lh=0.;
 for(int i=0;i<330;i++){vec3 p=ro+rd*s;if(p.y>7.5||s>best||s>70.)break;float h=p.y-ground(p.xz,6);if(h<.0012*s){float a=ps,b=s;for(int j=0;j<7;j++){float m=.5*(a+b);vec3 q=ro+rd*m;if(q.y-ground(q.xz,9)<0.)b=m;else a=m;}best=b;kind=1;break;}ps=s;s+=max(.02,h*.32);}
#endif
 return kind==0?-1.:best;
}
vec3 fogc(vec3 rd){float mu=max(dot(normalize(vec3(rd.x,.02,rd.z)),normalize(vec3(L.sunD.x,.02,L.sunD.z))),0.);return mix(L.fog*.80,mix(L.fog,L.hor,.6)*1.12,pow(mu,5.));}
vec3 shadeSolid(vec3 ro,vec3 rd,float t,int kind,vec2 id){
 vec3 p=ro+rd*t,n,col;float e=.0012*t;
 vec3 amb=mix(L.mid,L.zen,.45);
 if(kind==1){
  float h=ground(p.xz,10);n=normalize(vec3(h-ground(p.xz+vec2(e*2.,0),10),e*2.,h-ground(p.xz+vec2(0,e*2.),10)));
  float sh=1.;{vec3 q=p+n*.03;float s=.08;for(int i=0;i<44;i++){vec3 a=q+L.sunD*s;float d=a.y-ground(a.xz,5);sh=min(sh,.5+9.*d/s);if(sh<0.||a.y>7.)break;s+=max(.05,d*.5);}sh=clamp(sh,0.,1.);}
  float dif=max(dot(n,L.sunD),0.)*sh,wrap=max(dot(n,normalize(L.sunD+vec3(0,.7,-.55))),0.);
  float nz=fbm2(p.xz*5.,5);
#if SCENE==1
  float snow=smoothstep(.40,.66,n.y+nz*.30-.08)*smoothstep(-2.4,-.9,p.y); vec3 rock=mix(rgb(0x1c1a3c),rgb(0x3d3764),nz); col=mix(rock,rgb(0xe9ddff),snow);
  col*=(amb*1.15*(.35+.65*n.y)+L.sun*wrap*.52+L.sun*dif*.25);
#elif SCENE==4
  float r=length(p.xz-vec2(1.1,30.)); float line=2.55+.75*(fbm2(vec2(atan(p.x-1.1,p.z-30.)*8.,r*.35),5)-.5)*2.4; float snow=smoothstep(line-.10,line+.16,p.y)*smoothstep(.16,.42,n.y+nz*.2)*step(r,14.);
  vec3 rock=mix(rgb(0x3a3563),rgb(0x6b5688),nz); vec3 wood=mix(rgb(0x1f2f45),rgb(0x40566a),nz); col=mix(p.y>1.3&&r<16.?rock:wood,rgb(0xfff6f0),snow);
  col*=(amb*.95*(.45+.55*n.y)+L.sun*dif*.42+L.sun*wrap*.24);
#else
  col=mix(rgb(0x14102e),rgb(0x2d2348),nz)*(amb*1.2+L.sun*dif*.4);
#endif
 } else {
  vec2 k;vec2 h=vec2(e,0);n=normalize(vec3(map(p+h.xyy,k)-map(p-h.xyy,k),map(p+h.yxy,k)-map(p-h.yxy,k),map(p+h.yyx,k)-map(p-h.yyx,k)));
  float dif=max(dot(n,L.sunD),0.); float rim=pow(1.-max(dot(n,-rd),0.),3.);
#if SCENE==0
  float grain=fbm2(vec2(atan(p.x,p.z)*9.,p.y*3.),4); float roof=smoothstep(2.98,3.02,p.y);
  vec3 b=mix(rgb(0xb5321f),rgb(0xd9503a),grain); b=mix(b,rgb(0x241626),max(roof,smoothstep(.45,.25,p.y)*.8));
  col=b*(amb*1.05*(.6+.4*n.y)+vec3(.30,.17,.24)+L.sun*dif*.5)+L.sun*rim*.10+L.sun*pow(max(dot(reflect(rd,n),L.sunD),0.),18.)*.35;
#else
  vec4 b=bld(id); vec3 wall=mix(rgb(0x1b1a3a),rgb(0x37305c),h21(id+1.7)); col=wall*(amb*.95*(.55+.45*n.y)+L.sun*dif*.30)+L.fog*rim*.05;
  if(id.x<-90.){col=mix(rgb(0xc8462f),rgb(0xff9a62),smoothstep(0.,5.,p.y))*(.42+.7*smoothstep(.0,3.,p.y))+rgb(0xffc37a)*exp(-abs(p.y-2.3)*7.)*1.2;
   float hh=clamp(1.-p.y/6.2,0.,1.); float ww=.62*pow(hh,1.7)+.035; float x=(abs(n.x)>.5?p.z-13.6:p.x+1.9)/ww; // steel lattice
   float v=log(max(hh,.02))*-7.5; float cell=fract(v*1.6); float dia=min(abs(abs(x)-cell),abs(abs(x)-(1.-cell))); float bar=max(max(smoothstep(.17,.08,dia),smoothstep(.10,.04,min(cell,1.-cell))),max(smoothstep(.76,.84,abs(x)),smoothstep(.09,.05,abs(x))));
   col=mix(mix(L.fog*.16,col,.22),col*1.12,max(bar,smoothstep(3.9,4.6,p.y)));}
  else if(abs(n.y)<.5){
   vec2 w=abs(n.x)>.5?p.zy:p.xy; vec2 g=w*vec2(12.5,10.5)+h21(id)*7.; vec2 wi=floor(g),wf=fract(g);
   float on=step(.50+.22*h21(id+6.),h21(wi+id*3.7)); float floorOn=step(.88,h21(vec2(wi.y,id.x*3.+id.y))); on=max(on,floorOn);
   float m=smoothstep(.12,.2,wf.x)*smoothstep(.9,.82,wf.x)*smoothstep(.2,.3,wf.y)*smoothstep(.86,.76,wf.y)*step(p.y,b.z*1.0);
   vec3 tint=mix(rgb(0xffb45e),mix(rgb(0xffe9c4),rgb(0x9fc6ff),step(.82,h21(wi+4.))),h21(wi+8.8));
#if SCENE==3
   on*=.55; tint=mix(tint,rgb(0xff86bd),.35);
#endif
   col+=tint*m*on*(.55+1.1*h21(wi+2.))*1.15; col+=wall*m*(1.-on)*.4;
   float neon=step(.86,h21(id+12.)); col+=mix(rgb(0xff4f8b),rgb(0xff9a4c),h21(id+13.))*neon*exp(-abs(p.y-b.z*.97)*26.)*2.2;
  }
  col+=rgb(0xff9c5a)*exp(-max(p.y,0.)*4.6)*.42;
#endif
 }
#if SCENE==3
 col+=rgb(0xff5fa8)*max(dot(n,normalize(vec3(0.,5.,9.)-p)),0.)*.16;
#endif
 float f=1.-exp(-max(t-2.,0.)*L.fogK*(1.1+1.7*exp(-max(p.y,0.)*.9)));
#if SCENE==4
 f=1.-exp(-t*.0085*(1.+2.8*exp(-max(p.y,0.)*1.35))); f=max(f,.72*exp(-max(p.y,0.)*7.));
#endif
#if SCENE==1
 f=1.-exp(-t*.014*(1.+2.0*exp(-(p.y+2.4)*1.1)));
#endif
 return mix(col,fogc(rd),clamp(f,0.,.96));
}
float cloudA=0.;
vec3 world(vec3 ro,vec3 rd,int N,float jit,bool refl,out float T,out int kind){
 vec2 id;float t=trace(ro,rd,70.,kind,id);T=t<0.?90.:t;
 vec3 c;if(kind==0){c=sky(rd,refl);}else c=shadeSolid(ro,rd,t,kind,id);
 vec4 cl=clouds(ro,rd,kind==0?90.:t,N,jit,refl);c=c*cl.a+cl.rgb;cloudA=1.-cl.a;
 if(kind==0&&SCENE!=1){float f=exp(-max(rd.y,0.)*13.);c=mix(c,fogc(rd),f*.55);}
 return c;
}
vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
void main(){
 setup(); vec2 fc=gl_FragCoord.xy+O; vec2 uv=(fc-.5*R)/R.y; float jit=h21(fc);
 vec3 ro=vec3(0,L.camY,0),rd=normalize(vec3(uv.x,uv.y+L.pitch,L.foc)); float T;int kind;vec3 col;float water=0.;
 bool sea=true;
#if SCENE==1||SCENE==5
 sea=false;
#endif
 vec3 ro2=ro,rd2=rd,n=vec3(0,1,0); float tw=0.,far=1.;
 if(sea&&rd.y<0.){
  tw=-ro.y/rd.y; vec2 id;int k;float ts=trace(ro,rd,min(tw,70.),k,id);
  if(k==0||ts>=tw){
   water=1.; vec2 q=(ro+rd*tw).xz; far=1./(1.+tw*.10);
   vec2 e=vec2(.012+.003*tw,0);
   #define WV(v) (fbm2((v)*vec2(1.6,4.2)+L.seed,5)*.10+fbm2((v)*vec2(6.,15.),4)*.022)
   float h0=WV(q);n=normalize(vec3((h0-WV(q+e.xy))/e.x*.42*far*far,1.,(h0-WV(q+e.yx))/e.x*.42*far*far));
   rd2=reflect(rd,n);rd2.y=abs(rd2.y)+.004;rd2=normalize(rd2);ro2=vec3(q.x,.004,q.y);
  }
 }
 bool rf=water>.5; col=world(ro2,rd2,rf?60:230,jit,rf,T,kind);
 if(rf){
  T=tw; float fr=.10+.90*pow(1.-max(dot(n,-rd),0.),3.2);
  col=mix(L.water*(.7+.8*far),col,clamp(fr,0.,1.)*.93);
  col+=L.sun*pow(max(dot(rd2,L.sunD),0.),260.)*1.6;
  col=mix(col,fogc(rd),1.-exp(-tw*L.fogK*1.1));
 }
 if(MODE==1){ // for the live backdrop: nearness, water, clouds
  float d=kind==0&&!rf?90.:T; outc=vec4(clamp(1.-log(1.+d)/log(91.),0.,1.),water,rf?0.:cloudA*float(kind==0),1.);return; }
 col=aces(col*EXPO);col=pow(col,vec3(1./2.2));
 col=mix(vec3(dot(col,vec3(.3,.59,.11))),col,1.14);
 outc=vec4(clamp(col,0.,1.),1);
}
