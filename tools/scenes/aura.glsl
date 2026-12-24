// Scenes built around one figure and its aura. Flat, layered light instead of ray marching.
// 6 monarch, 7 eclipse, 8 ascend. Colours: P0 dark, P1 sky, P2 glow, P3 light, P5 flame core, P6 flame, P7 flame edge.
precision highp float; precision highp int;
uniform vec2 R; flat in vec2 O; uniform int MODE; uniform float EXPO; uniform vec3 P[11]; uniform float F[10]; out vec4 outc;
float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float n2(vec2 x){vec2 i=floor(x),f=fract(x);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
const mat2 M2=mat2(.8,-.6,.6,.8);
float fbm(vec2 p,int o){float a=.5,s=0.;for(int i=0;i<o;i++){s+=a*n2(p);p=M2*p*2.03+7.1;a*=.5;}return s;}
float rid(vec2 p,int o){float a=.5,s=0.;for(int i=0;i<o;i++){float n=1.-abs(2.*n2(p)-1.);s+=a*n*n;p=M2*p*2.05+9.3;a*=.5;}return s;}
float seg(vec2 p,vec2 a,vec2 b){vec2 d=b-a;return length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.,1.));}
// Rough body: p in body heights, feet at 0, head at 1.
float body(vec2 p,float w){float y=clamp(p.y,0.,1.);float r=mix(.20,.13,smoothstep(0.,.75,y))*w; r=mix(r,.05,smoothstep(.8,1.,y)); return length(p-vec2(0.,y))-r;}
// One sheet of flame: the body dragged upwards by noise into tongues.
float sheet(vec2 p,float s,float amp,float w){
 float h=max(p.y+.12,0.); vec2 q=p; float wob=fbm(vec2(p.x*2.2+s,p.y*1.5-s*3.),4)-.5;
 q.x+=wob*.55*h*amp; float t=rid(vec2(q.x*4.2+s*7.,q.y*1.15-s*2.),5); float f=rid(vec2(q.x*9.+s*3.,q.y*2.6-s*5.),4);
 q.y-=(pow(t,1.25)*1.25+f*.28-.25)*amp*(.35+.65*smoothstep(.0,.8,h)); q.x*=mix(1.,.80,smoothstep(.4,1.8,p.y));
 return body(q,w);
}
vec3 flames(vec2 p,float seed,float amp,out float a){
 vec3 c=vec3(0); a=0.;
 float d0=sheet(p,seed+1.7,amp*1.25,1.9),d1=sheet(p,seed+.9,amp,1.45),d2=sheet(p,seed+.2,amp*.72,1.12),d3=sheet(p,seed+4.4,amp*.42,.9);
 float up=smoothstep(2.3,.3,p.y);
 c+=P[7]*exp(-max(d0,0.)*4.2)*.75*up; a=max(a,exp(-max(d0,0.)*9.));
 float k=smoothstep(.035,-.05,d0); c=mix(c,P[7]*1.25+P[6]*.10,k*.85);
 k=smoothstep(.016,-.03,d1); c=mix(c,P[6]*(.75+.7*smoothstep(-.25,.0,d1)),k); c+=P[6]*exp(-abs(d1)*46.)*1.1*up;
 k=smoothstep(.012,-.02,d2); c=mix(c,P[6]*1.45+P[5]*.12,k*.8); c+=P[5]*exp(-abs(d2)*60.)*1.25*up;
 c+=P[5]*smoothstep(.02,-.06,d3)*.62*smoothstep(1.7,.6,p.y)+mix(P[6],P[5],.4)*exp(-max(d3,0.)*9.)*.28;
 a*=up; return c;
}
float bolt(vec2 p,vec2 a,vec2 b,float s){vec2 d=normalize(b-a);float l=length(b-a),u=dot(p-a,d),v=dot(p-a,vec2(-d.y,d.x));float w=(fbm(vec2(u*9.+s*7.,s),6)-.5)*.30*sin(clamp(u/l,0.,1.)*3.14159);return u<0.||u>l?9.:abs(v-w)+u/l*.0004;}
vec3 stars(vec2 s,float den){vec3 c=vec3(0);for(int k=0;k<3;k++){float sc=60.+float(k)*50.;vec2 g=s*sc,i=floor(g),f=fract(g)-.5;float r=h21(i+float(k)*17.);vec2 o=(vec2(h21(i+3.1),h21(i+7.7))-.5)*.7;c+=mix(P[3],vec3(1),.6)*smoothstep(1.-den,1.,r)*exp(-dot(f-o,f-o)*(60.-float(k)*10.))*1.6;}return c;}
float land(float x,float s,float o){return (rid(vec2(x*2.6+s,s),6)-.4)*o;}
void main(){
 vec2 fc=gl_FragCoord.xy+O,u=fc/R; vec2 p=(fc-.5*R)/R.y; float seed=F[8]; vec3 c; float near=0.,fl=0.;
#if SCENE==6
 vec2 b=(p-vec2(0.,-.36))/.42; // the king: feet at .14 of the height
 c=mix(P[2]*.55,P[1],smoothstep(.12,.55,u.y)); c=mix(c,P[0],smoothstep(.45,1.,u.y));
 vec2 q=p*2.2+seed; float w=fbm(q+vec2(fbm(q*1.3,5),fbm(q*1.3+9.,5))*1.9,7); c=mix(c*.35,c*1.7+P[6]*.10,smoothstep(.30,.74,w));
 c+=stars(p,.018)*smoothstep(.55,.95,u.y)*smoothstep(.6,.4,w);
 float ray=pow(fbm(vec2(atan(p.x,p.y+.02)*7.,seed),4),2.); c+=P[6]*ray*exp(-length(p-vec2(0,.02))*3.6)*.9;
 // broken pillars left and right
 for(int k=0;k<3;k++){float fk=float(k),x=abs(p.x)-(.115+.055*fk)-.012*step(0.,p.x);float ww=.017-.003*fk;float top=.10-.09*fk+.12*h21(vec2(fk,step(0.,p.x)+seed))+land(p.x*9.,fk,.03);
  float m=smoothstep(.0012,-.0012,abs(x)-ww)*step(p.y,top); vec3 pc=mix(P[0]*.35,P[1]*.9,.25+.2*fk)+P[6]*smoothstep(-ww,-ww*.4,-x-ww*.2)*.10*smoothstep(-.4,.1,p.y); pc*=.75+.35*step(.35,fract(x/ww*2.6)); c=mix(c,pc,m*.93); near=max(near,m*(.5-.1*fk));}
 float a; vec3 f=flames(b,seed,1.,a); c=c*(1.-a*.80)+f; fl=a;
 // shadow soldiers: a crowd of heads with burning eyes
 for(int k=0;k<4;k++){float fk=float(3-k),sc=.030+.017*float(k);float y0=-.235-.062*float(k);float gx=p.x/sc+fk*.37;float id=floor(gx);float lx=fract(gx)-.5;float r=h21(vec2(id,fk+seed));float yy=(p.y-y0)/sc-r*.55;
  float gap=smoothstep(.055+.02*float(k),.075+.02*float(k),abs(p.x)); float hd=length(vec2(lx*1.15,yy-.55)*vec2(1.,.82))-.235; float sh=yy-.38+pow(abs(lx)*1.9,2.4)*.5; float hy=yy-.70; float horn=max(abs(abs(lx)-.19-hy*.30)-.055*(1.-hy*2.6),max(-hy,hy-.36)); 
  float m=min(min(hd,sh),r>.5?horn:9.); float mk=smoothstep(.04,-.02,m)*gap; vec3 sc2=mix(P[7]*.42,P[0]*.10,float(k)/3.); sc2+=P[6]*exp(-abs(m)*11.)*.32*smoothstep(.2,.8,yy);
  c=mix(c,sc2,mk); near=mix(near,.35+.12*float(k),mk);
  vec2 e=vec2(abs(lx)-.10,yy-.56-abs(lx)*.32); float ey=exp(-dot(e*vec2(1.,3.2),e*vec2(1.,3.2))*420.)*gap*step(.18,r); c+=(P[5]*3.+vec3(1.))*ey*(.5+.2*float(k)); c+=P[6]*exp(-length(e)*16.)*gap*step(.18,r)*.22;}
 float g=-.405+land(p.x,seed,.028)+.03*p.x*p.x*9.; float gm=smoothstep(.0015,-.0015,p.y-g); vec3 gc=P[0]*.10+P[6]*rid(p*vec2(16.,34.),5)*.05+P[6]*exp(-(g-p.y)*70.)*.5; c=mix(c,gc,gm); near=mix(near,.92,gm); fl*=1.-gm;
#elif SCENE==7
 vec2 e=p-vec2(0.,.205); float r=length(e),an=atan(e.y,e.x),RR=.128;
 c=mix(P[2]*.7,P[1]*.8,smoothstep(.20,.62,u.y)); c=mix(c,P[0],smoothstep(.55,1.05,u.y));
 vec2 dir=vec2(cos(an),sin(an)); vec2 q=vec2(p.x*1.4,p.y*4.4)+seed; float w=fbm(q+vec2(fbm(q*.8,5)*2.4,fbm(q*.9+4.,5)*1.2),7);
 float cl=smoothstep(.42,.74,w)*smoothstep(.02,.16,r-RR*.9); float back=exp(-max(r-RR,0.)*5.);
 c=mix(c,mix(P[7]*.8,P[6]*1.35+P[3]*.30,back*smoothstep(.45,.62,w)*smoothstep(.85,.58,w)),cl*.9); float cloud=cl;
 c+=P[6]*back*.34+P[3]*exp(-max(r-RR,0.)*34.)*.55;
 float st=fbm(dir*3.4+seed,5)*.6+fbm(dir*11.+seed,5)*.4; c+=(P[6]*1.2+P[3]*.5)*pow(st*1.55,6.)*exp(-max(r-RR,0.)*(15.-9.*st))*.85*step(RR,r);
 float ring=exp(-abs(r-RR)*330.)*2.+exp(-abs(r-RR)*95.)*.45; c=mix(c,P[0]*.05,smoothstep(RR+.001,RR-.001,r)); c+=(P[3]*1.4+P[5])*ring*(.45+.75*fbm(dir*2.+seed,3))*mix(.12,1.,smoothstep(RR-.012,RR,r));
 vec2 dm=e-RR*normalize(vec2(.62,.70)); c+=(P[3]+vec3(.5))*(exp(-dot(dm,dm)*5200.)*4.+exp(-length(dm)*26.)*.75+exp(-abs(dm.y)*300.)*exp(-abs(dm.x)*13.)*.8);
 c+=stars(p,.014)*smoothstep(.62,1.,u.y)*(1.-cl);
 for(int k=0;k<4;k++){float fk=float(k);float g=-.085-.052*fk+land(p.x*(1.+.2*fk),seed+fk*3.,.095-.012*fk);float m=smoothstep(.001,-.001,p.y-g);
  vec3 gc=mix(P[2]*.62,P[0]*.09,(fk+1.)/4.)+P[6]*exp(-(g-p.y)*(24.+20.*fk))*.30*exp(-abs(p.x)*3.); gc*=.75+.5*rid(p*vec2(12.,20.)+fk,5); c=mix(c,gc,m); c+=P[2]*exp(-max(p.y-g,0.)*26.)*(1.-m)*.07; near=mix(near,.25+.18*fk,m); cloud*=1.-m;}
 float a; vec3 f=flames((p-vec2(0.,-.352))/.17,seed,1.05,a); c=c*(1.-a*.55)+f*.95; near=max(near,a*.6); fl=a; 
#else
 vec2 v=p-vec2(0.,.27); vec2 pv=vec2(v.x,v.y*1.9); float r=length(pv),an=atan(pv.y,pv.x);
 c=mix(P[2]*.8,P[1],smoothstep(.10,.5,u.y)); c=mix(c,P[0],smoothstep(.55,1.,u.y)*.7);
 float sw=an+.55/(r+.12); vec2 d=vec2(cos(sw),sin(sw)); float w=fbm(d*(1.4+r*3.)+r*5.+seed,7),w2=rid(d*2.6+r*9.+seed,6);
 float cl=smoothstep(.28,.72,w*.62+w2*.42); float lit=exp(-r*5.2); c=mix(mix(P[7]*.55,P[1]*.8,smoothstep(.2,.6,r)),mix(P[1]*1.25,P[6]*.95+P[3]*.22,lit),cl)*smoothstep(-.42,.05,v.y)+c*(1.-smoothstep(-.42,.05,v.y));
 c+=P[3]*exp(-r*20.)*1.7; float cloud=smoothstep(-.35,.0,v.y)*.8;
 // sea of cloud below
 for(int k=0;k<4;k++){float fk=float(k);float g=-.14-.085*fk+(fbm(vec2(p.x*(3.5-fk*.35)+seed+fk*5.,fk),6)-.5)*.20;float y=g-p.y;float m=smoothstep(-.004,.022,y);float t=fbm(p*vec2(7.,11.)+fk*3.+seed,6);
  vec3 gc=mix(P[1]*1.05,P[7]*.6,clamp(y*5.+.25*fk,0.,1.))*(.7+.7*t)+(P[6]*.7+P[3]*.25)*exp(-max(y,0.)*42.)*exp(-abs(p.x)*3.4)*(.5+t); c=mix(c,gc,m); near=mix(near,.12+.16*fk,m); cloud=max(cloud,m*.5);}
 // pillar of light
 float beam=exp(-abs(p.x)*(26.+10.*n2(vec2(p.y*5.,seed))))*smoothstep(-.31,-.18,p.y); float core=exp(-abs(p.x)*95.)*smoothstep(-.31,-.2,p.y); c+=P[6]*beam*.55+P[3]*core*1.15;
 c+=P[6]*pow(fbm(vec2(p.x*46.,p.y*1.3+seed),4),3.)*exp(-abs(p.x)*13.)*1.3*smoothstep(-.3,0.,p.y);
 for(int k=0;k<3;k++){float fk=float(k);float ph=p.y*(17.+3.*fk)+fk*2.1+seed;float x=sin(ph)*(.045+.02*fk+.03*(p.y+.3));float dd=abs(p.x-x);float fr=.35+.65*smoothstep(-.4,.8,cos(ph));c+=(P[5]*exp(-dd*520.)*1.5+P[6]*exp(-dd*80.)*.35)*fr*smoothstep(-.29,-.22,p.y)*smoothstep(.27,.05,p.y);}
 for(int k=0;k<4;k++){float fk=float(k),s=mod(fk,2.)*2.-1.;float dd=bolt(p,vec2(s*(.05+.02*fk),.24),vec2(s*(.20+.05*h21(vec2(fk,seed))),-.05-.07*fk),fk+seed);c+=(vec3(1.)+P[5])*exp(-dd*900.)*1.7+P[6]*exp(-dd*70.)*.28;}
 float a; vec3 f=flames((p-vec2(0.,-.300))/.175,seed,.85,a); c=c*(1.-a*.45)+f*.85; near=max(near,a*.6); fl=a;
#endif
 if(MODE==1){
#if SCENE==6
  outc=vec4(near,0.,clamp(fl*1.2,0.,1.),1);
#else
  outc=vec4(near,0.,max(clamp(fl*1.2,0.,1.),cloud*.5),1);
#endif
  return;}
 c*=EXPO; c=clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.); c=pow(c,vec3(1./2.2)); c=mix(vec3(dot(c,vec3(.3,.59,.11))),c,1.12);
 c+=(h21(fc)-.5)/255.; outc=vec4(clamp(c,0.,1.),1);
}
