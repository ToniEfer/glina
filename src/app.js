/* ============================================================
   GLINA / aplikacja: WebGL2, nawigacja C4D, pióro, interfejs
   ============================================================ */
const VERSION = '0.10.1';
/*LANG*/
const root = document.documentElement;
const $ = s => document.querySelector(s), el = (t, c, h) => { const e = document.createElement(t); if (c) e.className = c; if (h !== undefined) e.innerHTML = h; return e; };
const cv = $('#cv'), gl = cv.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' });
if (!gl) { $('#fatal').hidden = false; throw new Error('Brak WebGL2'); }

/* ---------- stan ---------- */
let mesh = null, sc = null, xf = { c: [0,0,0], s: 1, lib: '' }, docName = tr('Bez nazwy'), fileHandle = null, unsaved = false;
const undoS = [], redoS = []; const small = () => root.classList.contains('phone'), undoBytes = () => small() ? 250e6 : 1500e6, maxF = () => small() ? 1500000 : MAXF; // telefon ma mniej pamięci
const BR = [ // id, nazwa, litera, opis, profil przekroju (ikona)
  ['standard','Standard','S','Wypycha powierzchnię','M2 20H9C14 20 14 8 20 8S26 20 31 20H38'],
  ['clay','Clay','C','Dokłada płaskie warstwy','M2 20H8L12 13H28L32 20H38'],
  ['buildup','ClayBuildup','B','Szybko buduje masę','M2 20H9V15H14V10H26V15H31V20H38'],
  ['move','Move','M','Przesuwa bryłę jak palcem','M2 20H8C16 20 16 6 25 6C31 6 27 20 34 20H38'],
  ['snake','SnakeHook','K','Wyciąga rogi, włosy, macki','M2 20H12C20 20 17 5 31 4C24 8 25 20 30 20H38'],
  ['inflate','Inflate','I','Pompuje wzdłuż normalnych','M2 20H11C6 12 12 6 20 6S34 12 29 20H38'],
  ['dam','DamStandard','D','Tnie ostrą bruzdę','M2 12H13C18 12 19 15 20 23C21 15 22 12 27 12H38'],
  ['crease','Crease','E','Fałda ze ściągnięciem brzegów','M2 14H9C15 9 18 9 20 22C22 9 25 9 31 14H38'],
  ['pinch','Pinch','P','Ściąga punkty, ostrzy krawędź','M2 20C13 20 19 17 20 6C21 17 27 20 38 20'],
  ['flatten','Flatten','F','Wyrównuje do płaszczyzny','M2 20C6 20 7 13 11 13H29C33 13 34 20 38 20'],
  ['polish','hPolish','H','Szlifuje tylko wypukłości','M2 21C7 21 8 12 12 11H28C32 12 33 21 38 21'],
  ['trim','TrimDynamic','T','Ścina na płasko','M2 21L9 21L15 10L29 14L32 21H38'],
  ['smooth','Smooth','W','Wygładza (Shift)','M2 16C8 16 9 13 14 13S26 15 30 14S35 16 38 16'],
  ['mask','Maska','A','Chroni przed pędzlem (Ctrl)','M2 18H10M12 18H28M30 18H38M12 18V10H28V18']
];
const st = { tool: 'standard', size: 60, s: {}, hard: {}, sym: false, inv: false, pSize: false, pStr: true, gamma: 1, stab: 0, guard: true,
  mat: 0, uvsp: .12, uvgl: 24, wire: false, flat: false, grid: false, cav: true, res: 128, smt: true, symAt: 0, mm: 100,
  mb: 'mask', mo: 1, axis: false, wp: false, wpo: .8 }; // mb: pędzel maski, mo: krycie maski na ekranie, wp: Workplane
for (const k in TOOLS) { st.s[k] = TOOLS[k].s; st.hard[k] = TOOLS[k].hard; }

/* materiały: kolor światła, kolor cienia, połysk (siła i ostrość) */
const hex = h => [1,3,5].map(i => parseInt(h.slice(i,i+2),16)/255), toHex = c => '#'+c.map(v => Math.round(Math.max(0,Math.min(1,v))*255).toString(16).padStart(2,'0')).join('');
const MATS = [['Glina',[.76,.60,.49],[.25,.15,.13],.10,18],['Wosk',[.72,.24,.17],[.19,.03,.04],.42,46],['Szary',[.70,.71,.72],[.17,.18,.20],.14,26],['Grafit',[.30,.31,.33],[.05,.05,.06],.85,90]].map(([n,base,shade,sp,g]) => ({ n, base, shade, sp, gl: g }));
const own = { hex: '#7fa3b8', sp: .3, gl: 40 }; try { Object.assign(own,JSON.parse(localStorage.getItem('glina-mat') || '{}')); } catch (e) {}
const matNow = () => st.mat < 4 ? MATS[st.mat] : st.mat === 4 ? { base: [1,1,1], shade: [.26,.27,.30], sp: st.uvsp, gl: st.uvgl } : { base: hex(own.hex), shade: hex(own.hex).map((v,i) => v*[.22,.21,.25][i]+.012), sp: own.sp, gl: own.gl };
/* zmiana koloru lub połysku na gotowym materiale zakłada z niego własny */
function editMat(k, v) { if (st.mat === 4 && k !== 'hex') st[k === 'sp' ? 'uvsp' : 'uvgl'] = v; else { if (st.mat !== 5) { const m = matNow(); if (st.mat < 4) own.hex = toHex(m.base); own.sp = m.sp; own.gl = m.gl; st.mat = 5; } own[k] = v; try { localStorage.setItem('glina-mat',JSON.stringify(own)); } catch (e) {} } ui.sync(); draw(); }

/* ---------- kamera ---------- */
const FOV = 35*Math.PI/180;
const VK = ['persp','top','right','front'], VANG = [[.6,.35],[0,Math.PI/2],[Math.PI/2,0],[0,0]];
const cams = VK.map((v,i) => ({ pos: [0,0,5], yaw: VANG[i][0], pitch: VANG[i][1], dist: 5, ortho: i > 0, R: [1,0,0], U: [0,1,0], F: [0,0,-1] }));
let cam = cams[0], act = 0, quad = false, VW = 1, VH = 1, OX = 0, OY = 0, W = 1, H = 1, center = [0,0,0], radius = 1.5;
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2], addS = (a,b,k) => [a[0]+b[0]*k,a[1]+b[1]*k,a[2]+b[2]*k], sub = (a,b) => [a[0]-b[0],a[1]-b[1],a[2]-b[2]];
function basis() { const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  cam.R = [cy,0,-sy]; cam.F = [-sy*cp,-sp,-cy*cp]; cam.U = [-sy*sp,cp,-cy*sp]; }
function ray(x, y) { const t = Math.tan(FOV/2), nx = (2*x-W)/H, ny = (H-2*y)/H;
  if (cam.ortho) { const h = cam.dist*t; let o = addS(addS(cam.pos,cam.R,nx*h),cam.U,ny*h); const back = 50; return [addS(o,cam.F,-back), cam.F]; }
  let d = addS(addS(cam.F,cam.R,nx*t),cam.U,ny*t); const l = Math.hypot(...d); return [cam.pos, [d[0]/l,d[1]/l,d[2]/l]]; }
function wpp(p) { const t = 2*Math.tan(FOV/2)/H; return cam.ortho ? cam.dist*t : Math.max(1e-4,dot(sub(p,cam.pos),cam.F))*t; }
function project(p) { const d = sub(p,cam.pos), z = cam.ortho ? cam.dist : dot(d,cam.F), k = H/2/(z*Math.tan(FOV/2)); return [W/2+dot(d,cam.R)*k, H/2-dot(d,cam.U)*k]; }
function pick(x, y) { if (!mesh) return null; const [o,d] = ray(x,y), h = mesh.raycast(...o,...d); if (h) h.d = d; return h; }
function mvp() { // projekcja * widok, kolumnami
  const { R,U,F,pos } = cam, zc = dot(sub(center,pos),F), t = Math.tan(FOV/2), a = W/H, r = st.axis ? Math.max(radius*1.05+.6,reach()) : radius*1.05+.6; let n, f, P;
  if (cam.ortho) { n = zc-r-20; f = zc+r+20; const h = cam.dist*t; P = [1/(h*a),1/h,-2/(f-n),-(f+n)/(f-n),0]; }
  else { f = Math.max(zc+r+16,.1); n = Math.max(zc-r, cam.dist*.004, .0008); P = [1/(t*a),1/t,-(f+n)/(f-n),-2*f*n/(f-n),-1]; }
  const tr = [-dot(R,pos),-dot(U,pos),dot(F,pos)], m = new Float32Array(16);
  for (let i = 0; i < 3; i++) { m[i*4] = P[0]*R[i]; m[i*4+1] = P[1]*U[i]; m[i*4+2] = P[2]*-F[i]; m[i*4+3] = P[4]*-F[i]; }
  m[12] = P[0]*tr[0]; m[13] = P[1]*tr[1]; m[14] = P[2]*tr[2]+P[3]; m[15] = cam.ortho ? 1 : -tr[2]; return m; }
function frameAll() { cam.dist = radius/Math.sin(FOV/2)*1.08*(small() ? .8 : 1)*Math.max(1,H/W); cam.pos = addS(center,cam.F,-cam.dist); draw(); }
function measure() { const b = mesh.bbox(); center = [(b[0]+b[3])/2,(b[1]+b[4])/2,(b[2]+b[5])/2]; radius = Math.hypot(b[3]-b[0],b[4]-b[1],b[5]-b[2])/2 || 1; mesh.bb = b; }

/* ---------- WebGL ---------- */
function prog(v, f) { const p = gl.createProgram(); for (const [t,s] of [[gl.VERTEX_SHADER,v],[gl.FRAGMENT_SHADER,f]]) { const o = gl.createShader(t); gl.shaderSource(o,'#version 300 es\nprecision highp float;\n'+s); gl.compileShader(o); if (!gl.getShaderParameter(o,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); gl.attachShader(p,o); }
  ['aP','aN','aM','aT'].forEach((n,i) => gl.bindAttribLocation(p,i,n)); gl.linkProgram(p); const u = {}; for (let i = 0; i < gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p,i).name; u[n] = gl.getUniformLocation(p,n); } return { p, u }; }
