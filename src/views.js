/* ============================================================
   Okna widoku (jak w C4D), World Axis, Workplane
   Każde okno ma własną kamerę. usePane() podstawia ją pod cam, a wymiary okna pod W, H (początek: OX, OY),
   więc pędzle i nawigacja nie muszą wiedzieć, ile okien jest na ekranie.
   ============================================================ */
function paneRect(i) { if (!quad) return [0,0,VW,VH]; const w = Math.floor((VW-2)/2), h = Math.floor((VH-2)/2), c = i&1, r = i>>1; return [c ? w+2 : 0,r ? h+2 : 0,Math.max(1,c ? VW-w-2 : w),Math.max(1,r ? VH-h-2 : h)]; }
function usePane(i) { act = i; cam = cams[i]; [OX,OY,W,H] = paneRect(i); }
function eachPane(fn) { const a = act; for (let i = 0; i < 4; i++) { usePane(i); fn(i); } usePane(a); }
const paneAt = (x, y) => (x >= paneRect(1)[0] ? 1 : 0)+(y >= paneRect(2)[1] ? 2 : 0);
function placePane() { const s = $('#cur').style, f = $('#pframe').style; s.left = f.left = OX+'px'; s.top = f.top = OY+'px'; s.width = f.width = W+'px'; s.height = f.height = H+'px'; }
function focusPane(i) { if (i === act) return; usePane(i); placePane(); ui.view(); draw(); }
const aligned = i => Math.abs(cams[i].yaw-VANG[i][0])+Math.abs(cams[i].pitch-VANG[i][1]) < 1e-4;
function resetCam() { [cam.yaw,cam.pitch] = VANG[act]; basis(); frameAll(); }
function showPanes() { root.classList.toggle('quad',quad); usePane(act); placePane(); document.querySelectorAll('.pn').forEach((b,i) => { const r = quad ? paneRect(i) : [0,0]; b.style.left = r[0]+(small() && !(i&1) ? 50 : 10)+'px'; b.style.top = r[1]+10+'px'; }); ui.view(); draw(); needHover = true; }
function setQuad(on) { if (stroke || nav) return; quad = on; eachPane(i => { if (i && !aligned(i)) resetCam(); }); showPanes(); ui.sync(); }
/* F1–F4: w 4 oknach powiększa wybrane; drugi raz ten sam widok wraca do ustawienia wyjściowego */
function setView(v) { if (stroke || nav) return; const i = VK.indexOf(v), same = !quad && act === i; quad = false; usePane(i); if (same || i && !aligned(i)) resetCam(); showPanes(); ui.sync(); }

/* ---------- Workplane: nieskończona siatka liczona na piksel; gęstość dobiera się do zoomu ---------- */
const pWp = prog(`out vec2 p; void main(){ p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.); gl_Position=vec4(p,0.,1.); }`,
`in vec2 p; uniform mat4 M; uniform vec3 E,R,U,F,O,cu,cv; uniform vec2 k; uniform float ort,st,fr,op; uniform int ax; out vec4 o;
float ln(vec2 g,vec2 f,float s){ vec2 q=g/s,w=f/s; vec2 a=(1.-min(abs(fract(q-.5)-.5)/w,1.))*(1.-smoothstep(.12,.45,w)); return max(a.x,a.y); }
void main(){ vec3 a=E,d=F+R*p.x*k.x+U*p.y*k.y; if(ort>.5){ a=E+R*p.x*k.x+U*p.y*k.y; d=F; }
 float dn=d[ax], t=(O[ax]-a[ax])/(abs(dn)<1e-6?1e-6:dn); vec3 w=a+d*t-O; vec2 g=ax==1?w.xz:ax==2?w.xy:w.zy, f=max(fwidth(g),vec2(1e-9));
 if(abs(dn)<1e-5||(ort<.5&&t<=0.)) discard;
 float l=max(max(ln(g,f,st)*fr*.5,ln(g,f,st*10.)*mix(.5,.85,fr)),ln(g,f,st*100.)*.85); vec4 c=vec4(vec3(.07,.075,.08),l*op);
 vec2 z=(1.-min(abs(g)/f/1.2,1.))*(1.-smoothstep(.3,3.,f/st/10.)); float zz=max(z.x,z.y); if(zz>.01) c=mix(c,vec4(z.y>=z.x?cu:cv,min(1.,op*1.5)),zz);
 if(c.a<.004) discard; o=c; vec4 h=M*vec4(w+O,1.); gl_FragDepth=ort>1.5?.99998:clamp(h.z/h.w*.5+.5,0.,.99998); }`);
/* kreska o stałej grubości w pikselach; wb różne od wa daje grot */
const pAx = prog(`uniform mat4 M; uniform vec3 a,b; uniform vec2 px,wd; void main(){ vec4 A=M*vec4(a,1.),B=M*vec4(b,1.); float e=.002; if(A.w<e&&B.w>e) A=mix(A,B,(e-A.w)/(B.w-A.w)); if(B.w<e&&A.w>e) B=mix(B,A,(e-B.w)/(A.w-B.w));
 vec2 d=(B.xy/B.w-A.xy/A.w)/px; float l=length(d); d=l>1e-4?d/l:vec2(1.,0.); bool q=gl_VertexID>1; vec4 P=q?B:A; P.xy+=vec2(-d.y,d.x)*(float(gl_VertexID&1)*2.-1.)*(q?wd.y:wd.x)*px*P.w; gl_Position=P; }`,`uniform vec4 col; out vec4 o; void main(){ o=col; }`);
