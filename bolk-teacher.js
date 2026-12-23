/* Book of Life Kids: THE LIVING TEACHERS, third build (bolk-teacher.js).
   One painting, bent by the graphics chip. Nothing is cut out and nothing
   is a video: every frame asks "where in the painting does this dot come
   from?", so skin, beard and cloth stretch the way they would by hand.
   One arm is free to move. It has a shoulder, an elbow and a wrist, and a
   painting of its own for every place it goes, so the arm that hangs at the
   side is the same arm that waves. There is never a second one.
   The mouth is driven by timed sounds, read at the audio player's own clock.
   Each teacher is a folder: base, wear, w1, w2, arms, still and rig.json
   (where the face, the joints and the gestures are). No name is in this file.
     var t = BOLK_TEACHER.create(canvas, {tex:'teachers/menachem/', rig:{...}, mouth:{...}})
     t.voice(audioEl, key) / t.hush() / t.gesture(name) / t.look(x,y)
     t.set({wear, muted, calm, still})                                          */
(function () {
  var PW = 1408, PH = 1760;                                 /* every portrait is painted at this size */
  var VS = '#version 300 es\nin vec2 a;out vec2 p;uniform vec3 W;void main(){p=W.xy+vec2(a.x,1.-a.y)*W.z;gl_Position=vec4(a*2.-1.,0.,1.);}'.replace('vec2(a.x,1.-a.y)*W.z','vec2(a.x,(1.-a.y)*1.25)*W.z');
  /* $names$ below are filled in from the teacher's rig.json */
  var FS = `#version 300 es
precision highp float;in vec2 p;out vec4 o;
uniform sampler2D base,wear,w1,w2;
uniform vec4 head;   // x,y shift, roll, -
uniform vec4 turn;   // yaw, pitch, breath, sway
uniform vec4 sec;    // hair x, hair y, lantern angle, flame
uniform vec4 eye;    // blink, gaze x, gaze y, squint
uniform vec4 mth;    // open, wide, press, teeth
uniform vec4 fac;    // smile, brow, glasses lift, kippah lift
uniform vec3 st;     // wear on, dim, glasses tilt
const vec4 T=vec4(0.,0.,1408.,1760.);
vec2 uv(vec2 q){return (q-T.xy)/T.zw;}
float ss(float a,float b,float x){return smoothstep(a,b,x);}
vec2 rot(vec2 v,float a){float c=cos(a),s=sin(a);return vec2(c*v.x-s*v.y,s*v.x+c*v.y);}
float g2(vec2 d,vec2 s){d/=s;return exp(-dot(d,d));}
vec3 lidc=vec3(.17,.085,.05);float lida=0.;
vec2 lid(vec2 q,vec2 c,float ang,float hw,float up,float lo,float k,float side){
  vec2 v=rot(q-c,-ang);float s=v.x/hw;if(abs(s)>1.25)return q;
  float e=max(0.,1.-s*s),yu=-up*e,yl=lo*e,sq=clamp(k,0.,1.);
  float edge=mix(yu,yl+1.5*e,sq);
  // the eyeball: iris slides, whites stretch
  if(v.y>yu&&v.y<yl+2.){vec2 g=eye.yz*vec2(6.2,3.2);v-=g*e*ss(1.,.25,abs(v.y-(yl+yu)*.5)/((yl-yu)*.5+4.));}
  // the lid: his own cheek skin, shaded round the ball of the eye, with a lash line on its edge
  if(k>.01&&e>0.){float y=v.y,D=edge-yu,h=clamp((y-yu)/max(D,.5),0.,1.);
    float in_=ss(yu-3.5,yu+.5,y+2.*sq)*(1.-ss(edge-.6,edge+.8,y))*ss(0.,2.5,D);
    vec3 sk=textureLod(base,uv(c+rot(vec2(v.x*.8,yl+$lidLow$),ang)),3.).rgb;
    sk=mix(sk,textureLod(base,uv(c+rot(vec2(v.x*.7,yu-$lidTop$),ang)),3.).rgb,.45*(1.-h));
    sk*=mix($lidShade$,1.0,ss(0.,.5,h))*mix(1.,.93,ss(.6,1.,abs(s)))*mix(1.,.94,ss(.7,1.,h));
    sk*=.97+.06*dot(texture(base,uv(c+rot(vec2(v.x,yl+24.+y*.6),ang))).rgb,vec3(.33));
    lidc=lida>0.?mix(lidc,sk,in_):sk;lida=max(lida,in_);
    float lw=mix(1.6,2.6,clamp(s*side*.5+.5,0.,1.))*pow(e,.35),ln=(1.-ss(0.,lw+1.5,abs(y-edge)))*ss(0.,.3,k)*(1.-ss(.72,1.,abs(s)));
    lidc=mix(lidc,vec3(.17,.085,.05),ln*.88);lida=max(lida,ln*.88);}
  return c+rot(v,ang);}
void main(){
  vec4 a=texture(w1,uv(p)),b=texture(w2,uv(p));
  float tw=a.r,dep=a.g,hw=a.b;
  // chest: rises from the waist, shoulders widen a little
  float up=ss($waist$,$chest$,p.y);
  vec2 q=p-vec2(turn.w*up+(p.x-700.)*turn.z*.0011*up,-turn.z*up)*max(tw,hw);
  // head: tips on the neck, and turns in depth (near parts travel further)
  vec2 pv=$neck$;
  vec2 r=rot(q-pv,-head.z)+pv-head.xy-vec2(turn.x,turn.y)*(dep*30.-6.);
  r.x=$facex$+(r.x-$facex$)*(1.+abs(turn.x)*.012);
  q=mix(q,r,hw);
  q-=sec.xy*b.g;
  vec2 ld=q-$ring$;q-=vec2(-sec.z*ld.y,sec.z*ld.x)*b.b;
  vec2 face=q;
  float alpha=texture(base,uv(q),-.6).a;
  vec3 extra=vec3(0.);float ink=0.;vec3 inkc=vec3(0.);
  if(hw>.35){
    // brows and cheeks
    q.y+=fac.y*8.*(g2(q-$browL$,vec2(62.,24.))+g2(q-$browR$,vec2(52.,24.)));
    q.y+=fac.x*4.5*(g2(q-$cheekL$,vec2(52.,42.))+g2(q-$cheekR$,vec2(42.,42.)));
    // mouth, in the tilted frame of his smile
    const float A=$mouthA$;vec2 mc=$mouth$;vec2 m=rot(q-mc,-A);
    float open=mth.x*$mouthO$,wide=mth.y,rnd=max(-wide,0.),spr=max(wide,0.);
    float near=g2(m-vec2(0.,8.),vec2(120.,74.));
    m.x*=1.+near*(rnd*.42-spr*.085-fac.x*.05);
    m.y+=near*fac.x*4.*ss(18.,74.,abs(m.x));
    float hwid=$mouthW$,s=m.x/hwid,line=$lip0$-$lip2$*s*s;line=max(line,-16.);
    float v=m.y-line,e=pow(max(0.,1.-s*s),mix(.62,.5,rnd));
    float upl=open*.17*e,low=open*.83*e;
    float jaw=open*.74*ss(215.,70.,abs(m.x));
    if(v<-upl){m.y+=upl*exp(-(-upl-v)/26.);}
    else if(v<low){
      float t=(v+upl)/max(upl+low,.01);
      float gap=upl+low,s1=v+upl;
      vec3 c=mix(vec3($mouthIn$),vec3(.38,.13,.06),t);
      float tg=1.-ss(.45,1.,length(vec2(m.x/44.,(v-low)/max(low*.66,4.))));   // tongue
      c=mix(c,vec3(.74,.33,.21),tg*.8);
      float th=min(10.5,gap*.5);                                            // upper teeth, soft and warm
      float te=max(mth.w,ss($teeth$,gap)*$teethMax$)*(1.-ss(th-2.6,th,s1))*(1.-ss(.62,.88,abs(s)))*ss(3.,7.,gap);
      c=mix(c,vec3(1.,.87,.66)*(1.-.22*abs(s)),te*.95);
      c=mix(c,vec3(.33,.13,.08),.6*(1.-ss(0.,3.4,s1)));                      // shade under the lip
      ink=ss(0.,1.8,s1)*ss(0.,1.8,low-v)*ss(1.5,4.,gap);inkc=c;
      m.y=v<low*.4?line-1.:line+1.;
    }else{
      float d=v-low;float sh=mix(low,jaw,ss(0.,64.,d));sh*=ss(265.,120.,m.y)*ss(.35,.62,hw);m.y-=sh;}
    m.y+=mth.z*3.2*g2(vec2(m.x,m.y-16.),vec2(52.,11.))-mth.z*1.6*g2(vec2(m.x,m.y+8.),vec2(56.,10.));
    q=mc+rot(m,A);
    // eyes
    float bl=max(eye.x,eye.w*.34);
    q=lid(q,$eyeL$,bl,-1.);
    q=lid(q,$eyeR$,bl,1.);
  }
  vec3 c=texture(base,uv(q),-.6).rgb;
  c=mix(c,inkc,ink);c=mix(c,lidc,lida);
  // glasses and kippah ride the head, a little closer to us than the skin
  if(st.x>.01){vec2 k=face;float hat=ss(262.,232.,k.y);
    k.y+=mix(fac.z,fac.w,hat);k.x-=turn.x*(1.-hat)*3.;
    vec2 gp=$glass$;k=mix(gp+rot(k-gp,-st.z),k,hat);
    vec2 z=(k-$wearAt$)/$wearSz$;
    if(z.x>0.&&z.y>0.&&z.x<1.&&z.y<1.){vec4 w=texture(wear,z,-.4);w.a*=st.x;c=mix(c,w.rgb,w.a);alpha=max(alpha,w.a);}}
  // lantern light falls on him and flickers
  float L=b.r;c*=1.+L*(sec.w*.13-st.y*.30);c+=vec3(1.,.66,.22)*L*max(sec.w,0.)*.07*(1.-st.y);
  c=mix(c,vec3(dot(c,vec3(.3,.59,.11)))*vec3(.99,.97,.94),st.y*.26);
  o=vec4(clamp(c,0.,1.)*alpha,alpha);}`;
  /* the free arm: layer 0 is the sleeve (shoulder to elbow), layer 1 the forearm and hand */
  var AVS = `#version 300 es
in vec2 a;out vec2 t;out vec2 wp;uniform vec3 W;uniform vec4 box;uniform vec4 ub;uniform vec4 J0;uniform vec4 J1;uniform vec4 D0;uniform vec4 D1;uniform vec4 D2;
vec2 rot(vec2 v,float g){float c=cos(g),s=sin(g);return vec2(c*v.x-s*v.y,s*v.x+c*v.y);}
void main(){vec2 p=box.xy+a*box.zw;t=ub.xy+a*ub.zw;vec2 S=J0.xy,E=J0.zw,R=J1.xy;
  if(D1.x<.5){vec2 d=E-S;float u=dot(p-S,d)/dot(d,d);vec2 q=p-E;p=E+rot(q,D0.z*.22*smoothstep(.55,1.,u))+(D0.xy-E)*smoothstep(.1,.8,u);}
  else{vec2 d=R-E;float L=length(d);d/=L;vec2 q=p-E;float k=dot(q,d);q+=d*clamp(k,0.,L)*(D0.w-1.);
    vec2 w=d*L*D0.w;q=rot(q-w,D1.y*smoothstep(L*.78,L*1.15,k))+w;p=D0.xy+rot(q,D0.z)+D2.xy*smoothstep(0.,L,k);}
  float up=1.-smoothstep($chest$,$waist$,p.y);p+=vec2(D1.z*up+(p.x-700.)*D1.w*.0011*up,-D1.w*up);
  wp=p;vec2 n=(p-W.xy)/(W.z*vec2(1.,1.25));gl_Position=vec4(n.x*2.-1.,1.-n.y*2.,0.,1.);}`;
  var AFS = `#version 300 es
precision highp float;in vec2 t;in vec2 wp;out vec4 o;uniform sampler2D tx;uniform float dim;
void main(){vec4 c=texture(tx,t,-.5);c.a*=smoothstep(1735.,1660.,wp.y);c.rgb=mix(c.rgb,vec3(dot(c.rgb,vec3(.3,.59,.11)))*vec3(.99,.97,.94),dim*.26);o=vec4(c.rgb*c.a,c.a);}`;
  /* two paintings of the arm meet here, so the change from one to the next is never see-through */
  var CVS = '#version 300 es\nin vec2 a;out vec2 t;void main(){t=a;gl_Position=vec4(a*2.-1.,0.,1.);}';
  var CFS = `#version 300 es
precision highp float;in vec2 t;out vec4 o;uniform sampler2D tx;uniform float sh;uniform float k;
void main(){if(sh<=0.){o=texture(tx,t)*k;return;}float s=0.;for(int i=0;i<12;i++){float a=float(i)*2.4,r=.004+.0022*float(i);s+=texture(tx,t+vec2(-.008,.012)+vec2(cos(a),sin(a)*.8)*r).a;}s=s/12.*sh;o=vec4(vec3(.24,.12,.05)*s,s);}`;

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function sm(t) { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function noise(seed) { var v = []; for (var i = 0; i < 64; i++) v.push(Math.sin((i + 1) * 127.1 * seed) * 43758.5453 % 1); return function (t) { t = ((t % 64) + 64) % 64; var i = t | 0, f = sm(t - i); return v[i] * (1 - f) + v[(i + 1) % 64] * f; }; }
  function Spring(w, z) { this.x = 0; this.v = 0; this.w = w; this.z = z; }
  Spring.prototype.to = function (t, dt) { var n = Math.ceil(dt / .009), h = dt / n; while (n--) { this.v += (this.w * this.w * (t - this.x) - 2 * this.z * this.w * this.v) * h; this.x += this.v * h; } return this.x; };
  /* keyframes: [[time, value], ...] eased between */
  function key(k, t) { if (t <= k[0][0]) return k[0][1]; for (var i = 1; i < k.length; i++) if (t < k[i][0]) return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * sm((t - k[i - 1][0]) / (k[i][0] - k[i - 1][0])); return k[k.length - 1][1]; }

  /* gestures: every track is in seconds. Those that use the free arm are in the
     teacher's rig.json: which paintings the arm passes through (path), how far
     along it is (go), the swing of the forearm (fa) and of the hand (wr). */
  var G0 = {
    nod: { d: 1.15, pitch: [[0, 0], [.2, 1.5], [.45, -.35], [.68, .95], [1.1, 0]], ny: [[0, 0], [.2, 13], [.45, -2], [.68, 8], [1.1, 0]], smile: [[0, 0], [.4, .9], [1.7, 0]], brow: [[0, 0], [.16, .6], [.8, 0]] },
    tilt: { d: 2.8, roll: [[0, 0], [.75, -.085], [2, -.08], [2.75, 0]], yaw: [[0, 0], [.7, .4], [2, .35], [2.7, 0]], ny: [[0, 0], [.7, 6], [2, 5], [2.7, 0]], smile: [[0, 0], [.8, .6], [2.2, .6], [2.9, 0]], brow: [[0, 0], [.6, .9], [2.1, .6], [2.7, 0]], blink: 1.3 },
    lantern: { d: 2.1, lamp: [[0, 0], [.4, 1], [1.2, .8], [2.6, 0]], swing: [[0, 0], [.3, .06], [.7, -.05], [1.2, .03], [1.9, 0]], roll: [[0, 0], [.6, .045], [1.5, .03], [2.1, 0]], yaw: [[0, 0], [.5, .8], [1.4, .6], [2.1, 0]], pitch: [[0, 0], [.5, .5], [1.6, .2], [2.1, 0]], smile: [[0, 0], [.6, 1], [1.8, .7], [2.6, 0]] }
  };
  function vec(v, plain) { var f = v.map(function (x) { x = String(x); return x.indexOf('.') < 0 ? x + '.' : x; }); return plain ? f.join(',') : v.length === 2 ? 'vec2(' + f + ')' : 'vec2(' + f.slice(0, 2) + '),' + f.slice(2); }
  function fill(src, face) { return src.replace(/\$(\w+)\$/g, function (m, k) { var v = face[k]; if (v === undefined) throw Error('rig.json: ' + k); return Array.isArray(v) ? vec(v, k === 'teeth') : vec([v, 0]).slice(5).split(',')[0]; }); }
  /* joints of every painting of the arm, and the way from one to the next */
  function armOf(R) {
    var P = R.poses, S = R.shoulder;
    Object.keys(P).forEach(function (n) { var p = P[n], E = p.E, W = p.W, T = p.T; p.len = Math.hypot(W[0] - E[0], W[1] - E[1]); p.ang = Math.atan2(W[1] - E[1], W[0] - E[0]); p.hand = Math.atan2(T[1] - W[1], T[0] - W[0]) - p.ang; p.hand = Math.atan2(Math.sin(p.hand), Math.cos(p.hand)); p.at = [E[0] + (p.off ? p.off[0] : 0), E[1] + (p.off ? p.off[1] : 0)]; });
    function near(a, b) { return a + Math.atan2(Math.sin(b - a), Math.cos(b - a)); }
    return function (path, go) {
      var a = P[path[0]], b = a, t = 0, seg = [], tot = 0, i;
      for (i = 1; i < path.length; i++) { var p = P[path[i - 1]], q = P[path[i]]; seg.push(Math.hypot(q.at[0] - p.at[0], q.at[1] - p.at[1]) + Math.abs(near(p.ang, q.ang) - p.ang) * 330); tot += seg[i - 1]; }
      var d = go * tot, ia = path[0], ib = ia;
      for (i = 0; i < seg.length; i++) { if (d <= seg[i] || i === seg.length - 1) { ia = path[i]; ib = path[i + 1]; t = clamp(d / seg[i], 0, 1); break; } d -= seg[i]; }
      a = P[ia]; b = P[ib]; function m(x, y) { return x + (y - x) * t; }
      return { a: ia, b: ib, f: sm((t - (a.sw || b.sw || .38)) / (a.sw || b.sw ? .16 : .24)), E: [m(a.at[0], b.at[0]), m(a.at[1], b.at[1])], ang: m(a.ang, near(a.ang, b.ang)), len: m(a.len, b.len) * (1 - Math.max(a.dip || 0, b.dip || 0) * Math.sin(Math.PI * t)), hand: m(a.hand, near(a.hand, b.hand)) };
    };
  }

  function create(cv, opt) {
    var gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, powerPreference: 'low-power' });
    if (!gl) return null;
    var rig = opt.rig, face = rig.face, arm = armOf(rig.arm), G = Object.assign({}, G0, rig.gestures), WX = rig.window[0], WY = rig.window[1], WS = rig.window[2];
    var P, A, C, U = {}, UA = {}, UC = {}, vb, gb, gi, gn, fb = [], ft = [], fw = 0, tex = {}, ready = 0, dead = false, lost = false;
    function prog(v, f) { var p = gl.createProgram();[[35633, v], [35632, f]].forEach(function (s) { var h = gl.createShader(s[0]); gl.shaderSource(h, s[1]); gl.compileShader(h); if (!gl.getShaderParameter(h, 35713)) throw Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); }); gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p); return p; }
    function u(p, m, n) { n.forEach(function (k) { m[k] = gl.getUniformLocation(p, k); }); }
    var img = {};
    function upload(n) { var t = gl.createTexture(); gl.bindTexture(3553, t); gl.pixelStorei(37441, 0); gl.texImage2D(3553, 0, 6408, 6408, 5121, img[n]); gl.texParameteri(3553, 10242, 33071); gl.texParameteri(3553, 10243, 33071); gl.texParameteri(3553, 10240, 9729); if (n[0] === 'w' && n.length === 2) gl.texParameteri(3553, 10241, 9729); else { gl.generateMipmap(3553); gl.texParameteri(3553, 10241, 9987); } tex[n] = t; }
    function setup() {
      P = prog(VS, fill(FS, face)); A = prog(fill(AVS, face), AFS); C = prog(CVS, CFS); fw = 0;
      u(P, U, ['W', 'base', 'wear', 'w1', 'w2', 'head', 'turn', 'sec', 'eye', 'mth', 'fac', 'st']); u(A, UA, ['W', 'box', 'ub', 'J0', 'J1', 'D0', 'D1', 'D2', 'tx', 'dim']); u(C, UC, ['tx', 'sh', 'k']);
      vb = gl.createBuffer(); gl.bindBuffer(34962, vb); gl.bufferData(34962, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 35044);
      var v = [], ix = [], nx = 20, ny = 28, i, j; for (j = 0; j <= ny; j++) for (i = 0; i <= nx; i++) v.push(i / nx, j / ny);
      for (j = 0; j < ny; j++) for (i = 0; i < nx; i++) { var q = j * (nx + 1) + i; ix.push(q, q + 1, q + nx + 1, q + 1, q + nx + 2, q + nx + 1); }
      gb = gl.createBuffer(); gl.bindBuffer(34962, gb); gl.bufferData(34962, new Float32Array(v), 35044); gi = gl.createBuffer(); gl.bindBuffer(34963, gi); gl.bufferData(34963, new Uint16Array(ix), 35044); gn = ix.length; ft = [gl.createTexture(), gl.createTexture()]; fb = [gl.createFramebuffer(), gl.createFramebuffer()];
      gl.enableVertexAttribArray(0); gl.enable(3042); gl.blendFunc(1, 771); Object.keys(img).forEach(upload);
    }
    var names = ['base', 'wear', 'w1', 'w2', 'arms'];
    var loaded = Promise.all(names.map(function (n) { return new Promise(function (ok, no) { var i = new Image(); i.onload = function () { img[n] = i; ok(); }; i.onerror = no; i.src = opt.tex + n + '.webp'; }); })).then(function () { setup(); ready = 1; });
    cv.addEventListener('webglcontextlost', function (e) { e.preventDefault(); lost = true; }); cv.addEventListener('webglcontextrestored', function () { setup(); lost = false; });

    var S = { wear: 1, muted: false, calm: false, seen: true };
    var n1 = noise(1.3), n2 = noise(2.7), n3 = noise(3.9), n4 = noise(5.1), n5 = noise(7.7);
    var sp = { x: new Spring(9, .8), y: new Spring(10, .75), roll: new Spring(7.5, .72), yaw: new Spring(8, .8), pitch: new Spring(9, .75), sway: new Spring(3.2, .9), hx: new Spring(11, .32), hy: new Spring(12, .35), lamp: new Spring(5.2, .10), gx: new Spring(42, 1), gy: new Spring(42, 1), fa: new Spring(16, .62), wr: new Spring(13, .5), smile: new Spring(9, 1), brow: new Spring(16, .8), wear: new Spring(9, 1), dim: new Spring(7, 1), act: new Spring(6, 1) };
    var T = 0, last = 0, breath = 0, bv = 1, g = null, gt = 0, queue = [], talk = null, blinkAt = 1.6, blinkT = -9, gaze = { x: 0, y: 0, until: 2, point: 0 }, sac = { x: 0, y: 0, until: 0 }, idleAt = rnd(9, 15), lastIdle = '', lastFix = { glasses: -99, kippah: -99 }, touched = -99, shot = {}, accI = 0, hitAt = -9, px = 0, stats = { frames: 0, ms: 0 };
    sp.wear.x = 1; var o = { o: 0, w: 0, p: 0, t: 0 };
    function dec(s, i) { var a = s.charCodeAt(i | 0); return isNaN(a) ? 0 : (a > 96 ? a - 87 : a - 48) / 35; }
    function at(s, i) { if (i < 0) i = 0; var a = dec(s, i), b = dec(s, (i | 0) + 1); return a + (b - a) * (i - (i | 0)); }
    function gesture(n) { if (!G[n] || S.calm || S.still) return false; if (g) { if (g === G[n]) return false; if (gt < g.d - .35) { queue = [n]; return true; } } g = G[n]; g.name = n; gt = 0; g.bl = false; if (lastFix[n] !== undefined) lastFix[n] = T; return true; }
    function voice(el, k) { var m = opt.mouth[k]; if (!m) { talk = null; return; } talk = { el: el, m: m, k: k }; accI = 0; gaze.point = 0; gaze.x = gaze.y = 0; gaze.until = T + 1.5; }
    function hush() { talk = null; }
    function track(n) { return g && g[n] ? key(g[n], gt) : 0; }

    /* movement switched off by the family: he is here, and he is a painting */
    function rest() { g = null; queue = []; o.o = o.w = o.p = o.t = 0; return { head: [0, 0, 0, 0], turn: [0, 0, 0, 0], sec: [0, 0, 0, 0], eye: [0, 0, 0, 0], mth: [0, 0, 0, 0], fac: [0, 0, 0, 0], st: [S.wear ? 1 : 0, S.muted ? 1 : 0, 0], arm: { p: arm([rig.arm.rest], 0), fa: 0, wr: 0, sh: 0, hold: [0, 0] } }; }
    function step(dt) {
      if (S.still) return rest();
      T += dt; if (g) { gt += dt; if (g.blink && !g.bl && gt > g.blink) { g.bl = true; blinkT = T; } if (gt > g.d + .6) g = null; } if (g && gt > g.d - .35 && queue.length) { var nx = queue.shift(); g = null; gesture(nx); }
      var live = S.calm ? 0 : 1, ct = 0, on = false;
      /* ---- the voice ---- */
      var tgt = { o: 0, w: 0, p: 0, t: 0 };
      if (talk) {
        if (talk.el.paused || talk.el.ended) talk = null;
        else { on = true; ct = talk.el.currentTime; var nw = performance.now(); if (ct !== talk.ct0) { talk.ct0 = ct; talk.at0 = nw; } else ct += Math.min(.06, (nw - talk.at0) / 1000 * talk.el.playbackRate); var i = (ct + .012) * 40, m = talk.m; tgt.o = at(m.o, i); tgt.w = at(m.w, i) * 2 - 1; tgt.p = at(m.p, i); tgt.t = at(m.t, i); if (tgt.o < .02 && tgt.p < .05) tgt.w *= .3;
          while (accI < m.a.length && m.a[accI] < ct) { if (ct - m.a[accI] < .2) hitAt = T; accI++; }
          var W = m.words; talk.gap = true; for (var j = 0; j < W.length; j++) if (ct > W[j][1] - .05 && ct < W[j][2] + .12) { talk.gap = false; break; } }
      }
      var kk = 1 - Math.exp(-dt * (on ? 90 : 26)); o.o += (tgt.o - o.o) * kk; o.w += (tgt.w - o.w) * kk; o.p += (tgt.p - o.p) * kk; o.t += (tgt.t - o.t) * kk;
      var act = sp.act.to(on ? 1 : 0, dt), hit = Math.exp(-Math.pow((T - hitAt - .1) / .15, 2)) * act;
      /* ---- breath: slower at rest, a quick sip of air before he speaks ---- */
      bv = on ? 1.35 : 1 + .16 * n4(T * .07); breath += dt * bv / 4.3; var bp = breath % 1, br = (bp < .4 ? sm(bp / .4) : 1 - sm((bp - .4) / .6)) * live;
      /* ---- eyes lead, the head follows ---- */
      if (T > gaze.until) { gaze.point = 0; if (on || Math.random() < .62) { gaze.x = gaze.y = 0; gaze.until = T + rnd(1.6, 4.2); } else { gaze.x = rnd(-1, 1); gaze.y = rnd(-.5, .8); gaze.until = T + rnd(.7, 2.1); if (Math.random() < .5 && T - blinkT > .8) blinkT = T; } }
      if (T > sac.until) { sac.x = rnd(-.12, .12); sac.y = rnd(-.08, .08); sac.until = T + rnd(.35, 1.4); }
      var ex = sp.gx.to((gaze.x + sac.x) * live, dt), ey = sp.gy.to((gaze.y + sac.y + track('pitch') * .25) * live, dt);
      if (T > blinkAt) { blinkT = T; blinkAt = T + (Math.random() < .13 ? .3 : 1.7 + Math.pow(Math.random(), 1.6) * 4.6); }
      if (on && talk && talk.gap && T - blinkT > 1.7 && Math.random() < dt * 3) blinkT = T;
      var bt = T - blinkT, bl = bt < .07 ? sm(bt / .07) : bt < .105 ? 1 : bt < .25 ? 1 - sm((bt - .105) / .145) : 0; if (!live) bl = 0;
      /* ---- body: springs give every move a beginning and a settle ---- */
      var sway = sp.sway.to((n1(T * .11) * 11 + gaze.x * 3) * live, dt);
      var yaw = sp.yaw.to((n2(T * .17) * .42 + gaze.x * .75 + track('yaw') + act * n3(T * .9) * .35) * live, dt);
      var pitch = sp.pitch.to((n3(T * .15) * .3 + gaze.y * .6 + track('pitch') + hit * .85 + act * n5(T * .8) * .25) * live, dt);
      var roll = sp.roll.to((n4(T * .13) * .016 + gaze.x * .008 + track('roll') + act * n1(T * .7) * .022 + hit * .012 * (accI % 2 ? 1 : -1)) * live, dt);
      var hx = sp.x.to((yaw * 5 + sway * .5) * live, dt), hy = sp.y.to((-br * 1.2 + track('ny') + hit * 7 + act * -2.5 + o.o * -1.5) * live, dt);
      var vx = sp.x.v + roll * 0 + sp.roll.v * -260 + sp.sway.v, vy = sp.y.v;
      var lagx = sp.hx.to(clamp(-vx * .045, -9, 9), dt), lagy = sp.hy.to(clamp(-vy * .05, -7, 7), dt);
      var lamp = sp.lamp.to((track('swing') * 1.6 + n5(T * .21) * .012 - sp.sway.v * .0022 - sp.roll.v * .03) * live * (rig.swing || 1), dt);
      var smile = sp.smile.to(track('smile') + act * .12 + (S.muted ? .25 : 0), dt), brow = sp.brow.to((track('brow') + hit * .75 + act * (n2(T * .8) * .3 + .1)) * live, dt);
      var fl = live ? .28 * n1(T * 5.3) + .18 * n2(T * 11.7) + .2 : 0, dim = sp.dim.to(S.muted ? 1 : 0, dt); fl = fl * (1 - dim) + track('lamp') * 1.6;
      /* ---- idle gestures, rationed ---- */
      if (live && T > idleAt) { idleAt = T + rnd(11, 26); if (!on && !g && T - touched > 3) { var pick = rig.idle.filter(function (q) { return q !== lastIdle && !(lastFix[q] !== undefined && (!S.wear || T - lastFix[q] < 60)); }); lastIdle = pick[Math.random() * pick.length | 0]; gesture(lastIdle); } }
      return { head: [hx, hy, roll, 0], turn: [yaw, pitch, br * 11 + act * o.o * 2.5, sway], sec: [lagx, lagy, lamp, fl], eye: [bl, clamp(ex, -1, 1), clamp(ey, -1, 1), Math.max(track('squint'), smile * .55)], mth: [clamp(o.o, 0, 1), clamp(o.w, -1, 1), o.p, o.t], fac: [smile, brow, track('lift'), track('hat')], st: [sp.wear.to(S.wear ? 1 : 0, dt), dim, track('tilt')], arm: hands(sway, br, [hx, hy, roll], yaw, pitch, dt) };
    }
    /* where the free arm is now. The swing goes through springs, so the hand trails the forearm and settles after it. */
    function hands(sway, br, h, yaw, pitch, dt) {
      var on = g && g.path, go = on ? key(g.go, gt) : 0, live = S.calm ? 0 : 1, vfa = sp.fa.v;
      var fa = sp.fa.to((track('fa') + (n5(T * .17) * .014 + sway * .0009) * (1 - go)) * live, dt), wr = sp.wr.to((track('wr') - vfa * .07) * live, dt), hold = on && g.hold ? key(g.hold, gt) : 0, N = face.neck, p = arm(on ? g.path : [rig.arm.rest], go), q = rig.arm.poses[p.b], x = q.T[0] - N[0], y = q.T[1] - N[1];
      return { p: p, fa: fa, wr: wr, sh: Math.min(1, go * 5) * .2, hold: [hold * (h[0] - y * h[2] + yaw * 14), hold * (h[1] + x * h[2] + pitch * 14 - (g && g.name === 'glasses' ? track('lift') : track('hat')))] };
    }
    function bind(n, unit, loc) { gl.activeTexture(33984 + unit); gl.bindTexture(3553, tex[n]); gl.uniform1i(loc, unit); }
    function draw(s) {
      gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(16384);
      gl.useProgram(P); gl.uniform3f(U.W, WX, WY, WS); bind('base', 0, U.base); bind('wear', 1, U.wear); bind('w1', 2, U.w1); bind('w2', 3, U.w2);
      ['head', 'turn', 'sec', 'eye', 'mth', 'fac'].forEach(function (k) { gl.uniform4fv(U[k], s[k]); }); gl.uniform3fv(U.st, s.st);
      gl.bindBuffer(34962, vb); gl.vertexAttribPointer(0, 2, 5126, false, 0, 0); gl.drawArrays(5, 0, 4);
      drawArm(s);
    }
    function sprite(s, n, layer) {
      var m = s.arm, p = m.p, q = rig.arm.poses[n], b = q[layer ? 'B' : 'A'], S0 = rig.arm.shoulder; if (!b) return;
      gl.uniform4f(UA.box, b[0], b[1], b[2], b[3]); gl.uniform4f(UA.ub, b[4], b[5], b[6], b[7]); gl.uniform4f(UA.J0, S0[0], S0[1], q.E[0], q.E[1]); gl.uniform4f(UA.J1, q.W[0], q.W[1], q.T[0], q.T[1]);
      var da = p.ang - q.ang; da = Math.atan2(Math.sin(da), Math.cos(da)); gl.uniform4f(UA.D0, p.E[0], p.E[1], da + m.fa, p.len / q.len); gl.uniform4f(UA.D1, layer, Math.atan2(Math.sin(p.hand - q.hand), Math.cos(p.hand - q.hand)) + m.wr, s.turn[3], s.turn[2]); gl.uniform4f(UA.D2, m.hold[0], m.hold[1], 0, 0);
      gl.drawElements(4, gn, 5123, 0);
    }
    function drawArm(s) {
      var m = s.arm, p = m.p, two = p.a !== p.b && p.f > 0 && p.f < 1, simple = !two && !m.sh, w = cv.width, h = cv.height;
      if (!simple && fw !== w) { fw = w; gl.activeTexture(33984); for (var n = 0; n < 2; n++) { gl.bindTexture(3553, ft[n]); gl.texImage2D(3553, 0, 6408, w, h, 0, 6408, 5121, null);[10240, 10241].forEach(function (k) { gl.texParameteri(3553, k, 9729); });[10242, 10243].forEach(function (k) { gl.texParameteri(3553, k, 33071); }); gl.bindFramebuffer(36160, fb[n]); gl.framebufferTexture2D(36160, 36064, 3553, ft[n], 0); } gl.bindFramebuffer(36160, null); }
      for (var layer = 0; layer < 2; layer++) {
        if (simple) { armProgram(s); sprite(s, p.f < .5 ? p.a : p.b, layer); continue; }
        if (two) {                                              /* each painting is finished on its own first, then the two are mixed */
          gl.bindFramebuffer(36160, fb[1]); gl.clear(16384);
          [[p.a, 1 - p.f], [p.b, p.f]].forEach(function (q) { gl.bindFramebuffer(36160, fb[0]); gl.clear(16384); armProgram(s); sprite(s, q[0], layer); gl.bindFramebuffer(36160, fb[1]); gl.blendFunc(1, 1); copy(0, 0, q[1]); gl.blendFunc(1, 771); });
        } else { gl.bindFramebuffer(36160, fb[1]); gl.clear(16384); armProgram(s); sprite(s, p.f < .5 ? p.a : p.b, layer); }
        gl.bindFramebuffer(36160, null);
        if (layer && m.sh) { gl.blendFuncSeparate(772, 771, 0, 1); copy(1, m.sh, 1); gl.blendFunc(1, 771); }
        copy(1, 0, 1);
      }
    }
    function armProgram(s) { gl.useProgram(A); gl.uniform3f(UA.W, WX, WY, WS); gl.uniform1f(UA.dim, s.st[1]); gl.bindBuffer(34962, gb); gl.vertexAttribPointer(0, 2, 5126, false, 0, 0); gl.bindBuffer(34963, gi); bind('arms', 0, UA.tx); }
    function copy(n, shade, k) { gl.useProgram(C); gl.activeTexture(33984); gl.bindTexture(3553, ft[n]); gl.uniform1i(UC.tx, 0); gl.uniform1f(UC.sh, shade); gl.uniform1f(UC.k, k); gl.bindBuffer(34962, vb); gl.vertexAttribPointer(0, 2, 5126, false, 0, 0); gl.drawArrays(5, 0, 4); }
    var raf = 0, skip = 0, stillDrawn = ''; function lookKey() { return 'k' + S.wear + S.muted + cv.width; }
    function frame(now) {
      raf = requestAnimationFrame(frame); if (!ready || lost || !S.seen) { last = now; return; }
      if (S.still && stillDrawn === lookKey()) { last = now; return; } stillDrawn = S.still ? lookKey() : ''; var busy = S.still || talk || g || T - touched < 2; if (!busy && (skip ^= 1)) return;                 /* resting: every other frame is plenty */
      var dt = clamp((now - last) / 1000, .001, .05); last = now; var t0 = performance.now(); state = step(dt); draw(state); stats.frames++; stats.ms += performance.now() - t0;
    }
    var state = null; raf = requestAnimationFrame(frame);
    return {
      loaded: loaded, gesture: gesture, voice: voice, hush: hush, stats: stats,
      look: function (x, y) { gaze.x = clamp(x, -1, 1); gaze.y = clamp(y, -1, 1); gaze.until = T + 1.6; gaze.point = 1; }, touch: function () { touched = T; },
      set: function (q) { Object.assign(S, q); }, get: function () { return { talking: !!talk, gesture: g && g.name, mouth: o, S: S, state: state }; },
      size: function (w) { w = Math.round(w); if (cv.width !== w) { cv.width = w; cv.height = Math.round(w * 1.25); if (ready && state && !lost) draw(state); } },
      test: function (secs, dt) { cancelAnimationFrame(raf); for (var t = 0; t < secs; t += dt) state = step(dt); draw(state); return state; },
      raw: function (over) { state = Object.assign(step(0.0001), over); draw(state); },
      destroy: function () { cancelAnimationFrame(raf); }
    };
  }
  window.BOLK_TEACHER = { create: create };
})();