const pMesh = prog(`in vec3 aP,aN; in float aM; in vec2 aT; uniform mat4 M; uniform vec3 R,U,F,E; uniform float ort; out vec3 n,v,ob,on; out vec2 tc; out float k;
void main(){ gl_Position=M*vec4(aP,1.); n=vec3(dot(aN,R),dot(aN,U),-dot(aN,F)); vec3 d=ort>.5?F:aP-E; v=vec3(dot(d,R),dot(d,U),-dot(d,F)); k=aM; ob=aP; on=aN; tc=aT; }`,
`in vec3 n,v,ob,on; in vec2 tc; in float k; uniform int map; uniform sampler2D tx; uniform vec3 base,shade,t2; uniform vec4 tr; uniform float top; uniform float sp,gls; uniform bool flatS,cav; uniform float mo; out vec4 o; uniform float dpr;
void main(){ vec3 V=-normalize(v), N=normalize(n); if(flatS) N=normalize(cross(dFdx(v),dFdy(v))); if(dot(N,V)<0.) N=-N;
 vec3 L1=normalize(vec3(-.45,.75,.62)), L2=normalize(vec3(.85,-.1,.35)), Hh=normalize(L1+V);
 vec3 al=base, sh=shade;
 vec3 g=ob, a=abs(on), gx=dFdx(g), gy=dFdy(g); vec2 q=tc, qx=dFdx(tc), qy=dFdy(tc);
 if(map==3){ q=g.xy*.5+.5; qx=gx.xy*.5; qy=gy.xy*.5; }
 if(map>3){ float U=atan(g.x,g.z)/6.2831853, U2=fract(U+1.), rr=max(length(g),1e-5), vv=map==4?asin(clamp(g.y/rr,-1.,1.))/3.1415927+.5:g.y*.5+.5; float ux=dFdx(U), ux2=dFdx(U2), uy=dFdy(U), uy2=dFdy(U2); q=vec2(U+.5,vv); qx=vec2(abs(ux)<abs(ux2)?ux:ux2,dFdx(vv)); qy=vec2(abs(uy)<abs(uy2)?uy:uy2,dFdy(vv)); }
 if(map==2){ if(a.z>=a.x&&a.z>=a.y){ float s=sign(on.z); q=vec2(g.x*s,g.y); qx=vec2(gx.x*s,gx.y); qy=vec2(gy.x*s,gy.y); } else if(a.x>=a.y){ float s=-sign(on.x); q=vec2(g.z*s,g.y); qx=vec2(gx.z*s,gx.y); qy=vec2(gy.z*s,gy.y); } else { float s=-sign(on.y); q=vec2(g.x,g.z*s); qx=vec2(gx.x,gx.z*s); qy=vec2(gy.x,gy.z*s); } q=q*.5+.5; qx*=.5; qy*=.5; }
 if(map>0){ mat2 R=mat2(t2.x,-t2.y,t2.y,t2.x); vec2 p=R*(vec2(q.x,1.-q.y)-tr.xy-tr.zw*.5)/tr.zw+.5, px=R*vec2(qx.x,-qx.y)/tr.zw, py=R*vec2(qy.x,-qy.y)/tr.zw;
  vec4 t=textureGrad(tx,vec2(p.x,1.-p.y),vec2(px.x,-px.y),vec2(py.x,-py.y)); float A=t.a*top; if(t2.z<.5&&(p.x<0.||p.x>1.||p.y<0.||p.y>1.)) A=0.; al=mix(al,t.rgb,A); sh=mix(sh,t.rgb*vec3(.26,.27,.30),A); }
 vec3 c; { float d=dot(N,L1)*.5+.5; d=mix(d*d,max(dot(N,L1),0.),.35); c=mix(sh,al,d);
  c+=al*.22*max(dot(N,L2),0.)*vec3(.75,.88,1.1); c+=sp*pow(max(dot(N,Hh),0.),gls); float f=pow(1.-max(dot(N,V),0.),3.); c+=f*.16*vec3(.8,.9,1.); 
  if(cav&&!flatS){ vec3 w=normalize(n); float cu=(dFdx(w).x+dFdy(w).y)*dpr; c*=1.+clamp(cu*2.2,-.38,.25); } }
 c=mix(c,c*vec3(.30,.32,.36),clamp(k,0.,1.)*.92*mo); o=vec4(pow(c,vec3(.92)),1.); }`);
const pLine = prog(`in vec3 aP; uniform mat4 M; out vec3 w; void main(){ gl_Position=M*vec4(aP,1.); w=aP; }`,
`in vec3 w; uniform vec4 col; uniform vec3 C; uniform float fade; out vec4 o; void main(){ float a=fade>0.?smoothstep(fade,fade*.2,distance(w.xz,C.xz)):1.; o=vec4(col.rgb,col.a*a); }`);
/*LOOK*/
/*VIEWS*/
const pBg = prog(`out float y; void main(){ vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.); y=p.y*.5+.5; gl_Position=vec4(p,.99999,1.); }`,
`in float y; out vec4 o; void main(){ float d=fract(sin(dot(gl_FragCoord.xy,vec2(12.9,78.2)))*43758.5)/255.; o=vec4(mix(vec3(.245,.255,.265),vec3(.435,.45,.46),y)+d,1.); }`);
const buf = { p: gl.createBuffer(), n: gl.createBuffer(), m: gl.createBuffer(), i: gl.createBuffer(), w: gl.createBuffer(), g: gl.createBuffer(), l: gl.createBuffer(), t: gl.createBuffer(), iu: gl.createBuffer() };
const vao = gl.createVertexArray(), vaoG = gl.createVertexArray(), vao0 = gl.createVertexArray();
gl.bindVertexArray(vao); [[buf.p,3],[buf.n,3],[buf.m,1]].forEach(([b,n],i) => { gl.bindBuffer(gl.ARRAY_BUFFER,b); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i,n,gl.FLOAT,false,0,0); });
gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buf.i);
{ const g = [], n = 24, s = .25; g.push(-n*s,0,0,n*s,0,0, 0,0,-n*s,0,0,n*s);
  gl.bindVertexArray(vaoG); gl.bindBuffer(gl.ARRAY_BUFFER,buf.g); gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(g),gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0); buf.gn = g.length/3; }
gl.bindVertexArray(null);
let wireOK = false, wireN = 0, floorY = -1;
function uploadAll() {
  for (const [b,a] of [[buf.p,mesh.pos],[buf.n,mesh.nrm],[buf.m,mesh.mask]]) { gl.bindBuffer(gl.ARRAY_BUFFER,b); gl.bufferData(gl.ARRAY_BUFFER,a,gl.DYNAMIC_DRAW); }
  gl.bindVertexArray(vao); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buf.i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,mesh.tris,gl.STATIC_DRAW); gl.bindVertexArray(null);
  mesh.chunk.fill(0); wireOK = lodOK = false; seam = null; shDirty = true; const e = gl.getError(); if (e === gl.OUT_OF_MEMORY) toast('Karcie graficznej zabrakło pamięci na ten model.',6000); draw(); }
let needUp = false;
function flushUp() { const chunks = mesh.chunk; needUp = false; shDirty = true; for (let a = 0; a < chunks.length; a++) { if (!chunks[a]) continue; let b = a; while (b < chunks.length && chunks[b]) chunks[b++] = 0;
    const s = a*CH, e = Math.min(b*CH,mesh.nv);
    gl.bindBuffer(gl.ARRAY_BUFFER,buf.p); gl.bufferSubData(gl.ARRAY_BUFFER,s*12,mesh.pos,s*3,(e-s)*3);
    gl.bindBuffer(gl.ARRAY_BUFFER,buf.n); gl.bufferSubData(gl.ARRAY_BUFFER,s*12,mesh.nrm,s*3,(e-s)*3);
    gl.bindBuffer(gl.ARRAY_BUFFER,buf.m); gl.bufferSubData(gl.ARRAY_BUFFER,s*4,mesh.mask,s,e-s); a = b; } if (seam) flushSeam(); }
function buildWire() { const E = new Uint32Array(mesh.nb.length*2); let k = 0; for (let v = 0; v < mesh.nv; v++) for (let j = mesh.nbS[v]; j < mesh.nbS[v+1]; j++) if (mesh.nb[j] > v) { E[k++] = v; E[k++] = mesh.nb[j]; }
  gl.bindVertexArray(null); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buf.w); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,E.subarray(0,k),gl.STATIC_DRAW); wireN = k; wireOK = true; }
/* prawdziwe UV z pliku: na szwach punkty są zdublowane na końcu buforów */
let seam = null;
function buildSeam() { const S = mesh.splitUV(), n = S.src.length, nv = mesh.nv; S.p = new Float32Array(n*3); S.n = new Float32Array(n*3); S.m = new Float32Array(n);
  for (const [b,a,k] of [[buf.p,mesh.pos,3],[buf.n,mesh.nrm,3],[buf.m,mesh.mask,1]]) { gl.bindBuffer(gl.ARRAY_BUFFER,b); gl.bufferData(gl.ARRAY_BUFFER,(nv+n)*k*4,gl.DYNAMIC_DRAW); gl.bufferSubData(gl.ARRAY_BUFFER,0,a); }
  gl.bindBuffer(gl.ARRAY_BUFFER,buf.t); gl.bufferData(gl.ARRAY_BUFFER,S.uv,gl.STATIC_DRAW); gl.bindVertexArray(null); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buf.iu); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,S.tris,gl.STATIC_DRAW); S.uv = S.tris = null; seam = S; flushSeam(); }
function flushSeam() { const { src, p, n, m } = seam, P = mesh.pos, N = mesh.nrm, M = mesh.mask, nv = mesh.nv; if (!src.length) return; for (let i = 0; i < src.length; i++) { const v = src[i]*3, o = i*3; p[o] = P[v]; p[o+1] = P[v+1]; p[o+2] = P[v+2]; n[o] = N[v]; n[o+1] = N[v+1]; n[o+2] = N[v+2]; m[i] = M[src[i]]; }
  gl.bindBuffer(gl.ARRAY_BUFFER,buf.p); gl.bufferSubData(gl.ARRAY_BUFFER,nv*12,p); gl.bindBuffer(gl.ARRAY_BUFFER,buf.n); gl.bufferSubData(gl.ARRAY_BUFFER,nv*12,n); gl.bindBuffer(gl.ARRAY_BUFFER,buf.m); gl.bufferSubData(gl.ARRAY_BUFFER,nv*4,m); }
let lodOK = false; const ran = []; // widoczne zakresy indeksów
function buildLodBuf() { if (!mesh.lod) mesh.buildLOD(); gl.bindVertexArray(null); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buf.l); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,mesh.lod,gl.STATIC_DRAW); lodOK = true; }
function cull(M) { // odrzuca klastry poza kadrem i odwrócone tyłem
  ran.length = 0; const B = mesh.nBox, C = mesh.cone, back = mesh.clean && !mesh.boundaryEdges, E = cam.pos, F = cam.F;
  const pl = []; for (let k = 0; k < 2; k++) for (const g of [1,-1]) pl.push([M[3]+g*M[k],M[7]+g*M[4+k],M[11]+g*M[8+k],M[15]+g*M[12+k]]);
  const id = mesh.cl; for (let c = 0; c < id.length; c++) { const i = id[c], o = i*6, x = (B[o]+B[o+3])/2, y = (B[o+1]+B[o+4])/2, z = (B[o+2]+B[o+5])/2, ex = B[o+3]-x, ey = B[o+4]-y, ez = B[o+5]-z;
    let out = false; for (const p of pl) if (p[0]*x+p[1]*y+p[2]*z+p[3]+Math.abs(p[0])*ex+Math.abs(p[1])*ey+Math.abs(p[2])*ez < 0) { out = true; break; } if (out) continue;
    const sn = C[c*4+3]; if (back && sn < 1) { const ax = C[c*4], ay = C[c*4+1], az = C[c*4+2]; if (cam.ortho) { if (ax*F[0]+ay*F[1]+az*F[2] > sn) continue; } else { const dx = x-E[0], dy = y-E[1], dz = z-E[2]; if (dx*ax+dy*ay+dz*az >= sn*Math.sqrt(dx*dx+dy*dy+dz*dz)+Math.sqrt(ex*ex+ey*ey+ez*ez)) continue; } }
    ran.push(mesh.nS[i],mesh.nC[i]); }
  // sąsiednie zakresy sklejamy w jedno wywołanie
  const P = []; for (let i = 0; i < ran.length; i += 2) P.push([ran[i],ran[i+1]]); P.sort((a,b) => a[0]-b[0]); ran.length = 0;
  for (const [a,n] of P) { const k = ran.length; if (k && ran[k-2]+ran[k-1] === a) ran[k-1] += n; else ran.push(a,n); } }