const AXC = [[.93,.27,.22],[.42,.80,.30],[.30,.55,1]], AXH = ['#ff6a5c','#7fd65a','#6ea6ff'];
let axL = 2; const world0 = () => xf.c.map(c => -c*xf.s); // punkt 0,0,0 z pliku w układzie aplikacji
function measureAxis() { const O = world0(), b = mesh.bb, r = radius*1.5; let m = 0; for (let k = 0; k < 3; k++) m = Math.max(m,Math.abs(b[k]-O[k]),Math.abs(b[k+3]-O[k])); axL = Math.hypot(...sub(center,O)) > 4*radius ? r : Math.max(r*.8,m*1.3); }
const reach = () => Math.min(60,Math.hypot(...sub(center,world0()))+axL+.1); // dalej sięga bryła widzenia, gdy rysujemy osie
function gridStep() { const wp = cam.dist*2*Math.tan(FOV/2)/H, e = Math.log10(Math.max(1e-12,wp*7/xf.s)), n = Math.ceil(e); return { step: 10**n, fr: Math.min(1,(n-e)*1.5) }; }
function drawWorkplane(M) { const u = pWp.u, F = cam.F, k = cam.ortho ? F.findIndex(v => Math.abs(v) > .9999) : -1, flat = k >= 0, ax = flat ? k : 1, t = Math.tan(FOV/2)*(cam.ortho ? cam.dist : 1), g = gridStep(), [iu,iv] = [[2,1],[0,2],[0,1]][ax];
  gl.useProgram(pWp.p); gl.uniformMatrix4fv(u.M,false,M); gl.uniform3fv(u.E,cam.pos); gl.uniform3fv(u.R,cam.R); gl.uniform3fv(u.U,cam.U); gl.uniform3fv(u.F,F); gl.uniform3fv(u.O,world0()); gl.uniform2f(u.k,t*W/H,t); gl.uniform1f(u.ort,flat ? 2 : cam.ortho ? 1 : 0); gl.uniform1i(u.ax,ax);
  gl.uniform1f(u.st,g.step*xf.s); gl.uniform1f(u.fr,g.fr); gl.uniform1f(u.op,st.wpo); gl.uniform3fv(u.cu,AXC[iu].map(v => v*.8)); gl.uniform3fv(u.cv,AXC[iv].map(v => v*.8)); gl.bindVertexArray(vao0); gl.depthMask(false); gl.drawArrays(gl.TRIANGLES,0,3); gl.depthMask(true); }
function drawAxis(M, dpr) { const u = pAx.u, O = world0(), px = [2/(W*dpr),2/(H*dpr)], seg = (a,b,w0,w1) => { gl.uniform3fv(u.a,a); gl.uniform3fv(u.b,b); gl.uniform2f(u.wd,w0*dpr,w1*dpr); gl.drawArrays(gl.TRIANGLE_STRIP,0,4); };
  gl.useProgram(pAx.p); gl.uniformMatrix4fv(u.M,false,M); gl.uniform2fv(u.px,px); gl.bindVertexArray(vao0); gl.depthMask(false);
  for (const pass of [0,1]) { gl.depthFunc(pass ? gl.LEQUAL : gl.GREATER); for (let k = 0; k < 3; k++) { const d = [0,0,0]; d[k] = 1; const b = addS(O,d,axL), h = Math.min(axL*.3,13*wpp(b)), c = addS(O,d,axL-h); gl.uniform4f(u.col,...AXC[k],pass ? 1 : .28); seg(O,c,.9,.9); if (Math.abs(dot(d,cam.F)) < .985) seg(c,b,4.5,0); } }
  gl.depthFunc(gl.LEQUAL); gl.depthMask(true); }
/* mały znacznik osi w rogu okna i rozstaw siatki */
function gizmo() { const x0 = OX, y0 = OY+H, low = !quad || act > 1, x = x0+34+(small() && quad && !(act&1) ? 42 : 0), y = y0-(low && !small() && innerWidth > 1180 && !(act&1) ? 66 : 44), L = quad ? 19 : 23; let s = '';
  if (st.axis) s += [0,1,2].map(k => ({ k, z: cam.F[k], a: cam.R[k]*L, b: -cam.U[k]*L })).sort((a,b) => b.z-a.z).map(({ k, a, b }) => { const l = Math.hypot(a,b), e = l < 3 ? 0 : (l+8)/l; return `<path d="M${x} ${y}l${a.toFixed(1)} ${b.toFixed(1)}" stroke="${AXH[k]}"/>`+(e ? `<text x="${(x+a*e).toFixed(1)}" y="${(y+b*e+4).toFixed(1)}" fill="${AXH[k]}">${'XYZ'[k]}</text>` : ''); }).join('');
  if (st.wp) { const g = gridStep(), v = g.fr > .45 ? g.step : g.step*10; s += `<text class="gs" x="${x+(st.axis ? quad ? 36 : 40 : -22)}" y="${y+4}">${tl`Siatka: ${v >= 1 ? fmt(v) : String(+v.toPrecision(1)).replace('.',DS())}`}</text>`; } return s; }