let dirty = true; const draw = () => { dirty = true; };
function render() {
  const dpr = Math.min(window.devicePixelRatio||1,2), w = Math.round(VW*dpr), h = Math.round(VH*dpr); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  if (mesh && needUp) flushUp(); if (mesh && st.grid && look.sh.on && shDirty && !(stroke && mesh.nt > 4e5)) drawShadow();
  gl.viewport(0,0,w,h); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.clearColor(.1,.105,.11,1); gl.clear(gl.DEPTH_BUFFER_BIT|gl.COLOR_BUFFER_BIT);
  const a = act; let gz = ''; gl.enable(gl.SCISSOR_TEST); for (let i = 0; i < 4; i++) { if (!quad && i !== a) continue; usePane(i); const x0 = Math.round(OX*dpr), x1 = Math.round((OX+W)*dpr), y0 = Math.round(OY*dpr), y1 = Math.round((OY+H)*dpr); gl.viewport(x0,h-y1,x1-x0,y1-y0); gl.scissor(x0,h-y1,x1-x0,y1-y0);
    renderPane(dpr,perf.lod || i !== a && !!(stroke || nav) && mesh.nt > 6e5); if (mesh && (st.axis || st.wp)) gz += gizmo(); } usePane(a); gl.disable(gl.SCISSOR_TEST); if (gz !== render.gz) $('#gz').innerHTML = render.gz = gz; }
/* lod: uproszczona siatka, na czas ruchu albo w oknach, w których akurat nie pracujesz */
function renderPane(dpr, lod) {
  gl.depthMask(false); gl.useProgram(pBg.p); gl.bindVertexArray(vao0); gl.drawArrays(gl.TRIANGLES,0,3); gl.depthMask(true);
  if (!mesh) return; const M = mvp();
  if (needUp) flushUp();
  const T4 = st.mat === 4 ? tex('uvw') : texOn() ? texs.own : null, tn = texNow(), useUV = !!(T4 && mesh.uv && mesh.tuv && (tn.proj === 'auto' || tn.proj === 'uv')); if (useUV && !seam) buildSeam(); const IB = useUV ? buf.iu : buf.i, m = matNow();
  gl.useProgram(pMesh.p); let u = pMesh.u; gl.uniformMatrix4fv(u.M,false,M); gl.uniform3fv(u.R,cam.R); gl.uniform3fv(u.U,cam.U); gl.uniform3fv(u.F,cam.F); gl.uniform3fv(u.E,cam.pos);
  gl.uniform1f(u.ort,cam.ortho?1:0); { const a = tn.rot*Math.PI/180; gl.uniform1i(u.map,T4 && T4.ok ? useUV ? 1 : { flat: 3, sphere: 4, cyl: 5 }[tn.proj] || 2 : 0); gl.uniform4f(u.tr,tn.ou,tn.ov,tn.lu,tn.lv); gl.uniform3f(u.t2,Math.cos(a),Math.sin(a),tn.tile ? 1 : 0); gl.uniform1f(u.top,tn.op); } gl.uniform3fv(u.base,m.base); gl.uniform3fv(u.shade,m.shade); gl.uniform1f(u.sp,m.sp); gl.uniform1f(u.gls,m.gl); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(u.tx,0); if (T4 && T4.ok) gl.bindTexture(gl.TEXTURE_2D,T4.t); gl.uniform1i(u.flatS,st.flat); gl.uniform1i(u.cav,st.cav); gl.uniform1f(u.mo,st.mo); gl.uniform1f(u.dpr,dpr*2.5);
  if (st.wire) { gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1,1); }
  if (lod && !lodOK) buildLodBuf(); gl.bindVertexArray(vao); if (useUV) { gl.bindBuffer(gl.ARRAY_BUFFER,buf.t); gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3,2,gl.FLOAT,false,0,0); } else gl.disableVertexAttribArray(3);
  if (lod) { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buf.l); gl.drawElements(gl.TRIANGLES,mesh.lod.length,gl.UNSIGNED_INT,0); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buf.i); }
  else { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,IB); cull(M); for (let i = 0; i < ran.length; i += 2) gl.drawElements(gl.TRIANGLES,ran[i+1]*3,gl.UNSIGNED_INT,ran[i]*12); } gl.disable(gl.POLYGON_OFFSET_FILL);
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA); gl.useProgram(pLine.p); u = pLine.u; gl.uniform3fv(u.C,center);
  if (st.wire && !lod) { if (!wireOK) buildWire(); gl.uniformMatrix4fv(u.M,false,M); gl.uniform4f(u.col,.04,.05,.06,.42); gl.uniform1f(u.fade,0); gl.bindVertexArray(vao); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buf.w); gl.drawElements(gl.LINES,wireN,gl.UNSIGNED_INT,0); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,buf.i); }
  if (st.wp) drawWorkplane(M);
  if (st.grid) { const G = M.slice(); for (let i = 0; i < 4; i++) G[12+i] += M[4+i]*(floorAt()+.0015); gl.depthMask(false); drawFloor(M);
    gl.useProgram(pLine.p); gl.uniformMatrix4fv(u.M,false,G); gl.uniform1f(u.fade,6); gl.bindVertexArray(vaoG); gl.uniform4f(u.col,.85,.20,.16,.9); gl.drawArrays(gl.LINES,0,2); gl.uniform4f(u.col,.16,.38,.88,.9); gl.drawArrays(gl.LINES,2,2); gl.depthMask(true); }
  if (st.axis) drawAxis(M,dpr);
  gl.disable(gl.BLEND); gl.bindVertexArray(null);
}

/* ---------- dokument, undo ---------- */
function setMesh(m, o = {}) { if (!m.ready) m.build(); mesh = m; sc = new Sculptor(m); mesh.areaV = mesh.area(); measure(); uploadAll(); if (o.frame) { floorY = mesh.bb[1]; look.fl.h = 0; measureAxis(); eachPane(() => { basis(); frameAll(); }); } ui.info(); }
function newDoc(m, x, name) { if (!m.ready) m.build();  undoS.length = redoS.length = 0; xf = x; docName = name; fileHandle = null;
  const cx = -x.c[0]*x.s, b = m.bbox(), off = Math.abs(cx-(b[0]+b[3])/2) > .03; st.symAt = off ? (b[0]+b[3])/2 : cx; 
  ui.closeStart(); setMesh(m,{ frame: true }); st.res = Math.max(128,Math.min(1000,Math.round(Math.sqrt(m.nf/estimate(1))/8)*8)); ui.sync(); unsaved = false; ui.title(); ui.undo(); }
const size = e => e.k === 'stroke' ? e.d.idx.length*20 : e.k === 'mask' ? e.mask.byteLength : ['pos','faces','mask','tris','uv','fuv','tuv'].reduce((s,k) => s+(e.mesh[k] ? e.mesh[k].byteLength : 0),0);
function push(e) { undoS.push(e); redoS.length = 0; let b = 0; for (let i = undoS.length-1; i >= 0; i--) { b += size(undoS[i]); if (b > undoBytes() || undoS.length-i > 300) { undoS.splice(0,i+1); break; } } changed(); }
function changed() { unsaved = true; ui.title(); ui.undo(); clearTimeout(changed.t); changed.t = setTimeout(autosave,12000); }
function swapEntry(e) { // zamienia stan bieżący z zapisanym, działa w obie strony
  if (e.k === 'stroke') { const { idx, pos, mask } = e.d; for (let i = 0; i < idx.length; i++) { const v = idx[i]; for (let k = 0; k < 3; k++) { const t = mesh.pos[v*3+k]; mesh.pos[v*3+k] = pos[i*3+k]; pos[i*3+k] = t; } const t = mesh.mask[v]; mesh.mask[v] = mask[i]; mask[i] = t; }
    mesh.touchVerts(idx,idx.length); mesh.flush(); mesh.fitCones(); needUp = true; draw(); measure(); ui.info(); return e; }
  if (e.k === 'mask') { const t = mesh.mask.slice(); mesh.mask.set(e.mask); e.mask = t; mesh.chunk.fill(1); needUp = true; draw(); return e; }
}
async function history(from, to) { if (stroke || nav || busyOn) return; const e = from[from.length-1]; if (!e) return;
  if (e.k !== 'mesh') { from.pop(); to.push(swapEntry(e)); changed(); hover(); return; }
  const r = await heavy('Przywracam siatkę…','build',e.mesh,{}); if (!r) return; from.pop(); const old = mesh; setMesh(r.mesh); old.strip(); to.push({ k: 'mesh', mesh: old }); changed(); hover(); }
const undo = () => history(undoS,redoS), redo = () => history(redoS,undoS);
/* Ciężkie operacje idą do osobnego wątku, więc okno nie zamiera. */
let busyOn = false, wurl = null;
async function heavy(msg, op, m, a) { if (busyOn) return null; busyOn = true; $('#busy span').textContent = tr(msg); $('#busy i').style.transform = 'scaleX(0)'; $('#busy').hidden = false; const prog = p => { $('#busy i').style.transform = `scaleX(${p})`; };
  try { if (mesh && op !== 'build' && op !== 'open') { mesh.flush(); } const pl = m && payload(op,m); let r;
    if (!wurl) wurl = URL.createObjectURL(new Blob([$('#core').textContent],{ type: 'text/javascript' }));
    let w = null; try { w = new Worker(wurl); } catch (e) { console.warn('worker',e); }
    if (w) r = await new Promise((ok,no) => { w.onmessage = e => { const d = e.data; if (d.p !== undefined) prog(d.p); else if (d.err) no(new Error(d.err)); else ok(d.r); }; w.onerror = e => no(new Error(e.message || 'Zabrakło pamięci na tę operację.')); w.postMessage({ op, m: pl, a },op === 'open' ? [a.buf] : []); }).finally(() => w.terminate());
    else { await new Promise(k => setTimeout(k,50)); r = await runOp(op,pl,a,prog); }
    if (r.mesh) r.mesh = revive(r.mesh); return r; }
  catch (e) { console.warn(e); toast(e.name === 'DataCloneError' || e instanceof RangeError ? 'Zabrakło pamięci na tę operację.' : e.message,6000); return null; }
  finally { busyOn = false; $('#busy').hidden = true; keys.clear(); ui.nav(heldNav()); } }
async function topo(msg, op, a, none) { if (stroke || nav || busyOn) return false; const t = performance.now(), r = await heavy(msg,op,mesh,a); if (!r) return false; if (!r.mesh) { toast(none); return false; }
  const old = mesh; setMesh(r.mesh); old.strip(); push({ k: 'mesh', mesh: old }); hover(); toast(tl`${fmt(mesh.nf)} ścian w ${((performance.now()-t)/1000).toFixed(1).replace('.',DS())} s`); return true; }
const quads = () => { let c = 0; for (let f = 3; f < mesh.faces.length; f += 4) c += mesh.faces[f] === NONE ? 3 : 4; return c; };
const estimate = res => { const b = mesh.bb, d = Math.max(b[3]-b[0],b[4]-b[1],b[5]-b[2]); return mesh.areaV*res*res/(d*d)*1.5; };
function doDivide() { if (busyOn) return; const c = quads(); if (c > maxF()) return toast(tl`Po podziale byłoby ${big(c)} ścian. Limit to ${big(maxF())}.`); topo('Dzielę siatkę…','divide',{ smooth: st.smt }); }
async function doRemesh() { if (busyOn) return; const e = estimate(st.res); if (e > maxF()*1.05) return toast(tl`Wyszłoby ok. ${big(e)} ścian. Limit to ${big(maxF())}, zmniejsz rozdzielczość.`); const lost = mesh.uv || (mesh.grpNames && mesh.grpNames.length > 1); if (await topo('Przebudowuję siatkę…','remesh',{ res: st.res, symX: st.symAt }) && lost) toast('Remesh usunął UV i podział na obiekty. Ctrl+Z je przywraca.',5000); }
function doWeld() { topo('Sklejam punkty…','weld',{},'Nie ma pokrywających się punktów.'); }
function maskOp(op, add) { if (stroke || busyOn) return; const old = mesh.mask.slice(), M = mesh.mask, n = mesh.nv;
  if (op === 'inv') for (let i = 0; i < n; i++) M[i] = 1-M[i]; else if (op === 'clr') M.fill(0);
  else if (op === 'blur') for (let r = 0; r < 3; r++) { const c = M.slice(); for (let v = 0; v < n; v++) { let s = c[v], k = 1; for (let j = mesh.nbS[v]; j < mesh.nbS[v+1]; j++) { s += c[mesh.nb[j]]; k++; } M[v] = s/k; } }
  else if (op === 'set') { const S = mesh.sm[add]; for (let i = 0; i < n; i++) M[i] = S[i]/255; }
  else for (let i = 0; i < n; i++) M[i] = Math.min(1,Math.max(0,(M[i]-.5)*1.8+.5));
  push({ k: 'mask', mask: old }); mesh.chunk.fill(1); needUp = true; draw(); }
/* zapisane maski trzymamy przy siatce, więc przechodzą przez Divide, Remesh i autozapis */
function saveMask() { if (stroke || busyOn) return; const M = mesh.mask, S = new Uint8Array(mesh.nv); let any = 0; for (let i = 0; i < S.length; i++) any |= S[i] = M[i]*255+.5; if (!any) return toast('Maska jest pusta. Najpierw zamaluj fragment modelu.');
  const N = mesh.smn || []; let k = 1; while (N.includes(tl`Maska ${k}`)) k++; mesh.sm = [...(mesh.sm || []),S]; mesh.smn = [...N,tl`Maska ${k}`]; changed(); ui.sync(); toast(tl`Zapisano: ${mesh.smn[mesh.smn.length-1]}`); }
function dropMask(i) { if (stroke || busyOn) return; mesh.sm = mesh.sm.filter((_,k) => k !== i); mesh.smn = mesh.smn.filter((_,k) => k !== i); changed(); ui.sync(); }

/* ---------- pliki ---------- */
const MODEL = /\.(obj|fbx|stl|ply|glb|gltf|3mf)$/i, extOf = n => (/\.([^.]+)$/.exec(n) || ['',''])[1].toLowerCase(), OPEN_EXT = ['.obj','.fbx','.stl','.ply','.glb','.gltf','.3mf'];
const SAVE = [['obj','Wavefront OBJ','model/obj'],['stl','STL','model/stl'],['ply','Stanford PLY','model/ply'],['glb','glTF (GLB)','model/gltf-binary']];
async function openBuffer(buf, name, src) { const r = await heavy(tl`Wczytuję ${name}…`,'open',null,{ buf, ext: extOf(name) }); if (!r) return; newDoc(r.mesh,r.xf,name.replace(MODEL,'')); remember(name,src);
  if (r.skipped) toast(tl`Pominięto ${fmt(r.skipped)} uszkodzonych ścian.`); else if (mesh.nv < 5000) toast(tl`Model ma tylko ${fmt(mesh.nv)} punktów. Zagęść go: Divide (Ctrl+D) albo Remesh.`,6000); }
async function readFile(f, handle) { if (!f || busyOn || stroke) return; if (!MODEL.test(f.name)) return toast('Ten format nie jest obsługiwany. Modele: OBJ, FBX, STL, PLY, GLB, glTF, 3MF. Pędzle: PNG, JPG, WebP, ZIP.',6000); if (unsaved && !confirm(tr('Masz niezapisane zmiany. Otworzyć nowy model?'))) return; openBuffer(await f.arrayBuffer(),f.name,{ file: f, handle }); }
async function saveModel(as) { if (!mesh || stroke || busyOn) return; keys.clear();
  try { if (window.showSaveFilePicker && (as || !fileHandle)) fileHandle = await showSaveFilePicker({ suggestedName: docName+'_glina.obj', types: SAVE.map(([e,n,m]) => ({ description: n, accept: { [m]: ['.'+e] } })) }); }
  catch (e) { if (e.name === 'AbortError') return; fileHandle = null; }
  const x = fileHandle ? extOf(fileHandle.name) : 'obj', [ext,,mime] = SAVE.find(f => f[0] === x) || SAVE[0], r = await heavy(tl`Zapisuję ${ext.toUpperCase()}…`,'save',mesh,{ xf, name: docName, ext }); if (!r) return; const b = new Blob(r.parts,{ type: mime });
  try { if (fileHandle) { const w = await fileHandle.createWritable(); await w.write(b); await w.close(); remember(fileHandle.name,{ handle: fileHandle }); toast(tl`Zapisano ${fileHandle.name}`); } else { download(b,docName+'_glina.obj'); toast('Zapisano w folderze Pobrane'); } unsaved = false; ui.title(); }
  catch (e) { fileHandle = null; toast(tl`Nie udało się zapisać: ${e.message}`); } }
function download(b, n) { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = n; a.click(); setTimeout(() => URL.revokeObjectURL(a.href),60000); }
async function saveSTL() { if (stroke || busyOn) return; const open = mesh.boundaryEdges, r = await heavy(tl`Zapisuję ${'STL'}…`,'save',mesh,{ mm: st.mm, ext: 'stl', xf }); if (!r) return; download(new Blob(r.parts),docName+'.stl'); if (open) toast('Uwaga: siatka ma dziury. Remesh ją zamknie.',5000); }
const idb = () => new Promise((ok,no) => { const r = indexedDB.open('glina',1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function autosave() { if (!mesh || !unsaved) return; if (stroke || nav || busyOn) { clearTimeout(changed.t); changed.t = setTimeout(autosave,4000); return; } try { const d = await idb(), m = mesh; d.transaction('s','readwrite').objectStore('s').put({ pos: m.pos, faces: m.faces, mask: m.mask, sm: m.sm, smn: m.smn, uv: m.uv, fuv: m.fuv, grp: m.grp, grpNames: m.grpNames, ord: m.ord, clean: m.clean, xf, docName, t: Date.now() },'last'); sessionMeta = { docName, t: Date.now(), thumb: shot() }; await kv.set('lastMeta',sessionMeta); } catch (e) { console.warn('autozapis',e); } }

/* ---------- pióro, klawisze, nawigacja ---------- */
const keys = new Set(); let stroke = null, nav = null, adj = null, ptr = { x: 0, y: 0, in: false, type: 'mouse', p: 0 }, warned = 0;
const NAVK = { Digit1: 'move', Digit2: 'zoom', Digit3: 'rotate', Numpad1: 'move', Numpad2: 'zoom', Numpad3: 'rotate' };
const codeOf = e => NAVK[e.code] ? e.code : { 1: 'Digit1', 2: 'Digit2', 3: 'Digit3' }[e.key] || e.code; // sterownik tabletu bywa bez e.code
let lastPen = -1e9; const isPen = e => e.pointerType === 'pen' || performance.now()-lastPen < 1200; // boczny przycisk pióra czasem przychodzi jako mysz
let navLock = null, stick = null, fingerNav = false, fingerAsked = false; try { const v = localStorage.getItem('glina-palce'); fingerNav = v === '1'; fingerAsked = v !== null; } catch (e) {} // stałe odpowiedniki klawiszy na ekranie dotykowym
const heldNav = () => { let r = navLock; for (const k of keys) if (NAVK[k]) r = NAVK[k]; return r; };
function startNav(mode, x, y, id) { if (mode === 'rotate' && quad && cam.ortho) mode = 'move'; /* w 4 oknach rzuty zostają rzutami */ const h = pick(x,y); let Q = h && h.p; if (!Q) { const [o,d] = ray(x,y); if (mode === 'rotate') Q = center.slice(); else { const t = dot(sub(center,o),cam.F)/dot(d,cam.F); Q = addS(o,d,t > 0 ? t : cam.dist); } }
  nav = { mode, x, y, Q, id, far: 0, flip: Math.cos(cam.pitch) < -1e-6 ? -1 : 1 }; /* do góry nogami lewo i prawo zamieniają się; ustalamy to raz na pociągnięcie */ $('#pivot').hidden = mode !== 'rotate'; ui.nav(mode); movePivot(); }
function movePivot() { if (nav) { const p = project(nav.Q); $('#pivot').style.transform = `translate(${p[0]+OX}px,${p[1]+OY}px)`; } }
function doNav(x, y) { const dx = x-nav.x, dy = y-nav.y; nav.x = x; nav.y = y; if (!dx && !dy) return; nav.far += Math.abs(dx)+Math.abs(dy); const Q = nav.Q;
  if (nav.mode === 'move') { const k = wpp(Q); cam.pos = addS(addS(cam.pos,cam.R,-dx*k),cam.U,dy*k); }
  else if (nav.mode === 'zoom') zoom(Q,Math.exp(-(dx-dy)*.006));
  else { const d = sub(Q,cam.pos), a = dot(d,cam.R), b = dot(d,cam.U), c = dot(d,cam.F); cam.yaw -= dx*.0055*nav.flip; cam.pitch += dy*.0055; if (Math.abs(cam.pitch) > Math.PI) cam.pitch -= Math.sign(cam.pitch)*2*Math.PI; /* bez blokady: kamera przechodzi nad biegunem */ basis(); cam.pos = addS(addS(addS(Q,cam.R,-a),cam.U,-b),cam.F,-c); ui.view(); }
  movePivot(); draw(); }
function zoom(Q, k) { const nd = cam.dist*k; if (nd < .01 || nd > 200) return; cam.pos = addS(Q,sub(cam.pos,Q),k); cam.dist = nd; draw(); }
function endNav() { nav = null; if (quad) draw(); $('#pivot').hidden = true; ui.nav(heldNav()); hover(); }

/* Ukrywanie strzałki. macOS przy piórze potrafi zignorować cursor:none, więc podajemy przezroczysty obrazek,
   a w czasie dotyku co chwilę podmieniamy go na bliźniaczy, co zmusza system do ponownego ustawienia kursora. */
const BLANK = (() => { const c = document.createElement('canvas'); c.width = c.height = 16; return c.toDataURL(); })(), NOCUR = `url(${BLANK}) 8 8, none`; root.style.setProperty('--nc1',NOCUR); root.style.setProperty('--nc2',`url(${BLANK}) 7 7, none`);
let penFlip = 0; function touchCursor(on) { root.classList.toggle('touching',on); if (on) root.classList.toggle('flip'); }
window.addEventListener('pointerdown',e => { if (e.pointerType === 'pen' || e.target === cv && isPen(e)) touchCursor(true); },true);
window.addEventListener('pointermove',e => { if (!root.classList.contains('touching')) return; if (!e.buttons) return touchCursor(false); const n = performance.now(); if (n-penFlip > 90) { penFlip = n; root.classList.toggle('flip'); } },true);
for (const t of ['pointerup','pointercancel','blur']) window.addEventListener(t,() => touchCursor(false),true);
const mirP = p => [2*st.symAt-p[0],p[1],p[2]], mirD = d => [-d[0],d[1],d[2]];
function pressure(e) { return e.pointerType === 'pen' ? Math.pow(Math.max(.001,e.pressure),st.gamma) : 1; }
function beginStroke(e) { const key = e.ctrlKey||e.metaKey, mod = key || stick === 'mask', eraser = (e.buttons & 32) !== 0; let tool = st.tool, inv = st.inv !== (e.altKey || eraser);
  if (mod) { tool = maskId(); if (key) inv = e.altKey || eraser; } else if (e.shiftKey || stick === 'smooth') tool = 'smooth';
  const def = TOOLS[tool], tid = tool; tool = def.base || tool; stroke = { tool, tid, def, sm: def.k || 1, stamp: !!def.cb && def.cb.mode === 'stempel' && tool !== 'move' && tool !== 'snake', inv, mod, q: [], last: null, sk: 1, tgt: null, hit: false, x0: e.clientX, y0: e.clientY, far: 0, id: e.pointerId, pen: e.pointerType === 'pen', t0: performance.now() }; sc.guard = st.guard; sc.begin();
  const [x,y] = loc(e); stroke.fx = x; stroke.fy = y; if (def.area) { stroke.area = [[x,y]]; stroke.hit = !!pick(x,y); return; }
  if (tool === 'move' || tool === 'snake') { const h = pick(x,y); if (h) { stroke.hit = true; stroke.c = h.p; stroke.r = Math.max(1,st.size)*wpp(h.p); stroke.lx = x; stroke.ly = y; if (tool === 'move') grab(h.p,stroke.r); } }
  if (stroke.stamp) { const h = pick(x,y); if (h) { stroke.hit = true; stroke.c = h.p; stroke.dv = h.d; stroke.lv = new Uint32Array(0); } }
  sample(e); }
function sample(e) { const [x,y] = loc(e); stroke.far = Math.max(stroke.far,Math.hypot(e.clientX-stroke.x0,e.clientY-stroke.y0)); stroke.q.push([x,y,pressure(e)]); }
function grab(c, r) { const L = new Map(), hard = st.hard[stroke.tid], lut = stroke.def.lut, P = mesh.pos; const g = (c,side) => { const n = mesh.sphere(...c,r); for (let i = 0; i < n; i++) { const v = mesh.q[i], q = Math.hypot(P[v*3]-c[0],P[v*3+1]-c[1],P[v*3+2]-c[2])/r, w = lut ? (q < 1 ? lut[q*63|0] : 0) : falloff(q,hard); if (w <= 0) continue; let a = L.get(v); if (!a) L.set(v,a = [0,0]); a[side] = w; } };
  g(c,0); if (st.sym) g(mirP(c),1); const n = L.size; stroke.g = { idx: new Uint32Array(n), w: new Float32Array(n*2), o: new Float32Array(n*3), n }; let i = 0;
  for (const [v,a] of L) { stroke.g.idx[i] = v; stroke.g.w[i*2] = a[0]; stroke.g.w[i*2+1] = a[1]; for (let k = 0; k < 3; k++) stroke.g.o[i*3+k] = P[v*3+k]; sc.keep(v); i++; } stroke.g.lv = mesh.hit.slice(0,mesh.nh); mesh.nh = 0; }
function screenDelta(c, dx, dy) { const k = wpp(c); return addS(addS([0,0,0],cam.R,dx*k),cam.U,-dy*k); }
function axis(S, ang) { const a = ang*Math.PI/180; return addS(addS([0,0,0],cam.R,Math.cos(a)),cam.U,Math.sin(a)); }
function dabs(tool, c, d, r, s, inv, mv) { const S = stroke, D = S.def, hd = st.hard[S.tid]; sc.sk = S.sk*S.sm; let op = null, om = null;
  if (D.al || D.lut || D.blur) { let ta = null; if (D.al) { const b = D.cb; ta = axis(S,b.ang+(S.stamp ? S.dir : b.rot === 'losowa' ? Math.random()*360 : b.rot === 'slad' ? S.dir || 0 : 0)); } op = { al: D.al, lut: D.lut, blur: D.blur, ta }; om = { al: D.al, lut: D.lut, blur: D.blur, ta: ta && mirD(ta), mir: true }; }
  const n = sc.dab(tool,c,d,r,s,inv,hd,mv,op); if (st.sym) sc.dab(tool,mirP(c),mirD(d),r,s,inv,hd,mv && mirD(mv),om); if (tool === 'mask') return n; sc.commit(); return n; }
/* stempel: środek w miejscu dotknięcia, pociągnięcie ustala rozmiar i obrót; każda klatka liczy się od stanu wyjściowego */
function stamp(x, y) { const S = stroke, dx = x-S.fx, dy = y-S.fy, px = Math.hypot(dx,dy); if (px < 4) return; const R = sc.rec, P = mesh.pos;
  for (let i = 0; i < R.n; i++) { const v = R.idx[i]; P[v*3] = R.pos[i*3]; P[v*3+1] = R.pos[i*3+1]; P[v*3+2] = R.pos[i*3+2]; if (S.tool === 'mask') { mesh.mask[v] = R.mask[i]; mesh.chunk[v>>>12] = 1; } }
  if (S.lv.length) { mesh.touch(S.lv,S.lv.length,0); mesh.flush(); } S.dir = Math.atan2(-dy,dx)*180/Math.PI; S.r = px*wpp(S.c); S.sm = S.tool === 'mask' ? 1.25 : 8;
  const n = dabs(S.tool,S.c,S.dv,S.r,st.s[S.tid]*S.sm,S.inv); S.lv = mesh.pend.slice(0,mesh.np); dense(n); refresh(); }
function dense(n) { const S = stroke; if (S.warn || warned > 5 || S.tool === 'mask' && !S.def.al) return; if (n < 12 || S.def.al && n < 2500) { S.warn = 1; warned++; toast(S.def.al ? 'Tekstura potrzebuje gęstszej siatki pod pędzlem. Divide (Ctrl+D) albo Remesh z większą liczbą oczek.' : 'Siatka jest za rzadka na ten pędzel. Divide (Ctrl+D) albo Remesh (Ctrl+R).',4500); } }
function dabAt(x, y, p) { const S = stroke, B = S.def.cb; let js = 1, jr = 1; if (B) { if (B.jit) { const a = Math.random()*6.2832, q = Math.sqrt(Math.random())*B.jit*st.size; x += Math.cos(a)*q; y += Math.sin(a)*q; } jr = 1-Math.random()*B.jsize*.85; js = 1-Math.random()*B.jstr; } const h = pick(x,y); if (!h) return; if (!S.r) S.k = wpp(h.p); S.hit = true; const press = S.pen;
  const r = st.size*S.k*(press && st.pSize ? .15+.85*p : 1)*jr; S.r = r; const s = st.s[S.tid]*(press && st.pStr ? p : 1)*S.sk*S.sm*js; const n = dabs(S.tool,h.p,h.d,r,s,S.inv);
  dense(n); }
function process(all) { const S = stroke, t0 = performance.now(); if (!S) return; if (S.touch && !all && t0-S.t0 < 70 && S.far < 8) return; // chwila na drugi palec
  if (S.area) { for (const q of S.q) S.area.push([q[0],q[1]]); S.q.length = 0; drawArea(S); return; }
  if (S.stamp) { const q = S.q.pop(); S.q.length = 0; if (q && S.c) { stamp(q[0],q[1]); perf.brush = performance.now()-t0; } return; }
  if (S.tool === 'move') { const q = S.q.pop(); S.q.length = 0; if (!q || !S.g) return; const d = screenDelta(S.c,q[0]-S.fx,q[1]-S.fy), G = S.g, P = mesh.pos;
    for (let i = 0; i < G.n; i++) { const v = G.idx[i], a = G.w[i*2], b = G.w[i*2+1], k = (1-mesh.mask[v])*st.s[S.tid]/(a+b); P[v*3] = G.o[i*3]+(a*a-b*b)*d[0]*k; P[v*3+1] = G.o[i*3+1]+(a*a+b*b)*d[1]*k; P[v*3+2] = G.o[i*3+2]+(a*a+b*b)*d[2]*k; }
    mesh.touch(G.lv,G.lv.length,0); refresh(); return; }
  // Budżet czasu na klatkę: gdy pędzel nie nadąża, rozrzedzamy dotknięcia i wzmacniamy każde z nich.
  const end = all ? Infinity : t0+perf.budget; let late = false;
  for (;;) { if (!S.tgt) { const q = S.q.shift(); if (!q) break; const f = 1-st.stab*.93; S.fx += (q[0]-S.fx)*f; S.fy += (q[1]-S.fy)*f; S.tgt = [S.fx,S.fy,q[2]]; } if (walk(...S.tgt,end)) S.tgt = null; else { late = true; break; } if (performance.now() > end) { late = S.q.length > 0; break; } }
  S.sk = late ? Math.min(1.6,S.sk*1.1) : Math.max(1,S.sk*.97); const t1 = performance.now(); refresh(); const t2 = performance.now(); perf.brush = t2-t0; perf.budget = Math.max(11,Math.min(30,t2-t1)); }
function refresh() { if (mesh.flush()) { needUp = true; draw(); } else if (stroke && stroke.tool === 'mask') { needUp = true; draw(); } }
function walk(x, y, p, end) { const S = stroke;
  if (S.tool === 'snake') { if (!S.hit) return true; const D = Math.hypot(x-S.lx,y-S.ly), step = Math.max(1.5,st.size*S.def.sp)*S.sk, n = Math.floor(D/step); if (!n) return true; const dx = (x-S.lx)/D*step, dy = (y-S.ly)/D*step;
    for (let i = 0; i < n; i++) { const mv = screenDelta(S.c,dx,dy).map(v => v*st.s[S.tid]); dabs('snake',S.c,cam.F,S.r*(S.pen && st.pSize ? .15+.85*p : 1),1,false,mv); S.c = addS(S.c,mv,1); S.lx += dx; S.ly += dy; if (performance.now() > end) return i === n-1; } return true; }
  if (!S.last) { S.last = [x,y,p]; if (S.def.al && S.def.cb.rot === 'slad') S.wait = true; else dabAt(x,y,p); return true; }
  for (let guard = 0; guard < 4000; guard++) { const [lx,ly,lp] = S.last, D = Math.hypot(x-lx,y-ly), rp = st.size*(S.pen && st.pSize ? .15+.85*p : 1), step = Math.max(1.2,rp*S.def.sp)*S.sk; if (D < step) return true; const t = step/D; if (S.def.al) { const g = Math.atan2(ly-y,x-lx)*180/Math.PI; if (S.wait) { S.wait = false; S.dir = g; dabAt(lx,ly,lp); } else { let q = g-S.dir; q -= Math.round(q/360)*360; S.dir = S.dir === undefined ? g : S.dir+q*.35; } } S.last = [lx+(x-lx)*t,ly+(y-ly)*t,lp+(p-lp)*t]; dabAt(...S.last); if (performance.now() > end) return false; } return true; }
function endStroke(quiet) { const S = stroke; if (!S) return; if (st.stab > 0 && S.q.length) { const l = S.q[S.q.length-1]; for (let i = 0; i < 12; i++) S.q.push(l); } process(true); if (S.area) applyArea(S); if (S.wait) { S.wait = false; S.dir = 0; dabAt(...S.last); refresh(); } const d = sc.end(); stroke = null; if (S.tool === 'mask') { needUp = true; draw(); }
  if (d) { push({ k: 'stroke', d }); if (S.tool !== 'mask') { mesh.fitCones(); measure(); ui.info(); draw(); } } else if (S.mod && !S.hit && !quiet) maskOp(S.far > 8 ? 'clr' : 'inv'); hover(); }

/* lasso i prostokąt: kształt rysujemy jako obraz i dla każdego punktu sprawdzamy, czy w niego trafia (na wylot) */
const areaPts = S => { const l = S.area[S.area.length-1]; return S.def.area === 'rect' ? [[S.fx,S.fy],[l[0],S.fy],l,[S.fx,l[1]]] : S.area; };
function drawArea(S) { $('#lasso').setAttribute('points',S && S.far > 3 ? areaPts(S).map(p => p[0].toFixed(1)+','+p[1].toFixed(1)).join(' ') : ''); $('#lasso').setAttribute('class',S && S.inv ? 'inv' : ''); }
function applyArea(S) { drawArea(null); if (S.far < 8) return; const w = Math.ceil(W), h = Math.ceil(H), c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d',{ willReadFrequently: true }); g.beginPath(); areaPts(S).forEach((p,i) => i ? g.lineTo(p[0],p[1]) : g.moveTo(p[0],p[1])); g.closePath(); g.fill(); const A = g.getImageData(0,0,w,h).data;
  const m = mvp(), P = mesh.pos, K = mesh.mask, s = st.s[S.tid]*(S.inv ? -1 : 1)/255, sx = 2*st.symAt, at = (x,y,z) => { const q = m[3]*x+m[7]*y+m[11]*z+m[15]; if (q <= 0) return 0; const a = ((m[0]*x+m[4]*y+m[8]*z+m[12])/q*.5+.5)*W|0, b = (.5-(m[1]*x+m[5]*y+m[9]*z+m[13])/q*.5)*H|0; return a < 0 || b < 0 || a >= w || b >= h ? 0 : A[(b*w+a)*4+3]; };
  for (let v = 0; v < mesh.nv; v++) { const x = P[v*3], y = P[v*3+1], z = P[v*3+2]; let a = at(x,y,z); if (st.sym && a < 255) a = Math.max(a,at(sx-x,y,z)); if (!a) continue; S.hit = true; const k = Math.max(0,Math.min(1,K[v]+a*s)); if (k === K[v]) continue; sc.keep(v); K[v] = k; mesh.chunk[v>>>12] = 1; } }
const idle = () => !stroke && !nav && !adj && !fingers.size;
const loc = e => { const r = cv.getBoundingClientRect(), x = e.clientX-r.left, y = e.clientY-r.top; if (quad && idle()) focusPane(paneAt(x,y)); return [x-OX,y-OY]; };
cv.addEventListener('pointerdown', e => { if (e.pointerType === 'touch' || !mesh || busyOn) return; e.preventDefault(); document.activeElement && document.activeElement.blur(); ui.closePop(); if (stroke || nav) return; adj = null;
  try { cv.setPointerCapture(e.pointerId); } catch (_) {} const [x,y] = loc(e), k = heldNav();
  if (k) startNav(k,x,y,e.pointerId); else if (e.button === 1 && !isPen(e)) { startNav('move',x,y,e.pointerId); nav.mid = true; } else if (e.button === 1 || e.button === 2 && isPen(e)) startNav('move',x,y,e.pointerId); else if (e.button === 2 && !e.ctrlKey) startNav(e.altKey ? 'zoom' : 'rotate',x,y,e.pointerId); else { beginStroke(e); touchCursor(true); } setPtr(e); });
/* przejście z rysowania do nawigacji bez odrywania pióra; świeżo zaczęty ślad znika */
function toNav(mode) { const S = stroke, id = S.id; if (S.area || performance.now()-S.t0 < 250) cancelStroke(); else endStroke(true); startNav(mode,ptr.x,ptr.y,id); }
function cancelStroke() { drawArea(null); mesh.flush(); const d = sc.end(); stroke = null; if (d) swapEntry({ k: 'stroke', d }); touchCursor(false); }
cv.addEventListener('pointermove', e => { if (e.pointerType === 'touch') return; setPtr(e);
  if (nav) { if (e.buttons === 0 && e.pointerId === nav.id) endNav(); else doNav(ptr.x,ptr.y); return; }
  if (stroke && e.pointerId === stroke.id && stroke.pen && (e.buttons & 6)) { toNav('move'); return; }
  if (stroke) { if (e.pointerId !== stroke.id) return; const c = e.getCoalescedEvents ? e.getCoalescedEvents() : []; (c.length ? c : [e]).forEach(sample); needHover = true; return; }
  if (adj) { const d = ptr.x-adj.x; if (adj.k === 'KeyS') setSize(adj.v*Math.exp(d*.006)); else if (adj.k === 'KeyU') setS(adj.v+d*.003); else setHard(adj.v+d*.003); }
  needHover = true; });
const up = e => { if (e.pointerType === 'touch') return; if (nav && (e.pointerId === nav.id || e.type === 'pointerup' && e.buttons === 0)) { const t = nav.mid && nav.far < 4 && e.type === 'pointerup'; endNav(); if (t) setQuad(!quad); /* środkowy klik jak w C4D: jedno okno albo cztery */ } else if (stroke && e.pointerId === stroke.id) endStroke(); setPtr(e); };
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('lostpointercapture', up);
cv.addEventListener('pointerleave', () => { if (!stroke && !nav) { ptr.in = false; hover(); } });
cv.addEventListener('contextmenu', e => e.preventDefault()); cv.addEventListener('auxclick', e => e.preventDefault());
cv.addEventListener('wheel', e => { e.preventDefault(); if (!mesh || stroke) return; const [x,y] = loc(e), h = pick(x,y), [o,d] = ray(x,y); perf.moved = performance.now(); zoom(h ? h.p : addS(o,d,dot(sub(center,o),cam.F)/dot(d,cam.F)),Math.exp(Math.max(-120,Math.min(120,e.deltaY*(e.deltaMode ? 30 : 1)))*.0016)); needHover = true; }, { passive: false });
function setPtr(e) { if (e.pointerType === 'pen') lastPen = performance.now(); document.documentElement.classList.toggle('pen-on',isPen(e)); const [x,y] = loc(e); ptr = { x, y, in: true, type: e.pointerType, p: e.pressure }; ui.pen(e); }
let needHover = false;
function hover() { needHover = false; const A = $('#ring'), B = $('#ring2'), C = $('#ring3'), D = $('#dot'); const x = adj ? adj.x0 : ptr.x, y = adj ? adj.y0 : ptr.y; const pen = document.documentElement.classList.contains('pen-on'), hide = flat => { for (const q of [A,B,C,D]) q.setAttribute('visibility','hidden'); if (!pen || !ptr.in) return; // systemowy kursor jest ukryty, więc poza modelem rysujemy własny znak
    if (flat) { let s = ''; for (let i = 0; i < 48; i++) s += (x+Math.cos(i*Math.PI/24)*st.size).toFixed(1)+','+(y+Math.sin(i*Math.PI/24)*st.size).toFixed(1)+' '; B.setAttribute('points',s); B.setAttribute('visibility','visible'); $('#cur').setAttribute('class',invNow() ? 'inv' : ''); } if (flat || !nav) { D.setAttribute('cx',x); D.setAttribute('cy',y); D.setAttribute('visibility','visible'); } };
  if (!ptr.in || nav || heldNav() || !mesh) { hide(); cv.style.cursor = nav || heldNav() ? 'grab' : 'default'; return; }
  if (TOOLS[cur()].area) { hide(); cv.style.cursor = 'crosshair'; return; }
  const h = stroke && stroke.c ? { p: stroke.stamp ? stroke.c : stroke.tool === 'move' ? addS(stroke.c,screenDelta(stroke.c,ptr.x-stroke.fx,ptr.y-stroke.fy),1) : stroke.c, n: cam.F.map(v => -v) } : pick(x,y); if (!h) { hide(true); cv.style.cursor = 'crosshair'; return; } cv.style.cursor = NOCUR;
  let n = h.n; if (!n) { n = [0,0,0]; for (let k = 0; k < 3; k++) { const v = mesh.tris[h.tri*3+k]*3; n = [n[0]+mesh.nrm[v],n[1]+mesh.nrm[v+1],n[2]+mesh.nrm[v+2]]; } }
  const l = Math.hypot(...n)||1; n = n.map(v => v/l); let a = Math.abs(n[1]) < .9 ? [n[2],0,-n[0]] : [0,-n[2],n[1]]; const al = Math.hypot(...a); a = a.map(v => v/al); const b = [n[1]*a[2]-n[2]*a[1],n[2]*a[0]-n[0]*a[2],n[0]*a[1]-n[1]*a[0]];
  const tool = cur(), r = stroke && stroke.stamp && stroke.r ? stroke.r : st.size*wpp(h.p), poly = (c,r,f) => { let s = ''; for (let i = 0; i < 48; i++) { const t = i*Math.PI/24, q = project(f(addS(addS(c,a,Math.cos(t)*r),b,Math.sin(t)*r))); s += q[0].toFixed(1)+','+q[1].toFixed(1)+' '; } return s; };
  A.setAttribute('points',poly(h.p,r,p => p)); B.setAttribute('points',poly(h.p,r*Math.max(.12,st.hard[tool]*.8+.1),p => p)); if (st.sym) C.setAttribute('points',poly(h.p,r,mirP)); const q = project(h.p); D.setAttribute('cx',q[0]); D.setAttribute('cy',q[1]);
  for (const q of [A,B,D]) q.setAttribute('visibility','visible'); C.setAttribute('visibility',st.sym ? 'visible' : 'hidden'); $('#cur').setAttribute('class',invNow() ? 'inv' : (TOOLS[tool].base || tool) === 'mask' ? 'mask' : tool === 'smooth' ? 'smooth' : ''); }
/* czy pędzel działa teraz odwrotnie; Smooth nie ma odwrotności */
const invNow = () => (TOOLS[cur()].base || cur()) !== 'smooth' && (stroke ? stroke.inv : keys.has('Ctrl') && stick !== 'mask' ? keys.has('Alt') : st.inv !== keys.has('Alt'));
const maskId = () => TOOLS[st.mb] ? st.mb : 'mask', shelfId = t => MB.has(t) ? 'mask' : CB.has(t) && CB.get(t).draft ? shelfId(CB.get(t).from) : t; // pędzle maski siedzą na półce pod jednym przyciskiem
const cur = () => stroke ? stroke.tid : keys.has('Ctrl') || stick === 'mask' ? maskId() : keys.has('Shift') || stick === 'smooth' ? 'smooth' : st.tool;

window.addEventListener('keydown', e => { if (e.target.matches && e.target.matches('input:not([type=color]),select')) { if (e.key === 'Enter' || e.key === 'Escape') e.target.blur(); return; }
  const mod = e.ctrlKey||e.metaKey, c = codeOf(e); keys[e.altKey ? 'add' : 'delete']('Alt'); keys[mod ? 'add' : 'delete']('Ctrl'); keys[e.shiftKey ? 'add' : 'delete']('Shift'); needHover = true; ui.active();
  if (mod) { const f = { KeyZ: () => e.shiftKey ? redo() : undo(), KeyY: redo, KeyS: () => saveModel(e.shiftKey), KeyO: pickFile, KeyD: doDivide, KeyR: doRemesh, KeyI: () => maskOp('inv') }[c === 'KeyZ' || c === 'KeyY' ? (e.key.toLowerCase() === 'y' ? 'KeyY' : e.key.toLowerCase() === 'z' ? 'KeyZ' : c) : c]; if (f) { e.preventDefault(); if (!busyOn && (!e.repeat || c === 'KeyZ')) f(); } return; }
  if (c === 'AltLeft' || c === 'AltRight' || c === 'F1' || c === 'F2' || c === 'F3' || c === 'F4' || c === 'F5' && !e.shiftKey || c === 'Tab' || c === 'Space') { if (c !== 'Tab' || !document.activeElement || document.activeElement === document.body) e.preventDefault(); }
  if (NAVK[c] && !ui.popOpen()) { if (keys.has(c)) return; keys.add(c); if (stroke) toNav(NAVK[c]); else if (nav) startNav(NAVK[c],ptr.x,ptr.y,nav.id); else ui.nav(NAVK[c]); return; } // przed testem powtórzeń: po utracie fokusu klawisz wraca sam
  if (e.repeat) return;
  if (ui.popOpen()) { if (c === 'Escape') return ui.closePop(); const b = BR.find(b => 'Key'+b[2] === c), o = b ? null : [...CB.values()].find(b => 'Key'+b.key === c); if (b || o) { setTool(b ? b[0] : o.id); ui.closePop(); return; } }
  if (stroke || nav) return;
  if ((c === 'KeyS' || c === 'KeyU' || c === 'KeyO') && !adj) { adj = { k: c, x: ptr.x, x0: ptr.x, y0: ptr.y, v: c === 'KeyS' ? st.size : c === 'KeyU' ? st.s[st.tool] : st.hard[st.tool] }; return; }
  const f = { KeyB: ui.openPop, KeyX: () => { st.sym = !st.sym; ui.sync(); toast(st.sym ? 'Symetria X włączona' : 'Symetria X wyłączona'); }, KeyI: () => { st.inv = !st.inv; ui.sync(); showPeek(); }, KeyF: fullscreen, KeyH: frameAll, KeyW: () => { st.wire = !st.wire; ui.sync(); draw(); }, KeyG: () => { st.grid = !st.grid; lookChanged(); ui.sync(); },
    BracketLeft: () => setSize(st.size/1.15), BracketRight: () => setSize(st.size*1.15), F1: () => setView('persp'), F2: () => setView('top'), F3: () => setView('right'), F4: () => setView('front'), F5: () => { if (!e.shiftKey) setQuad(!quad); }, Digit4: () => setQuad(!quad), Numpad4: () => setQuad(!quad), Tab: () => { if (document.activeElement === document.body) { document.body.classList.toggle('clean'); resize(); } }, Slash: () => ui.help(), Escape: () => { closeMenus(); $('#help').close(); ui.closeStart(); } }[c]; if (f) f(); });
window.addEventListener('keyup', e => { keys.delete(codeOf(e)); if (e.key === 'Meta') for (const k in NAVK) keys.delete(k); // macOS gubi keyup przy Cmd
  keys[e.altKey ? 'add' : 'delete']('Alt'); keys[e.ctrlKey||e.metaKey ? 'add' : 'delete']('Ctrl'); keys[e.shiftKey ? 'add' : 'delete']('Shift'); if (adj && e.code === adj.k) adj = null; if (!nav) ui.nav(heldNav()); needHover = true; ui.active(); });
window.addEventListener('blur', () => { keys.clear(); adj = null; ui.nav(heldNav()); ui.active(); needHover = true; });
document.addEventListener('visibilitychange', () => { if (document.hidden) autosave(); });
window.addEventListener('beforeunload', e => { if (unsaved) { autosave(); e.preventDefault(); e.returnValue = ''; } });
window.addEventListener('dragover', e => e.preventDefault()); window.addEventListener('drop', e => { e.preventDefault(); const F = [...e.dataTransfer.files], o = F.find(f => MODEL.test(f.name)); const it = [...e.dataTransfer.items].find(i => i.kind === 'file' && i.getAsFileSystemHandle); if (o) { const hp = F.length === 1 && it ? it.getAsFileSystemHandle().catch(() => null) : null; (async () => readFile(o,hp && await hp))(); } else if (F.length) brushFiles(F); });
$('#file').onchange = e => { readFile(e.target.files[0]); e.target.value = ''; };

/* ---------- interfejs ---------- */
async function fullscreen() { try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch (e) { toast('Przeglądarka nie pozwoliła na pełny ekran.'); } }
document.addEventListener('fullscreenchange', () => { const on = !!document.fullscreenElement, b = $('#full'); b.setAttribute('aria-pressed',on); fullTitle(); resize(); });
function fullTitle() { const b = $('#full'); b.title = b.ariaLabel = tr(document.fullscreenElement ? 'Zamknij pełny ekran (F)' : 'Pełny ekran (F)'); }
const big = n => n < 1000 ? fmt(n) : n < 1e6 ? fmt(Math.round(n/1e3))+(LANG === 'pl' ? ' tys.' : 'K') : (n/1e6).toFixed(1).replace('.',DS())+(LANG === 'pl' ? ' mln' : 'M');
const fmt = n => Math.round(n).toLocaleString(LOC());
function toast(t, ms = 3200) { const b = $('#toast'); b.textContent = tr(t); b.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => b.classList.remove('on'),ms); }
const syncs = [];
function brushTitles() { document.querySelectorAll('[data-t]').forEach(b => { b.title = tl`${tr(BR.find(q => q[0] === b.dataset.b)[1])}: ${tr(b.dataset.t)} (B, potem ${b.dataset.k})`+(b.parentElement.id === 'blist' ? '.'+tr(' Podwójne kliknięcie otwiera edycję.') : ''); }); }
/* menu w pasku: otwiera i zamyka je kliknięcie, więc działa też z piórem */
function closeMenus(but) { document.querySelectorAll('.menu>button[aria-expanded=true]').forEach(b => { if (b !== but) b.setAttribute('aria-expanded',false); }); }
document.querySelectorAll('.menu').forEach(m => { const b = m.firstElementChild; b.onclick = () => { const v = b.getAttribute('aria-expanded') !== 'true'; closeMenus(); b.setAttribute('aria-expanded',v); b.blur(); }; m.lastElementChild.addEventListener('click',e => { if (e.target.closest('button')) closeMenus(); }); });
window.addEventListener('pointerdown',e => { if (!e.target.closest || !e.target.closest('.menu')) closeMenus(); },true);
/* suwak jak w C4D: nazwa, pole z wartością do wpisania, prowadnica z uchwytem */
function slider(par, label, o) { const e = el('div','sl','<span></span><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false"><div class="tr" tabindex="0" role="slider"><u><i></i></u></div>'), [nm,inp,tr] = e.children; nm.textContent = label; inp.setAttribute('aria-label',label); tr.setAttribute('aria-label',label); e.title = o.tip || label;
  const pw = o.pow || 1, lim01 = t => Math.max(0,Math.min(1,t)), clampV = v => Math.max(o.min,Math.min(o.max,v)), to = v => Math.pow(lim01((v-o.min)/(o.max-o.min)),1/pw), from = t => o.min+(o.max-o.min)*Math.pow(lim01(t),pw), kk = () => typeof o.k === 'function' ? o.k() : o.k || (o.fmt === pct ? 100 : 1), show = () => o.fmt ? o.fmt(o.get()) : fmt(o.get());
  let editing = false; const s = () => { const v = o.get(), t = show(); e.style.setProperty('--t',to(v)); if (!editing) inp.value = t; tr.setAttribute('aria-valuenow',+(v*kk()).toFixed(3)); tr.setAttribute('aria-valuetext',t); }; syncs.push(s);
  const put = v => { o.set(clampV(v)); s(); }, at = x => { const q = tr.getBoundingClientRect(); let v = from((x-q.left-7)/(q.width-14)); if (o.step) v = Math.round(v/o.step)*o.step; put(v); };
  tr.onpointerdown = ev => { ev.preventDefault(); if (document.activeElement) document.activeElement.blur(); tr.setPointerCapture(ev.pointerId); at(ev.clientX); tr.onpointermove = m => at(m.clientX); }; tr.onpointerup = tr.onpointercancel = () => { tr.onpointermove = null; };
  const nudge = d => { if (o.step) put(o.get()+d*o.step); else put(from(to(o.get())+d*.01)); };
  tr.onkeydown = k => { const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[k.key]; if (d) { k.preventDefault(); k.stopPropagation(); nudge(d); } };
  const raw = () => String(+(o.get()*kk()).toFixed(3)).replace('.',DS()); let typed = false;
  const commit = () => { if (!typed) return; typed = false; const v = parseFloat(inp.value.replace(/[\s\u00a0]/g,'').replace(',','.')); if (Number.isFinite(v)) put(o.step >= 1 ? Math.round(v/kk()) : v/kk()); };
  inp.onfocus = () => { editing = true; typed = false; inp.value = raw(); inp.select(); }; inp.onpointerup = ev => { if (inp.selectionStart === inp.selectionEnd && !typed) { ev.preventDefault(); inp.select(); } }; inp.oninput = () => { typed = true; }; inp.onblur = () => { commit(); editing = false; s(); };
  inp.onkeydown = k => { k.stopPropagation(); if (k.key === 'Enter') { k.preventDefault(); inp.blur(); } else if (k.key === 'Escape') { typed = false; inp.blur(); } else if (k.key === 'ArrowUp' || k.key === 'ArrowDown') { k.preventDefault(); commit(); nudge(k.key === 'ArrowUp' ? 1 : -1); inp.value = raw(); inp.select(); } };
  if (o.min < 0) inp.inputMode = 'text'; /* klawiatura liczbowa w telefonie nie ma minusa */ par.append(e); s(); }
function toggle(par, label, get, set, tip) { const e = el('button','tg',`<i></i>${label}`); if (tip) e.title = tip; const s = () => { e.setAttribute('aria-pressed',get()); }; syncs.push(s); e.onclick = () => { set(!get()); s(); draw(); e.blur(); }; par.append(e); s(); }
function button(par, label, fn, tip, cls) { const e = el('button','bt '+(cls||''),label); if (tip) e.title = tip; e.onclick = () => { fn(); e.blur(); }; par.append(e); return e; }
const pct = v => Math.round(v*100)+PC();
const keepOwn = () => { const b = CB.get(st.tool); if (b && !b.draft) saveBrushes(); };
function setTool(t) { if (t === 'mask') t = maskId(); if (edS && edS.id !== t) leaveEd(); if (MB.has(t) || CB.has(t) && CB.get(t).base === 'mask' && !CB.get(t).draft) st.mb = t; st.tool = t; ui.sync(); ui.active(); needHover = true; }
function setSize(v) { st.size = Math.max(2,Math.min(500,v)); ui.sync(); showPeek(); needHover = true; } function setS(v) { st.s[st.tool] = Math.max(0,Math.min(1,v)); ui.sync(); keepOwn(); showPeek(); } function setHard(v) { st.hard[st.tool] = Math.max(0,Math.min(.95,v)); ui.sync(); keepOwn(); showPeek(); needHover = true; }
const ui = {
  sync() { syncs.forEach(f => f()); ui.active(); }, active() { const t = shelfId(cur()); document.querySelectorAll('[data-b]').forEach(b => b.classList.toggle('on',b.dataset.b === t)); document.body.classList.toggle('inv',invNow()); const i = $('#inv'); if (i) i.setAttribute('aria-pressed',st.inv !== keys.has('Alt')); },
  title() { $('#name').textContent = docName+(unsaved ? ' *' : ''); document.title = docName+(unsaved ? ' *' : '')+' · Glina'; }, undo() { $('#undo').disabled = !undoS.length; $('#redo').disabled = !redoS.length; },
  info() { syncs.forEach(f => f()); const b = mesh.bb, d = k => { const v = (b[k+3]-b[k])/xf.s; return v >= 100 ? v.toFixed(0) : v.toFixed(2).replace('.',DS()); }; $('#info').innerHTML = `<dt>${tr('Punkty')}</dt><dd>${fmt(mesh.nv)}</dd><dt>${tr('Ściany')}</dt><dd>${fmt(mesh.nf)}</dd><dt>${tr('Wymiary')}</dt><dd>${d(0)} × ${d(1)} × ${d(2)}</dd><dt>${tr('Siatka')}</dt><dd class="${mesh.boundaryEdges ? 'warn' : ''}">${mesh.boundaryEdges ? tr('otwarta') : tr('szczelna')}</dd><dt>UV</dt><dd>${mesh.uv ? tr('zachowane') : tr('brak')}</dd>`; },
  view() { const k = !act || aligned(act) ? VK[act] : null; document.querySelectorAll('[data-v]').forEach(b => b.classList.toggle('on',b.dataset.v === k)); $('#quad').setAttribute('aria-pressed',quad); }, nav(m) { document.querySelectorAll('[data-nav]').forEach(b => b.classList.toggle('on',b.dataset.nav === m)); needHover = true; },
  pen(e) { const pen = e.pointerType === 'pen', p = pen ? Math.pow(e.pressure,st.gamma) : e.buttons ? 1 : 0; $('#pen').textContent = pen ? tl`Pióro ${Math.round(p*100)+PC()}` : tr('Mysz'); $('#penbar').style.transform = `scaleX(${pen ? p : 0})`; },
  popOpen: () => !$('#pop').hidden, closePop() { $('#pop').hidden = true; }, openPop() { const p = $('#pop'), r = $('#view').getBoundingClientRect(); p.hidden = false; p.style.left = Math.max(8,Math.min(r.width-p.offsetWidth-8,ptr.x+OX-p.offsetWidth/2))+'px'; p.style.top = Math.max(8,Math.min(r.height-p.offsetHeight-8,ptr.y+OY-p.offsetHeight/2))+'px'; },
  help() { $('#help').showModal(); }, closeStart() {}
};
{ const icon = d => `<svg viewBox="0 0 40 28" aria-hidden="true"><path d="${d} V28 H2Z" class="f"/><path d="${d}"/></svg>`;
  for (const [id,n,k,t,d] of BR) for (const host of ['#blist','#pop']) { const b = el('button','br',icon(d)+`<span>${n}</span>`+(host === '#pop' ? `<kbd>${k}</kbd>` : '')); b.dataset.b = id; b.dataset.t = t; b.dataset.k = k; b.onclick = () => brushClick(id,host,b); $(host).append(b); }
  const top = $('#shelf'); slider(top,'Rozmiar',{ min: 2, max: 500, pow: 2, get: () => st.size, set: setSize, fmt: v => Math.round(v)+' px', tip: 'Przytrzymaj S i przesuń pióro' }); slider(top,'Siła',{ min: 0, max: 1, get: () => st.s[st.tool], set: setS, k: 100, fmt: pct, tip: 'Przytrzymaj U i przesuń pióro' }); slider(top,'Twardość',{ min: 0, max: .95, get: () => st.hard[st.tool], set: setHard, k: 100, fmt: pct, tip: 'Przytrzymaj O i przesuń pióro' }); const pill = (label, id, fn, tip) => { const b = el('button','pl',label); b.id = id; b.title = tip; b.onclick = () => { fn(); ui.sync(); needHover = true; b.blur(); }; top.append(b); return b; }; pill('Odwrotność','inv',() => { st.inv = !st.inv; showPeek(); },'Zamienia wypukłe na wklęsłe. Klawisz I, a chwilowo Alt.'); const sy = pill('Symetria X','sym',() => { st.sym = !st.sym; },'Klawisz X'); syncs.push(() => sy.setAttribute('aria-pressed',st.sym));
  const tel = isPhone(), PK = tel ? 'glina-panele-tel' : 'glina-panele', all = []; let folded = {}; try { folded = JSON.parse(localStorage.getItem(PK) || '{}') || {}; } catch (e) {}
  const sec = (t, open) => { const s = el('section','fold'), h = el('button','sh',`<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.500l3 3 3-3"/></svg>${t}`), b = el('div','sb'), set = v => { h.setAttribute('aria-expanded',v); b.hidden = !v; }; set(folded[t] === undefined ? open && !tel : !!folded[t]); all.push({ b, h, set, t }); h.onclick = () => { const v = b.hidden; if (v && root.classList.contains('phone')) for (const q of all) { q.set(false); folded[q.t] = false; } set(v); folded[t] = v; try { localStorage.setItem(PK,JSON.stringify(folded)); } catch (e) {} h.blur(); }; s.append(h,b); $('#side').append(s); return b; }, box = (p, on) => { const g = el('div','sb'); p.append(g); syncs.push(() => { g.hidden = !on(); }); return g; }, row = p => { const r = el('div','row'); p.append(r); return r; },
    sub = (p, t) => { const h = el('button','sh in',`<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.500l3 3 3-3"/></svg>${t}`), b = el('div','sb'), set = v => { h.setAttribute('aria-expanded',v); b.hidden = !v; }; set(!!folded[t]); h.onclick = () => { set(b.hidden); folded[t] = !b.hidden; try { localStorage.setItem(PK,JSON.stringify(folded)); } catch (e) {} h.blur(); }; p.append(h,b); return b; }; // zwijana grupa wewnątrz sekcji
  let s = sec('Siatka',true); s.append(Object.assign(el('dl'),{ id: 'info' })); button(s,'Divide <kbd>Ctrl D</kbd>',doDivide,'Dzieli każdą ścianę na cztery. Zachowuje UV i obiekty.','w'); toggle(s,'Wygładzaj przy podziale',() => st.smt,v => st.smt = v,'Wyłącz, żeby zachować ostre krawędzie');
  slider(s,'Oczka',{ min: 32, max: 1000, pow: 1.6, step: 8, get: () => st.res, set: v => { st.res = v; ui.sync(); }, tip: 'Oczka wzdłuż najdłuższego boku' }); { const n = el('p','note'); s.append(n); syncs.push(() => { n.textContent = mesh && mesh.areaV ? tl`Po Remeshu ok. ${big(estimate(st.res))} ścian` : ''; }); } button(s,'Remesh <kbd>Ctrl R</kbd>',doRemesh,'Buduje równą siatkę, zlewa nakładające się bryły i zamyka dziury. Usuwa UV.','w'); button(s,'Sklej punkty',doWeld,'Dla plików, które pękają przy rzeźbieniu','w');
  s = sec('Maska',true); s.append(Object.assign(el('div','sb'),{ id: 'maskui' })); let r = row(s); button(r,'Odwróć',() => maskOp('inv'),'Ctrl+I albo Ctrl i dotknięcie tła'); button(r,'Wyczyść',() => maskOp('clr'),'Ctrl i pociągnięcie po tle'); r = row(s); button(r,'Rozmyj',() => maskOp('blur')); button(r,'Wyostrz',() => maskOp('sharp'));
  s = sec('Pióro',true); s.append(el('div','pen','<i id="penbar"></i><span id="pen">Mysz</span>')); toggle(s,'Palce tylko obracają widok',() => fingerNav,v => setFinger(v),'Dla pracy rysikiem na ekranie dotykowym'); s.lastChild.classList.add('only-touch'); toggle(s,'Nacisk steruje siłą',() => st.pStr,v => st.pStr = v); toggle(s,'Nacisk steruje rozmiarem',() => st.pSize,v => st.pSize = v); slider(s,'Krzywa nacisku',{ min: .4, max: 2.5, get: () => st.gamma, set: v => st.gamma = v, fmt: v => v.toFixed(2).replace('.',DS()), tip: 'Poniżej 1 miękka, powyżej 1 twarda' }); slider(s,'Stabilizacja',{ min: 0, max: 1, get: () => st.stab, set: v => st.stab = v, fmt: pct }); toggle(s,'Chroń tył cienkich form',() => st.guard,v => st.guard = v,'Pędzel nie dotyka powierzchni odwróconej od kamery');
  s = sec('Scena',true); toggle(s,'4 okna',() => quad,v => setQuad(v),'F5 albo 4, także kliknięcie środkowym przyciskiem w oknie'); const SV = k => v => { st[k] = v; lookChanged(); ui.sync(); }; toggle(s,'World Axis',() => st.axis,SV('axis'),'Osie X, Y, Z w punkcie 0,0,0 z pliku'); toggle(s,'Workplane',() => st.wp,SV('wp'),'Siatka robocza przez punkt 0,0,0. W rzutach leży w płaszczyźnie okna.'); slider(box(s,() => st.wp),'Krycie siatki',{ min: .05, max: 1, k: 100, get: () => st.wpo, set: v => { st.wpo = v; lookChanged(); }, fmt: pct });
  lookUI(sec,box,s,sub);
  s = sec('Druk 3D',false); const lab = el('label','num','Wysokość <input type="number" min="1" max="2000" value="100"> mm'); lab.querySelector('input').onchange = e => { st.mm = Math.max(1,+e.target.value||100); e.target.value = st.mm; }; s.append(lab); button(s,'Eksportuj STL',saveSTL,'Oś Z w górę, model stoi na zerze','w');
  $('#undo').onclick = e => { undo(); e.currentTarget.blur(); }; $('#redo').onclick = e => { redo(); e.currentTarget.blur(); }; $('#save').onclick = () => saveModel(false); $('#saveas').onclick = () => saveModel(true); $('#lang').onchange = e => { setLang(e.target.value); }; $('#hlp').onclick = ui.help; $('#full').onclick = () => { fullscreen(); $('#full').blur(); }; $('#help button').onclick = () => $('#help').close();
  document.querySelectorAll('[data-new]').forEach(b => b.onclick = () => { b.blur(); if (busyOn || unsaved && !confirm(tr('Masz niezapisane zmiany. Zacząć od nowej bryły?'))) return; prim(b.dataset.new); });
  document.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { setView(b.dataset.v); b.blur(); }); $('#quad').onclick = () => { setQuad(!quad); $('#quad').blur(); }; $('#fit').onclick = () => { quad ? eachPane(frameAll) : frameAll(); $('#fit').blur(); };
  document.querySelectorAll('[data-nav]').forEach(b => { let far = 0, x0 = 0, y0 = 0; b.onpointerdown = e => { e.preventDefault(); b.setPointerCapture(e.pointerId); far = 0; x0 = e.clientX; y0 = e.clientY; if (quad && b.dataset.nav === 'rotate') focusPane(0); startNav(b.dataset.nav,W/2,H/2,e.pointerId); nav.x = e.clientX; nav.y = e.clientY; }; b.onpointermove = e => { far = Math.max(far,Math.hypot(e.clientX-x0,e.clientY-y0)); if (nav && nav.id === e.pointerId) doNav(e.clientX,e.clientY); }; b.onpointercancel = endNav; b.onpointerup = e => { if (far < 6 && (e.pointerType === 'touch' || root.classList.contains('phone'))) navLock = navLock === b.dataset.nav ? null : b.dataset.nav; endNav(); }; /* stuknięcie blokuje tryb */ });
}
function prim(k) { newDoc(makePrimitive(k,{ sphere: 112, cube: 96, cylinder: 96 }[k]),{ c: [0,0,0], s: .01, lib: '' },tr({ sphere: 'Kula', cube: 'Sześcian', cylinder: 'Walec' }[k])); }
function resize() { const r = $('#view').getBoundingClientRect(); VW = Math.max(1,r.width); VH = Math.max(1,r.height); showPanes(); }
new ResizeObserver(resize).observe($('#view'));
/* Pomiar płynności: jeśli pełna siatka nie nadąża przy obracaniu, na czas ruchu rysujemy uproszczoną. */
const perf = { lod: false, slow: 0, fps: 0, brush: 0, budget: 11, last: 0, moved: 0, t: 0 };
function loop(now) { const dt = now-perf.last; perf.last = now; const drew = dirty;
  if (stroke) process(false);
  if (nav || now-perf.moved < 140) { if (nav) perf.moved = now; if (mesh && mesh.nt > 1.5e6 && !perf.lod && perf.was && dt > 30) { if (++perf.slow > 3) { perf.lod = true; draw(); } } }
  else if (perf.lod) { perf.lod = false; draw(); } if (perf.was && drew) perf.fps += (1000/Math.max(dt,1)-perf.fps)*.12; perf.was = drew;
  if (dirty) { dirty = false; render(); needHover = needHover || !!stroke; } if (needHover) hover();
  if (now-perf.t > 400 && mesh) { perf.t = now; $('#perf').textContent = tl`${big(mesh.nf)} ścian`+(perf.fps ? tl`, ${Math.min(240,Math.round(perf.fps))} kl./s` : '')+(perf.brush ? tl`, pędzel ${perf.brush.toFixed(0)} ms` : '')+(perf.lod ? tr(', podgląd uproszczony') : ''); }
  requestAnimationFrame(loop); }
/*BRUSHES*/
/*PNG*/
/*START*/
/*TOUCH*/
$('#ver').textContent = 'v'+VERSION;
resize(); prim('sphere'); ui.view(); ui.sync(); ui.active(); requestAnimationFrame(loop); peek.on = true;
openStart(); restoreTex();
capture(); $('#lang').value = LANG; applyLang();
