/* ============================================================
   GLINA / rdzeń: siatka, BVH, OBJ, Divide, Remesh, pędzle
   Bez zależności od DOM, więc da się przenieść do Electrona/workera.
   ============================================================ */
const NONE = 0xFFFFFFFF, MAXF = 5000000;

class Buf { // rosnąca tablica typowana; zwykłe tablice JS nie znoszą milionów elementów
  constructor(T, n = 65536) { this.a = new T(n); this.n = 0; }
  need(k) { if (this.n+k > this.a.length) { const b = new this.a.constructor(Math.max(this.a.length*2,this.n+k)); b.set(this.a); this.a = b; } }
  p1(x) { if (this.n === this.a.length) this.need(1); this.a[this.n++] = x; }
  p3(x,y,z) { if (this.n+3 > this.a.length) this.need(3); const a = this.a, n = this.n; a[n] = x; a[n+1] = y; a[n+2] = z; this.n = n+3; }
  p4(x,y,z,w) { if (this.n+4 > this.a.length) this.need(4); const a = this.a, n = this.n; a[n] = x; a[n+1] = y; a[n+2] = z; a[n+3] = w; this.n = n+4; }
  done() { return this.a.slice(0,this.n); }
}
const CH = 4096, CLUSTER = 24576; // porcja wysyłki na GPU, porcja rysowania

class Mesh {
  /* faces: 4 indeksy na ścianę, trójkąt ma NONE na końcu.
     Po build() trójkąty i punkty leżą w pamięci w kolejności przestrzennej,
     a ord pamięta oryginalną kolejność punktów na potrzeby zapisu. */
  constructor(pos, faces, o = {}) {
    this.pos = pos; this.faces = faces;
    this.nv = pos.length / 3; this.nf = faces.length / 4;
    this.mask = o.mask || new Float32Array(this.nv);
    this.uv = o.uv || null; this.fuv = o.fuv || null;
    this.grp = o.grp || null; this.grpNames = o.grpNames || null;
    this.sm = o.sm || null; this.smn = o.smn || null; // zapisane maski (0..255 na punkt) i ich nazwy
    this.ord = o.ord || null; this.tuv = null; this.clean = !!o.clean; this.ready = false;
  }
  build() { if (!this.nL) this.initOrder(); this.buildTopo(); this.buildGeom(); this.ready = true; return this; }
  strip() { // zostaje tylko to, czego nie da się szybko odtworzyć (undo)
    for (const k of ['triN','nrm','vtS','vt','nbS','nb','nbB','bnd','nBox','nD','nX','triLeaf','q','vSt','sSt','acc','acl','vl','hit','pend','anc','cl','cone','leafCl','chunk','lod']) this[k] = null;
    this.ready = false;
  }
  /* ---------- kolejność przestrzenna + drzewo (LBVH po kodach Mortona) ---------- */
  initOrder() {
    const { faces: F, nf, nv, pos: P } = this, LEAF = 48;
    let nt = 0; for (let f = 0; f < nf; f++) nt += F[f*4+3] !== NONE ? 2 : 1;
    const T = new Uint32Array(nt*3); let k = 0;
    for (let f = 0; f < nf*4; f += 4) { const a = F[f], c = F[f+2], d = F[f+3]; T[k++] = a; T[k++] = F[f+1]; T[k++] = c; if (d !== NONE) { T[k++] = a; T[k++] = c; T[k++] = d; } }
    let U = null; if (this.fuv) { const fu = this.fuv; U = new Uint32Array(nt*3); let q = 0; for (let f = 0; f < nf*4; f += 4) { U[q++] = fu[f]; U[q++] = fu[f+1]; U[q++] = fu[f+2]; if (F[f+3] !== NONE) { U[q++] = fu[f]; U[q++] = fu[f+2]; U[q++] = fu[f+3]; } } }
    this.nBox = null; const b = this.bbox(), sc = 1023.99/(Math.max(b[3]-b[0],b[4]-b[1],b[5]-b[2])||1)/3;
    const sp = new Uint32Array(1024); for (let i = 0; i < 1024; i++) for (let j = 0; j < 10; j++) if (i>>j&1) sp[i] |= 1<<(3*j);
    let C = new Uint32Array(nt), O = new Uint32Array(nt), C2 = new Uint32Array(nt), O2 = new Uint32Array(nt);
    for (let t = 0; t < nt; t++) { const x = T[t*3]*3, y = T[t*3+1]*3, z = T[t*3+2]*3; O[t] = t;
      C[t] = sp[(P[x]+P[y]+P[z]-3*b[0])*sc|0] | sp[(P[x+1]+P[y+1]+P[z+1]-3*b[1])*sc|0]<<1 | sp[(P[x+2]+P[y+2]+P[z+2]-3*b[2])*sc|0]<<2; }
    for (let s = 0; s < 30; s += 10) { const H = new Uint32Array(1025); for (let i = 0; i < nt; i++) H[(C[i]>>>s&1023)+1]++; for (let i = 0; i < 1024; i++) H[i+1] += H[i];
      for (let i = 0; i < nt; i++) { const c = C[i], j = H[c>>>s&1023]++; C2[j] = c; O2[j] = O[i]; } [C,C2] = [C2,C]; [O,O2] = [O2,O]; }
    C2 = O2 = null;
    const nL = new Buf(Uint32Array), nS = new Buf(Uint32Array), nC = new Buf(Uint32Array), nP = new Buf(Uint32Array);
    const node = (s,c,p) => { nL.p1(0); nS.p1(s); nC.p1(c); nP.p1(p); }; node(0,nt,0); const st = [0], leaves = [];
    while (st.length) { const i = st.pop(), s = nS.a[i], c = nC.a[i]; if (c <= LEAF) { leaves.push(i); continue; }
      const x = C[s]^C[s+c-1]; let m = s+(c>>1);
      if (x) { const bit = 1<<(31-Math.clz32(x)); let lo = s, hi = s+c-1; while (lo+1 < hi) { const q = (lo+hi)>>1; if (C[q]&bit) hi = q; else lo = q; } m = hi; }
      const l = nL.n; nL.a[i] = l; node(s,m-s,i); node(m,s+c-m,i); st.push(l+1,l); }
    this.nL = nL.done(); this.nS = nS.done(); this.nC = nC.done(); this.nP = nP.done(); this.nn = this.nL.length;
    const re = new Uint32Array(nv).fill(NONE), nT = new Uint32Array(nt*3), v0 = new Uint32Array(this.nn), v1 = new Uint32Array(this.nn); let n = 0;
    for (const l of leaves) { v0[l] = n; for (let t = this.nS[l], e = t+this.nC[l]; t < e; t++) { const o = O[t]*3; for (let j = 0; j < 3; j++) { const v = T[o+j]; if (re[v] === NONE) re[v] = n++; nT[t*3+j] = re[v]; } } v1[l] = n; }
    for (let v = 0; v < nv; v++) if (re[v] === NONE) re[v] = n++;
    if (U) { const nU = new Uint32Array(nt*3); for (let t = 0; t < nt; t++) { const o = O[t]*3; nU[t*3] = U[o]; nU[t*3+1] = U[o+1]; nU[t*3+2] = U[o+2]; } this.tuv = nU; }
    this.tris = nT; this.nt = nt; this.nV0 = v0; this.nV1 = v1;
    const Q = new Float32Array(nv*3), M = new Float32Array(nv), ord = new Uint32Array(nv);
    for (let v = 0; v < nv; v++) { const r = re[v]; Q[r*3] = P[v*3]; Q[r*3+1] = P[v*3+1]; Q[r*3+2] = P[v*3+2]; M[r] = this.mask[v]; ord[r] = this.ord ? this.ord[v] : v; }
    const G = new Uint32Array(nf*4); for (let i = 0; i < nf*4; i++) G[i] = F[i] === NONE ? NONE : re[F[i]];
    this.pos = Q; this.mask = M; this.ord = ord; this.faces = G;
    if (this.sm) this.sm = this.sm.map(s => { const r = new Uint8Array(nv); for (let v = 0; v < nv; v++) r[re[v]] = s[v]; return r; });
  }
  /* UV na punkt; na szwach dokładamy kopie punktów (src mówi, czyje to kopie). Porównujemy wartości, nie indeksy. */
  splitUV() { const { nv, tris: T, tuv: U, uv } = this, A = new Buf(Float32Array,nv*2+1024), src = new Buf(Uint32Array,1024), nxt = new Buf(Int32Array,1024), has = new Uint8Array(nv), head = new Int32Array(nv).fill(-1), I = new Uint32Array(T.length); A.n = nv*2; const E = 2e-6;
    for (let i = 0; i < T.length; i++) { const v = T[i], k = U[i], a = k === NONE ? 0 : uv[k*2], b = k === NONE ? 0 : uv[k*2+1]; if (!has[v]) { has[v] = 1; A.a[v*2] = a; A.a[v*2+1] = b; I[i] = v; continue; } if (Math.abs(A.a[v*2]-a) < E && Math.abs(A.a[v*2+1]-b) < E) { I[i] = v; continue; }
      let e = head[v]; while (e >= 0 && !(Math.abs(A.a[(nv+e)*2]-a) < E && Math.abs(A.a[(nv+e)*2+1]-b) < E)) e = nxt.a[e]; if (e < 0) { e = src.n; src.p1(v); nxt.p1(head[v]); head[v] = e; A.p1(a); A.p1(b); } I[i] = nv+e; }
    return { uv: A.done(), src: src.done(), tris: I }; }
  buildTopo() {
    const { faces: F, nf, nv, nt, tris: T, nn } = this, k = nt*3, S = new Uint32Array(nv+1); let nc = 0;
    for (let i = 0; i < k; i++) S[T[i]+1]++; for (let i = 0; i < nv; i++) S[i+1] += S[i];
    const cur = S.slice(), VT = new Uint32Array(k); for (let t = 0, i = 0; t < nt; t++) for (let j = 0; j < 3; j++) VT[cur[T[i++]]++] = t;
    this.vtS = S; this.vt = VT;
    // sąsiedzi po krawędziach wielokątów (bez przekątnych)
    const fs = new Uint32Array(nv+1); for (let i = 0; i < nf*4; i++) if (F[i] !== NONE) { fs[F[i]+1]++; nc++; } for (let i = 0; i < nv; i++) fs[i+1] += fs[i];
    const c2 = fs.slice(), vc = new Uint32Array(nc*2); // para (poprzedni, następny)
    for (let f = 0; f < nf*4; f += 4) { const m = F[f+3] === NONE ? 3 : 4; for (let c = 0; c < m; c++) { const j = c2[F[f+c]]++; vc[j*2] = F[f+(c ? c-1 : m-1)]; vc[j*2+1] = F[f+(c === m-1 ? 0 : c+1)]; } }
    const nbS = new Uint32Array(nv+1), tmp = new Uint32Array(nc*2), cnt = new Uint8Array(nc*2), bnd = new Uint8Array(nv); let st = null, n = 0, be = 0;
    for (let v = 0; v < nv; v++) { const s0 = n, a = fs[v]*2, e = fs[v+1]*2; nbS[v] = n;
      if (e-a < 48) for (let j = a; j < e; j++) { const w = vc[j]; let q = s0; while (q < n && tmp[q] !== w) q++; if (q < n) cnt[q]++; else { tmp[n] = w; cnt[n++] = 1; } }
      else { st = st || new Int32Array(nv).fill(-1); for (let j = a; j < e; j++) { const w = vc[j]; if (st[w] >= s0) cnt[st[w]]++; else { st[w] = n; tmp[n] = w; cnt[n++] = 1; } } }
      for (let j = s0; j < n; j++) if (cnt[j] === 1) { bnd[v] = 1; be++; } }
    nbS[nv] = n; this.nbS = nbS; this.nb = tmp.slice(0,n); this.nbB = cnt.slice(0,n); this.bnd = bnd; this.boundaryEdges = be/2;
    this.triN = new Float32Array(nt*3); this.nrm = new Float32Array(nv*3);
    this.q = new Uint32Array(nv); this.vSt = new Uint32Array(nv); this.stamp = 0; this.sSt = new Uint32Array(nv);
    this.acc = new Float32Array(nv*4); this.acl = new Uint32Array(nv); this.nacl = 0; this.vl = new Uint32Array(nv);
    this.nBox = new Float32Array(nn*6); this.nD = new Uint8Array(nn); this.nX = new Uint32Array(nn); this.xs = 0;
    this.hit = new Uint32Array(nn*2); this.nh = 0; this.pend = new Uint32Array(nn); this.np = 0; this.anc = new Uint32Array(nn);
    this.chunk = new Uint8Array(Math.ceil(nv/CH)||1);
    // liście trójkątów i klastry rysowania
    const tl = new Uint32Array(nt), cl = [], lc = new Uint32Array(nn), st2 = [[0,-1]];
    while (st2.length) { let [i,c] = st2.pop(); if (c < 0 && (this.nC[i] <= CLUSTER || !this.nL[i])) { c = cl.length; cl.push(i); } lc[i] = c < 0 ? 0 : c;
      if (this.nL[i]) st2.push([this.nL[i]+1,c],[this.nL[i],c]); else tl.fill(i,this.nS[i],this.nS[i]+this.nC[i]); }
    this.triLeaf = tl; this.leafCl = lc; this.cl = Uint32Array.from(cl); this.cone = new Float32Array(cl.length*4);
  }
  buildGeom() { this.calcTris(0,this.nt); const nv = this.nv; for (let v = 0; v < nv; v++) this.calcNrm(v); for (let i = this.nn-1; i >= 0; i--) this.fitNode(i); this.cone.fill(2); this.fitCones(); this.chunk.fill(1); }
  calcTris(s, e) { const P = this.pos, T = this.tris, N = this.triN;
    for (let i = s*3; i < e*3; i += 3) { const a = T[i]*3, b = T[i+1]*3, c = T[i+2]*3, ax = P[a], ay = P[a+1], az = P[a+2];
      const ux = P[b]-ax, uy = P[b+1]-ay, uz = P[b+2]-az, vx = P[c]-ax, vy = P[c+1]-ay, vz = P[c+2]-az; N[i] = uy*vz-uz*vy; N[i+1] = uz*vx-ux*vz; N[i+2] = ux*vy-uy*vx; } }
  calcNrm(v) {
    const S = this.vtS, VT = this.vt, N = this.triN; let x = 0, y = 0, z = 0;
    for (let j = S[v], e = S[v+1]; j < e; j++) { const t = VT[j]*3; x += N[t]; y += N[t+1]; z += N[t+2]; }
    const l = Math.sqrt(x*x+y*y+z*z) || 1, o = v*3, R = this.nrm; R[o] = x/l; R[o+1] = y/l; R[o+2] = z/l;
  }
  bbox() { if (this.nBox && this.nt) return Array.from(this.nBox.subarray(0,6));
    const P = this.pos, b = [1e30,1e30,1e30,-1e30,-1e30,-1e30];
    for (let i = 0; i < P.length; i += 3) { const x = P[i], y = P[i+1], z = P[i+2]; if (x < b[0]) b[0] = x; if (x > b[3]) b[3] = x; if (y < b[1]) b[1] = y; if (y > b[4]) b[4] = y; if (z < b[2]) b[2] = z; if (z > b[5]) b[5] = z; }
    return b; }
  area() { const N = this.triN; let s = 0; for (let i = 0; i < N.length; i += 3) s += Math.sqrt(N[i]*N[i]+N[i+1]*N[i+1]+N[i+2]*N[i+2]); return s/2; }
  fitNode(i) {
    const B = this.nBox, o = i*6, l = this.nL[i];
    if (l) { const a = l*6, b = a+6; for (let k = 0; k < 3; k++) { const p = B[a+k], q = B[b+k], r = B[a+3+k], s = B[b+3+k]; B[o+k] = p < q ? p : q; B[o+3+k] = r > s ? r : s; } return; }
    let x0=1e30,y0=1e30,z0=1e30,x1=-1e30,y1=-1e30,z1=-1e30; const T = this.tris, P = this.pos;
    for (let j = this.nS[i]*3, e = j+this.nC[i]*3; j < e; j++) { const v = T[j]*3, x = P[v], y = P[v+1], z = P[v+2]; if (x<x0) x0=x; if (x>x1) x1=x; if (y<y0) y0=y; if (y>y1) y1=y; if (z<z0) z0=z; if (z>z1) z1=z; }
    B[o]=x0; B[o+1]=y0; B[o+2]=z0; B[o+3]=x1; B[o+4]=y1; B[o+5]=z1;
  }
  /* stożek normalnych klastra: pozwala nie rysować tyłu modelu */
  fitCones() { const C = this.cone, N = this.triN; for (let c = 0; c < this.cl.length; c++) { if (C[c*4+3] !== 2) continue; const i = this.cl[c], s = this.nS[i]*3, e = s+this.nC[i]*3; let x=0,y=0,z=0;
      for (let j = s; j < e; j += 3) { x += N[j]; y += N[j+1]; z += N[j+2]; } const l = Math.sqrt(x*x+y*y+z*z)||1; x/=l; y/=l; z/=l; let m = 1;
      for (let j = s; j < e; j += 3) { const a = N[j], b = N[j+1], d = N[j+2], q = Math.sqrt(a*a+b*b+d*d); if (q > 0) { const w = (a*x+b*y+d*z)/q; if (w < m) m = w; } }
      C[c*4] = x; C[c*4+1] = y; C[c*4+2] = z; C[c*4+3] = m > .05 ? Math.sqrt(1-m*m)+.001 : 3; } }
  raycast(ox,oy,oz,dx,dy,dz) {
    if (!this.nt) return null;
    const B = this.nBox, ix = 1/(dx||1e-20), iy = 1/(dy||1e-20), iz = 1/(dz||1e-20), T = this.tris, P = this.pos;
    const box = i => { const o = i*6; let a = (B[o]-ox)*ix, b = (B[o+3]-ox)*ix, lo = Math.min(a,b), hi = Math.max(a,b);
      a = (B[o+1]-oy)*iy; b = (B[o+4]-oy)*iy; lo = Math.max(lo,Math.min(a,b)); hi = Math.min(hi,Math.max(a,b));
      a = (B[o+2]-oz)*iz; b = (B[o+5]-oz)*iz; lo = Math.max(lo,Math.min(a,b)); hi = Math.min(hi,Math.max(a,b));
      return hi >= Math.max(lo,0) ? Math.max(lo,0) : Infinity; };
    let best = Infinity, bt = -1; const st = [0], sd = [box(0)];
    while (st.length) {
      const i = st.pop(), d = sd.pop(); if (d >= best) continue;
      const l = this.nL[i];
      if (l) { const a = box(l), b = box(l+1);
        if (a < b) { if (b < best) { st.push(l+1); sd.push(b); } if (a < best) { st.push(l); sd.push(a); } }
        else { if (a < best) { st.push(l); sd.push(a); } if (b < best) { st.push(l+1); sd.push(b); } }
        continue; }
      for (let t = this.nS[i], e = t+this.nC[i]; t < e; t++) {
        const a = T[t*3]*3, b = T[t*3+1]*3, c = T[t*3+2]*3;
        const e1x=P[b]-P[a],e1y=P[b+1]-P[a+1],e1z=P[b+2]-P[a+2],e2x=P[c]-P[a],e2y=P[c+1]-P[a+1],e2z=P[c+2]-P[a+2];
        const px=dy*e2z-dz*e2y,py=dz*e2x-dx*e2z,pz=dx*e2y-dy*e2x, det=e1x*px+e1y*py+e1z*pz;
        if (det === 0) continue; const id = 1/det, sx=ox-P[a],sy=oy-P[a+1],sz=oz-P[a+2], u=(sx*px+sy*py+sz*pz)*id;
        if (u < -1e-6 || u > 1.000001) continue;
        const qx=sy*e1z-sz*e1y,qy=sz*e1x-sx*e1z,qz=sx*e1y-sy*e1x, v=(dx*qx+dy*qy+dz*qz)*id;
        if (v < -1e-6 || u+v > 1.000001) continue;
        const tt=(e2x*qx+e2y*qy+e2z*qz)*id; if (tt > 0 && tt < best) { best = tt; bt = t; }
      }
    }
    return bt < 0 ? null : { t: best, tri: bt, p: [ox+dx*best, oy+dy*best, oz+dz*best] };
  }
  /* punkty w kuli -> this.q; trafione liście dopisuje do this.hit (to dokładnie te, których trójkąty się zmienią) */
  sphere(cx,cy,cz,r) {
    const B = this.nBox, r2 = r*r, P = this.pos, Q = this.q, L = this.nL, H = this.hit; let n = 0; const st = [0];
    while (st.length) {
      const i = st.pop(), o = i*6;
      let x = B[o]-cx, y = B[o+1]-cy, z = B[o+2]-cz, w; if (x < 0) { w = cx-B[o+3]; x = w > 0 ? w : 0; } if (y < 0) { w = cy-B[o+4]; y = w > 0 ? w : 0; } if (z < 0) { w = cz-B[o+5]; z = w > 0 ? w : 0; }
      if (x*x+y*y+z*z > r2) continue; const l = L[i]; if (l) { st.push(l+1,l); continue; }
      if (this.nh < H.length) H[this.nh++] = i;
      for (let v = this.nV0[i], e = this.nV1[i]; v < e; v++) { const a = P[v*3]-cx, b = P[v*3+1]-cy, c = P[v*3+2]-cz; if (a*a+b*b+c*c < r2) Q[n++] = v; }
    }
    return n;
  }
  closest(px,py,pz,maxD,out) { // najbliższy punkt powierzchni; out=[x,y,z,maska]
    const B = this.nBox, T = this.tris, P = this.pos, M = this.mask, L = this.nL, st = CS, sd = CD; let best = maxD*maxD, ok = false, n = 1; st[0] = 0; sd[0] = 0;
    while (n) {
      const i = st[--n]; if (sd[n] >= best) continue; const l = L[i];
      if (l) { let o = l*6, x = Math.max(B[o]-px,0,px-B[o+3]), y = Math.max(B[o+1]-py,0,py-B[o+4]), z = Math.max(B[o+2]-pz,0,pz-B[o+5]); const a = x*x+y*y+z*z; o += 6; x = Math.max(B[o]-px,0,px-B[o+3]); y = Math.max(B[o+1]-py,0,py-B[o+4]); z = Math.max(B[o+2]-pz,0,pz-B[o+5]); const b = x*x+y*y+z*z;
        if (a < b) { if (b < best) { st[n] = l+1; sd[n++] = b; } if (a < best) { st[n] = l; sd[n++] = a; } } else { if (a < best) { st[n] = l; sd[n++] = a; } if (b < best) { st[n] = l+1; sd[n++] = b; } } continue; }
      for (let t = this.nS[i]*3, e = t+this.nC[i]*3; t < e; t += 3) { const A = T[t], Bv = T[t+1], C = T[t+2], a=A*3,b=Bv*3,c=C*3;
        let q = P[a], w0 = P[b], w1 = P[c], g = px-(q > w0 ? (q > w1 ? q : w1) : (w0 > w1 ? w0 : w1)); if (g < 0) { g = (q < w0 ? (q < w1 ? q : w1) : (w0 < w1 ? w0 : w1))-px; if (g < 0) g = 0; } let e2 = g*g; if (e2 >= best) continue;
        q = P[a+1]; w0 = P[b+1]; w1 = P[c+1]; g = py-(q > w0 ? (q > w1 ? q : w1) : (w0 > w1 ? w0 : w1)); if (g < 0) { g = (q < w0 ? (q < w1 ? q : w1) : (w0 < w1 ? w0 : w1))-py; if (g < 0) g = 0; } e2 += g*g; if (e2 >= best) continue;
        q = P[a+2]; w0 = P[b+2]; w1 = P[c+2]; g = pz-(q > w0 ? (q > w1 ? q : w1) : (w0 > w1 ? w0 : w1)); if (g < 0) { g = (q < w0 ? (q < w1 ? q : w1) : (w0 < w1 ? w0 : w1))-pz; if (g < 0) g = 0; } e2 += g*g; if (e2 >= best) continue;
        const d = ptTri(px,py,pz,P[a],P[a+1],P[a+2],P[b],P[b+1],P[b+2],P[c],P[c+1],P[c+2]);
        if (d < best) { best = d; ok = true; const u=PT[0], v=PT[1], w=1-u-v; for (let k=0;k<3;k++) out[k] = P[a+k]*w+P[b+k]*u+P[c+k]*v; out[3] = M[A]*w+M[Bv]*u+M[C]*v; if (out.length > 4) { out[4] = A; out[5] = Bv; out[6] = C; out[7] = u; out[8] = v; } } }
    }
    return ok;
  }
  /* liście do przeliczenia; pudełka rosną od razu o d, dokładne dopasowanie robi flush() raz na klatkę */
  touch(list, n, d) { const D = this.nD, B = this.nBox, X = this.nX, s = ++this.xs;
    for (let k = 0; k < n; k++) { let i = list[k]; if (!D[i]) { D[i] = 1; this.pend[this.np++] = i; } if (d) while (X[i] !== s) { X[i] = s; const o = i*6; B[o]-=d; B[o+1]-=d; B[o+2]-=d; B[o+3]+=d; B[o+4]+=d; B[o+5]+=d; if (!i) break; i = this.nP[i]; } } }
  touchVerts(idx, n) { const D = this.nD; for (let i = 0; i < n; i++) for (let v = idx[i], j = this.vtS[v], e = this.vtS[v+1]; j < e; j++) { const l = this.triLeaf[this.vt[j]]; if (!D[l]) { D[l] = 1; this.pend[this.np++] = l; } } }
  flush() {
    const n = this.np; if (!n) return false; const s = ++this.stamp, VS = this.vSt, VL = this.vl, T = this.tris, L = this.pend, D = this.nD, X = this.nX, A = this.anc, xs = ++this.xs; let m = 0, na = 0;
    for (let k = 0; k < n; k++) { const l = L[k]; this.calcTris(this.nS[l],this.nS[l]+this.nC[l]); }
    for (let k = 0; k < n; k++) { const l = L[k], a = this.nV0[l], b = this.nV1[l]; D[l] = 0; this.cone[this.leafCl[l]*4+3] = 2;
      for (let v = a; v < b; v++) if (VS[v] !== s) { VS[v] = s; VL[m++] = v; }
      for (let j = this.nS[l]*3, e = j+this.nC[l]*3; j < e; j++) { const v = T[j]; if ((v < a || v >= b) && VS[v] !== s) { VS[v] = s; VL[m++] = v; } }
      this.fitNode(l); let i = l; while (i) { i = this.nP[i]; if (X[i] === xs) break; X[i] = xs; A[na++] = i; } }
    const C = this.chunk; for (let i = 0; i < m; i++) { const v = VL[i]; this.calcNrm(v); C[v>>>12] = 1; }
    const S = A.subarray(0,na).sort(); for (let i = na-1; i >= 0; i--) this.fitNode(S[i]); this.np = 0; return true;
  }
  /* uproszczony indeks na czas obracania: te same punkty, jeden na oczko siatki przestrzennej */
  buildLOD(res = 380) { const b = this.bbox(), P = this.pos, nv = this.nv, k = res/(Math.max(b[3]-b[0],b[4]-b[1],b[5]-b[2])||1); let cap = 1<<16; while (cap < Math.min(nv,3e6)*2) cap *= 2;
    const K = new Uint32Array(cap).fill(NONE), V = new Uint32Array(cap), R = new Uint32Array(nv);
    for (let v = 0; v < nv; v++) { const key = ((P[v*3]-b[0])*k|0)+1024*(((P[v*3+1]-b[1])*k|0)+1024*((P[v*3+2]-b[2])*k|0)); let h = Math.imul(key,0x9E3779B1)>>>0 & cap-1; while (K[h] !== NONE && K[h] !== key) h = h+1 & cap-1; if (K[h] === NONE) { K[h] = key; V[h] = v; } R[v] = V[h]; }
    const T = this.tris, o = new Buf(Uint32Array,1<<20); for (let i = 0; i < T.length; i += 3) { const a = R[T[i]], c = R[T[i+1]], d = R[T[i+2]]; if (a !== c && c !== d && a !== d) o.p3(a,c,d); } return this.lod = o.done(); }
}
const CS = new Int32Array(256), CD = new Float64Array(256);

const PT = [0,0]; // barycentryczne (b, c) najbliższego punktu
function ptTri(px,py,pz,ax,ay,az,bx,by,bz,cx,cy,cz) {
  const abx=bx-ax,aby=by-ay,abz=bz-az,acx=cx-ax,acy=cy-ay,acz=cz-az,apx=px-ax,apy=py-ay,apz=pz-az;
  const d1=abx*apx+aby*apy+abz*apz,d2=acx*apx+acy*apy+acz*apz; let u=0,v=0;
  if (d1<=0&&d2<=0) {} else {
    const bpx=px-bx,bpy=py-by,bpz=pz-bz,d3=abx*bpx+aby*bpy+abz*bpz,d4=acx*bpx+acy*bpy+acz*bpz;
    if (d3>=0&&d4<=d3) u=1; else { const vc=d1*d4-d3*d2;
      if (vc<=0&&d1>=0&&d3<=0) u=d1/(d1-d3); else {
        const cpx=px-cx,cpy=py-cy,cpz=pz-cz,d5=abx*cpx+aby*cpy+abz*cpz,d6=acx*cpx+acy*cpy+acz*cpz;
        if (d6>=0&&d5<=d6) v=1; else { const vb=d5*d2-d1*d6;
          if (vb<=0&&d2>=0&&d6<=0) v=d2/(d2-d6); else { const va=d3*d6-d5*d4;
            if (va<=0&&d4-d3>=0&&d5-d6>=0) { v=(d4-d3)/((d4-d3)+(d5-d6)); u=1-v; }
            else { const q=1/((va+vb+vc)||1e-30); u=vb*q; v=vc*q; } } } } } }
  PT[0]=u; PT[1]=v; const x=apx-abx*u-acx*v,y=apy-aby*u-acy*v,z=apz-abz*u-acz*v; return x*x+y*y+z*z;
}

/* ---------- bryły startowe: same czworokąty ---------- */
function makePrimitive(kind, n) {
  const map = new Map(), P = [], F = [];
  const vert = (i,j,k) => { const key = (i*(n+1)+j)*(n+1)+k; let id = map.get(key); if (id !== undefined) return id;
    let x = 2*i/n-1, y = 2*j/n-1, z = 2*k/n-1;
    if (kind === 'sphere') { const w = t => Math.tan(t*Math.PI/4); x=w(x); y=w(y); z=w(z); const l=Math.hypot(x,y,z); x/=l; y/=l; z/=l; }
    else if (kind === 'cylinder') { const m = Math.max(Math.abs(x),Math.abs(z)), l = Math.hypot(x,z); if (l > 0) { x*=m/l*.6; z*=m/l*.6; } }
    else { x*=.8; y*=.8; z*=.8; }
    id = P.length/3; P.push(x,y,z); map.set(key,id); return id; };
  for (let ax = 0; ax < 3; ax++) for (let s = 0; s < 2; s++) for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
    const g = (u,v) => { const c = [0,0,0]; c[ax] = s*n; c[(ax+1)%3] = u; c[(ax+2)%3] = v; return vert(...c); };
    const q = [g(a,b),g(a+1,b),g(a+1,b+1),g(a,b+1)]; if (!s) q.reverse(); F.push(...q); }
  return new Mesh(new Float32Array(P), new Uint32Array(F), { clean: true });
}

/* ---------- OBJ ---------- */
function parseOBJ(buf) { // parser bajtowy, znosi duże pliki
  const b = new Uint8Array(buf), N = b.length; let i = 0;
  const V = new Buf(Float64Array), VT = new Buf(Float32Array), F = new Buf(Uint32Array), FT = new Buf(Int32Array), G = new Buf(Uint16Array), names = []; let hasUV = false, gi = -1, lib = '', obj = '', grpN = '', mtl = '', dirty = true, skipped = 0;
  const sp = () => { while (i < N && (b[i] === 32 || b[i] === 9)) i++; if (b[i] === 92) { i++; while (i < N && (b[i] === 13 || b[i] === 10 || b[i] === 32 || b[i] === 9)) i++; } };
  const eol = () => i >= N || b[i] === 10 || b[i] === 13;
  const num = () => { sp(); let s = 1, x = 0; if (b[i] === 45) { s = -1; i++; } else if (b[i] === 43) i++;
    while (b[i] >= 48 && b[i] <= 57) x = x*10 + b[i++] - 48;
    if (b[i] === 46) { i++; let m = 0, d = 1; while (b[i] >= 48 && b[i] <= 57) { m = m*10 + b[i++] - 48; d *= 10; } x += m/d; }
    if (b[i] === 101 || b[i] === 69) { i++; let es = 1, e = 0; if (b[i] === 45) { es = -1; i++; } else if (b[i] === 43) i++; while (b[i] >= 48 && b[i] <= 57) e = e*10 + b[i++] - 48; x *= Math.pow(10, es*e); }
    return s*x; };
  const int = () => { let s = 1, x = 0; if (b[i] === 45) { s = -1; i++; } while (b[i] >= 48 && b[i] <= 57) x = x*10 + b[i++] - 48; return s*x; };
  const rest = () => { sp(); const s = i; while (!eol()) i++; return new TextDecoder().decode(b.subarray(s,i)).trim(); };
  const fv = [], ft = [];
  while (i < N) {
    sp(); const c = b[i], d = b[i+1], ws = x => x === 32 || x === 9;
    if (c === 118 && ws(d)) { i++; V.p3(num(), num(), num()); }
    else if (c === 118 && d === 116 && ws(b[i+2])) { i += 2; VT.p1(num()); VT.p1(num()); }
    else if (c === 102 && ws(d)) { i++; fv.length = ft.length = 0;
      for (;;) { sp(); if (eol()) break; const s0 = i; let v = int(), t = 0; if (b[i] === 47) { i++; t = int(); if (b[i] === 47) { i++; int(); } }
        if (i === s0) { i++; continue; }
        v = v < 0 ? V.n/3 + v : v - 1; t = t < 0 ? VT.n/2 + t : t - 1;
        fv.push(v); ft.push(t); if (t >= 0) hasUV = true; }
      if (dirty) { dirty = false; const k = obj+'\n'+grpN+'\n'+mtl; gi = names.findIndex(n => n.k === k); if (gi < 0) { gi = names.length; names.push({ k, o: obj, g: grpN, m: mtl }); } }
      const n = fv.length, nv = V.n/3; let bad = n < 3;
      for (let a = 0; a < n; a++) if (!(fv[a] >= 0 && fv[a] < nv)) bad = true;
      if (bad) skipped++; else if (n === 4) { F.p4(fv[0],fv[1],fv[2],fv[3]); FT.p4(ft[0],ft[1],ft[2],ft[3]); G.p1(gi); }
      else for (let a = 1; a < n-1;) { if (a+2 < n) { F.p4(fv[0],fv[a],fv[a+1],fv[a+2]); FT.p4(ft[0],ft[a],ft[a+1],ft[a+2]); a += 2; } else { F.p4(fv[0],fv[a],fv[a+1],NONE); FT.p4(ft[0],ft[a],ft[a+1],-1); a++; } G.p1(gi); } }
    else if (c === 111 && ws(d)) { i++; obj = rest(); dirty = true; }
    else if (c === 103 && (ws(d) || d === 10 || d === 13)) { i++; grpN = rest(); dirty = true; }
    else if (c === 117) { const l = rest(); if (l.startsWith('usemtl')) { mtl = l.slice(6).trim(); dirty = true; } }
    else if (c === 109) { const l = rest(); if (l.startsWith('mtllib')) lib = l.slice(6).trim(); }
    while (!eol()) i++; while (i < N && (b[i] === 10 || b[i] === 13)) i++;
  }
  if (!F.n) throw new Error('W pliku nie ma ścian (linii „f”).');
  // normalizacja robocza: środek w zerze, największy wymiar = 2; przy zapisie wracamy do oryginału
  const lo = [Infinity,Infinity,Infinity], hi = [-Infinity,-Infinity,-Infinity];
  const A = V.a, L = V.n; for (let a = 0, k = 0; a < L; a++, k = k === 2 ? 0 : k+1) { const x = A[a]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
  const c = [0,1,2].map(k => (lo[k]+hi[k])/2), size = Math.max(hi[0]-lo[0], hi[1]-lo[1], hi[2]-lo[2]) || 1, s = 2/size;
  const pos = new Float32Array(L); for (let a = 0; a < L; a += 3) { pos[a] = (A[a]-c[0])*s; pos[a+1] = (A[a+1]-c[1])*s; pos[a+2] = (A[a+2]-c[2])*s; }
  const o = { grp: G.done(), grpNames: names };
  if (hasUV) { o.uv = VT.done(); o.fuv = new Uint32Array(FT.done().buffer); } // -1 to po rzutowaniu NONE
  return { mesh: new Mesh(pos, F.done(), o), xf: { c, s, lib }, skipped };
}

function writeOBJ(m, xf, name) { // zwraca kawałki bajtów; punkty w oryginalnej kolejności
  const out = [], P = m.pos, { c, s } = xf, SZ = 1<<22, te = new TextEncoder(); let b = new Uint8Array(SZ), n = 0;
  const room = () => { if (n > SZ-256) { out.push(b.subarray(0,n)); b = new Uint8Array(SZ); n = 0; } };
  const text = t => { const e = te.encode(t); if (n+e.length > SZ) { out.push(b.subarray(0,n)); b = new Uint8Array(Math.max(SZ,e.length)); n = 0; } b.set(e,n); n += e.length; };
  const uint = x => { let d = 1; while (d*10 <= x) d *= 10; while (d >= 1) { const k = Math.floor(x/d); b[n++] = 48+k; x -= k*d; d /= 10; } };
  const dec = Math.min(10,Math.max(0,7-Math.ceil(Math.log10(2/s))));
  const num = (x, dc) => { b[n++] = 32; const e = Math.pow(10,dc); let y = Math.round(Math.abs(x)*e); if (!(y < 9e15)) { text(String(x)); return; } if (x < 0 && y) b[n++] = 45; const i = Math.floor(y/e); y -= i*e; uint(i); if (y) { b[n++] = 46; let d = e; while (y) { d /= 10; const k = Math.floor(y/d); b[n++] = 48+k; y -= k*d; } } };
  text('# Glina\n'); if (xf.lib && m.grpNames) text('mtllib '+xf.lib+'\n'); if (!m.grp) text('o '+name+'\n');
  let inv = null; const ord = m.ord; if (ord) { inv = new Uint32Array(m.nv); for (let v = 0; v < m.nv; v++) inv[ord[v]] = v; }
  for (let k = 0; k < m.nv; k++) { room(); const i = (inv ? inv[k] : k)*3; b[n++] = 118; num(P[i]/s+c[0],dec); num(P[i+1]/s+c[1],dec); num(P[i+2]/s+c[2],dec); b[n++] = 10; }
  if (m.uv) for (let i = 0; i < m.uv.length; i += 2) { room(); b[n++] = 118; b[n++] = 116; num(m.uv[i],6); num(m.uv[i+1],6); b[n++] = 10; }
  let g = -1, po = '', pg = '', pm = '';
  for (let i = 0; i < m.nf; i++) { room();
    if (m.grp && m.grp[i] !== g) { g = m.grp[i]; const q = m.grpNames[g]; if (q.o !== po) text('o '+(po = q.o)+'\n'); if (q.g !== pg) text('g '+(pg = q.g)+'\n'); if (q.m !== pm) text('usemtl '+(pm = q.m)+'\n'); }
    b[n++] = 102; for (let k = 0; k < 4; k++) { const v = m.faces[i*4+k]; if (v === NONE) break; b[n++] = 32; uint((ord ? ord[v] : v)+1); if (m.fuv && m.fuv[i*4+k] !== NONE) { b[n++] = 47; uint(m.fuv[i*4+k]+1); } } b[n++] = 10; }
  out.push(b.subarray(0,n)); return out;
}

function writeSTL(m, height, xf) { // oś Z w górę; z wysokością: skala do mm i model na zerze, bez niej: oryginalne wymiary i położenie
  const b = m.bbox(), k = height ? height / ((b[4]-b[1]) || 1) : 1/xf.s, cx = height ? (b[0]+b[3])/2 : -xf.c[0]*xf.s, cz = height ? (b[2]+b[5])/2 : -xf.c[2]*xf.s, cy = height ? b[1] : -xf.c[1]*xf.s;
  const buf = new ArrayBuffer(84 + m.nt*50), d = new DataView(buf); d.setUint32(80, m.nt, true); let o = 84;
  for (let t = 0; t < m.nt; t++) { const x = m.triN[t*3], y = m.triN[t*3+1], z = m.triN[t*3+2], l = Math.hypot(x,y,z) || 1;
    d.setFloat32(o, x/l, true); d.setFloat32(o+4, -z/l, true); d.setFloat32(o+8, y/l, true); o += 12;
    for (let j = 0; j < 3; j++) { const v = m.tris[t*3+j]*3;
      d.setFloat32(o, (m.pos[v]-cx)*k, true); d.setFloat32(o+4, -(m.pos[v+2]-cz)*k, true); d.setFloat32(o+8, (m.pos[v+1]-cy)*k, true); o += 12; }
    o += 2; }
  return buf;
}

/* ---------- Divide: Catmull-Clark, zachowuje UV i grupy ---------- */
function divide(m, smooth) {
  const { nv, nf, faces: F, pos: P, nbS, nb, nbB, mask: M } = m;
  // id krawędzi = slot w liście sąsiadów mniejszego punktu
  const eid = new Int32Array(nb.length).fill(-1); let ne = 0;
  for (let v = 0; v < nv; v++) for (let j = nbS[v]; j < nbS[v+1]; j++) if (nb[j] > v) eid[j] = ne++;
  const edge = (a,b) => { if (a > b) { const t = a; a = b; b = t; } for (let j = nbS[a]; j < nbS[a+1]; j++) if (nb[j] === b) return eid[j]; return 0; };
  const NV = nv+ne+nf, Q = new Float32Array(NV*3), K = new Float32Array(NV);
  let corners = 0; for (let f = 0; f < nf; f++) corners += F[f*4+3] === NONE ? 3 : 4;
  const G = new Uint32Array(corners*4), fsum = new Float32Array(nv*3), fc = new Uint16Array(nv), esum = new Float32Array(ne*3), ec = new Uint8Array(ne);
  const grp = m.grp ? new Uint16Array(corners) : null, fuv = m.fuv ? new Uint32Array(corners*4) : null, uv = m.uv ? new Buf(Float32Array,m.uv.length+(corners+nf)*2) : null; if (uv) { uv.a.set(m.uv); uv.n = m.uv.length; }
  let g = 0; const e = [0,0,0,0];
  for (let f = 0; f < nf; f++) {
    const n = F[f*4+3] === NONE ? 3 : 4, fp = nv+ne+f; let x=0,y=0,z=0,k=0;
    for (let i = 0; i < n; i++) { const v = F[f*4+i]; x+=P[v*3]; y+=P[v*3+1]; z+=P[v*3+2]; k+=M[v]; e[i] = edge(v, F[f*4+(i+1)%n]); }
    x/=n; y/=n; z/=n; Q[fp*3]=x; Q[fp*3+1]=y; Q[fp*3+2]=z; K[fp]=k/n;
    let hasT = fuv && m.fuv[f*4] !== NONE, uc = 0, ue = 0;
    if (hasT) { uc = uv.n/2; let a=0,b=0; for (let i=0;i<n;i++) { const t=m.fuv[f*4+i]; a+=m.uv[t*2]; b+=m.uv[t*2+1]; } uv.p1(a/n); uv.p1(b/n); ue = uc+1;
      for (let i=0;i<n;i++) { const t=m.fuv[f*4+i], s=m.fuv[f*4+(i+1)%n]; uv.p1((m.uv[t*2]+m.uv[s*2])/2); uv.p1((m.uv[t*2+1]+m.uv[s*2+1])/2); } }
    for (let i = 0; i < n; i++) { const v = F[f*4+i], p = (i+n-1)%n;
      fsum[v*3]+=x; fsum[v*3+1]+=y; fsum[v*3+2]+=z; fc[v]++;
      esum[e[i]*3]+=x; esum[e[i]*3+1]+=y; esum[e[i]*3+2]+=z; ec[e[i]]++;
      G[g*4]=v; G[g*4+1]=nv+e[i]; G[g*4+2]=fp; G[g*4+3]=nv+e[p];
      if (grp) grp[g] = m.grp[f];
      if (fuv) { if (hasT) { fuv[g*4]=m.fuv[f*4+i]; fuv[g*4+1]=ue+i; fuv[g*4+2]=uc; fuv[g*4+3]=ue+p; } else fuv.fill(NONE,g*4,g*4+4); }
      g++; }
  }
  for (let v = 0; v < nv; v++) {
    const s = nbS[v], t = nbS[v+1], n = t-s; let rx=0,ry=0,rz=0,bx=0,by=0,bz=0,bn=0;
    for (let j = s; j < t; j++) { const w = nb[j], a = w*3; rx+=P[a]; ry+=P[a+1]; rz+=P[a+2]; if (nbB[j]===1) { bx+=P[a]; by+=P[a+1]; bz+=P[a+2]; bn++; }
      if (w > v) { const q = nv+eid[j], E = eid[j]; K[q]=(M[v]+M[w])/2;
        for (let k=0;k<3;k++) { const mid=(P[v*3+k]+P[a+k])/2; Q[q*3+k] = smooth && ec[E]===2 ? mid/2+esum[E*3+k]/4 : mid; } } }
    K[v] = M[v];
    const o = v*3; let x = P[o], y = P[o+1], z = P[o+2];
    if (smooth && n > 2 && !m.bnd[v]) { const f = fc[v]; x = (fsum[o]/f+x+rx/n+(n-3)*x)/n; y = (fsum[o+1]/f+y+ry/n+(n-3)*y)/n; z = (fsum[o+2]/f+z+rz/n+(n-3)*z)/n; }
    else if (smooth && bn === 2 && fc[v] > 1) { x = x*.75+bx/8; y = y*.75+by/8; z = z*.75+bz/8; }
    Q[o] = x; Q[o+1] = y; Q[o+2] = z;
  }
  const sm = m.sm && m.sm.map(S => { const r = new Uint8Array(NV); r.set(S); for (let v = 0; v < nv; v++) for (let j = nbS[v]; j < nbS[v+1]; j++) if (nb[j] > v) r[nv+eid[j]] = (S[v]+S[nb[j]])/2;
    for (let f = 0; f < nf; f++) { const n = F[f*4+3] === NONE ? 3 : 4; let k = 0; for (let i = 0; i < n; i++) k += S[F[f*4+i]]; r[nv+ne+f] = k/n; } return r; });
  return new Mesh(Q, G, { mask: K, uv: uv && uv.done(), fuv, grp, grpNames: m.grpNames, clean: m.clean, sm, smn: m.smn });
}

/* ---------- sklejanie pokrywających się punktów ---------- */
function weld(m, eps = 1e-5) {
  let cap = 1024; while (cap < m.nv*2) cap *= 2; const H = new Uint32Array(cap).fill(NONE), re = new Uint32Array(m.nv), P = new Buf(Float32Array), K = new Buf(Float32Array), src = new Buf(Uint32Array), q = x => Math.round(x/eps), A = m.pos; let n = 0;
  for (let v = 0; v < m.nv; v++) { const x = A[v*3], y = A[v*3+1], z = A[v*3+2], a = q(x), b = q(y), c = q(z); let h = (Math.imul(a,73856093)^Math.imul(b,19349663)^Math.imul(c,83492791))>>>0 & cap-1;
    for (;;) { const e = H[h]; if (e === NONE) { H[h] = re[v] = n++; P.p3(x,y,z); K.p1(m.mask[v]); src.p1(v); break; } if (q(P.a[e*3]) === a && q(P.a[e*3+1]) === b && q(P.a[e*3+2]) === c) { re[v] = e; break; } h = h+1 & cap-1; } }
  const F = new Buf(Uint32Array), FT = new Buf(Uint32Array), G = new Buf(Uint16Array);
  for (let f = 0; f < m.nf; f++) { const c = [], t = [];
    for (let k = 0; k < 4; k++) { const v = m.faces[f*4+k]; if (v === NONE) break; const w = re[v]; if (!c.includes(w)) { c.push(w); t.push(m.fuv ? m.fuv[f*4+k] : 0); } }
    if (c.length < 3) continue; if (c.length === 3) { c.push(NONE); t.push(NONE); } F.p4(...c); if (m.fuv) FT.p4(...t); if (m.grp) G.p1(m.grp[f]); }
  return new Mesh(P.done(), F.done(), { mask: K.done(), uv: m.uv, fuv: m.fuv && FT.done(), grp: m.grp && G.done(), grpNames: m.grpNames, sm: m.sm && m.sm.map(S => Uint8Array.from(src.done(),v => S[v])), smn: m.smn });
}

/* ---------- Remesh: woksele + surface nets + rzut na oryginał ----------
   Nakładające się bryły zlewają się w jedną, dziury się zamykają.
   Liczone plastrami, więc pamięć nie rośnie z sześcianem rozdzielczości. */
function remesh(m, res, symX = 0, prog = () => {}) {
  const b = m.bbox(), h = Math.max(b[3]-b[0],b[4]-b[1],b[5]-b[2])/res, org = [symX-Math.ceil((symX-b[0])/h+2)*h, b[1]-2.5*h, b[2]-2.5*h];
  const D = [0,1,2].map(k => Math.ceil((b[k+3]-org[k])/h)+3), [nx,ny,nz] = D, nxy = nx*ny, T = m.tris, P = m.pos, nt = m.nt;
  const SL = Math.max(8,Math.min(nz,Math.floor(3e7/nxy))), ns = Math.ceil(nz/SL), JU = .000137, JV = .000271, g = new Float64Array(9);
  const load = t => { for (let i = 0; i < 3; i++) { const v = T[t*3+i]*3; for (let k = 0; k < 3; k++) g[i*3+k] = (P[v+k]-org[k])/h; } };
  // trójkąty przypisane do plastrów
  const S0 = new Uint16Array(nt), S1 = new Uint16Array(nt), BS = new Uint32Array(ns+1);
  for (let t = 0; t < nt; t++) { const a = (P[T[t*3]*3+2]-org[2])/h, c = (P[T[t*3+1]*3+2]-org[2])/h, d = (P[T[t*3+2]*3+2]-org[2])/h; S0[t] = Math.max(0,Math.floor(Math.min(a,c,d)-1.01))/SL|0; S1[t] = Math.min(nz-1,Math.ceil(Math.max(a,c,d)+1.01))/SL|0; for (let s = S0[t]; s <= S1[t]; s++) BS[s+1]++; }
  for (let s = 0; s < ns; s++) BS[s+1] += BS[s]; const bc = BS.slice(), BT = new Uint32Array(BS[ns]); for (let t = 0; t < nt; t++) for (let s = S0[t]; s <= S1[t]; s++) BT[bc[s]++] = t;
  const ins = new Uint8Array((SL+1)*nxy), dist = new Float32Array((SL+1)*nxy).fill(1), diff = new Int8Array(SL*nxy), row = new Uint8Array(SL*ny), WZ = new Int16Array(nxy), WY = new Int16Array(nx);
  const nax = m.boundaryEdges ? 3 : 1; // szczelna siatka: wystarczy jeden kierunek; dziurawa: głosowanie z trzech
  const V = new Buf(Float32Array,1<<20), F = new Buf(Uint32Array,1<<20), sl = [new Int32Array(nxy),new Int32Array(nxy)], st = [];
  const E = []; for (let i = 0; i < 8; i++) for (let k = 0; k < 3; k++) if (!(i&(1<<k))) E.push(i,i|(1<<k),k); const EN = Uint8Array.from(E), q = new Float64Array(8), co = [0,1,nx,nx+1,nxy,nxy+1,nxy+nx,nxy+nx+1];
  for (let s = 0; s < ns; s++) { const zs = s*SL, ze = Math.min(nz,zs+SL), dz = ze-zs, B0 = BS[s], B1 = BS[s+1];
    if (s) { ins.copyWithin(0,SL*nxy,(SL+1)*nxy); dist.copyWithin(0,SL*nxy,(SL+1)*nxy); } ins.fill(0,nxy); dist.fill(1,nxy);
    for (let ax = 0; ax < nax; ax++) { diff.fill(0); if (!ax) row.fill(0); const u = (ax+1)%3, v = (ax+2)%3, lim = [[0,nx-1],[0,ny-1],[zs,ze-1]], sa = [1,nx,nxy][ax], su = [1,nx,nxy][u], sv = [1,nx,nxy][v];
      for (let bi = B0; bi < B1; bi++) { load(BT[bi]);
        const au=g[u]-JU,av=g[v]-JV,bu=g[3+u]-JU,bv=g[3+v]-JV,cu=g[6+u]-JU,cv=g[6+v]-JV, A=(bu-au)*(cv-av)-(bv-av)*(cu-au); if (A === 0) continue; const sg = A > 0 ? 1 : -1;
        const u0=Math.max(lim[u][0],Math.ceil(Math.min(au,bu,cu))),u1=Math.min(lim[u][1],Math.floor(Math.max(au,bu,cu))),v0=Math.max(lim[v][0],Math.ceil(Math.min(av,bv,cv))),v1=Math.min(lim[v][1],Math.floor(Math.max(av,bv,cv)));
        for (let k = v0; k <= v1; k++) for (let p = u0; p <= u1; p++) { const wa=((bu-p)*(cv-k)-(bv-k)*(cu-p))*sg, wb=((cu-p)*(av-k)-(cv-k)*(au-p))*sg, wc=((au-p)*(bv-k)-(av-k)*(bu-p))*sg; if (wa < 0 || wb < 0 || wc < 0) continue;
          const a = Math.ceil((wa*g[ax]+wb*g[3+ax]+wc*g[6+ax])/(A*sg)); if (ax === 2 && (a < zs || a >= ze)) continue; diff[a*sa+p*su+k*sv-zs*nxy] += sg; if (!ax) row[p+(k-zs)*ny] = 1; } }
      if (ax === 0) { for (let z = 0; z < dz; z++) for (let y = 0; y < ny; y++) { if (!row[y+z*ny]) continue; let w = 0, i = y*nx+z*nxy; for (let x = 0; x < nx; x++, i++) { w += diff[i]; if (w) ins[i+nxy]++; } } }
      else if (ax === 1) { for (let z = 0; z < dz; z++) { WY.fill(0); let i = z*nxy; for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) { const w = WY[x] += diff[i]; if (w) ins[i+nxy]++; } } }
      else for (let z = 0, i = 0; z < dz; z++) for (let c = 0; c < nxy; c++, i++) { const w = WZ[c] += diff[i]; ins[i+nxy] = ins[i+nxy]+(w ? 1 : 0) > 1 ? 1 : 0; } }
    // odległość w wąskim paśmie; duże trójkąty dzielimy, żeby nie skanować pustki
    for (let bi = B0; bi < B1; bi++) { load(BT[bi]); st.push(g);
      while (st.length) { const a = st.pop(); const x0=Math.min(a[0],a[3],a[6]),x1=Math.max(a[0],a[3],a[6]),y0=Math.min(a[1],a[4],a[7]),y1=Math.max(a[1],a[4],a[7]),z0=Math.min(a[2],a[5],a[8]),z1=Math.max(a[2],a[5],a[8]); if (z1+1 < zs || z0-1 > ze) continue;
        if (Math.max(x1-x0,y1-y0,z1-z0) > 6) { const l=(i,j)=>Math.hypot(a[i*3]-a[j*3],a[i*3+1]-a[j*3+1],a[i*3+2]-a[j*3+2]), d=[l(0,1),l(1,2),l(2,0)], i=d.indexOf(Math.max(...d)), j=(i+1)%3, x=a.slice(), y=a.slice(); for (let k=0;k<3;k++) x[j*3+k]=y[i*3+k]=(a[i*3+k]+a[j*3+k])/2; st.push(x,y); continue; }
        let nX=(a[4]-a[1])*(a[8]-a[2])-(a[5]-a[2])*(a[7]-a[1]),nY=(a[5]-a[2])*(a[6]-a[0])-(a[3]-a[0])*(a[8]-a[2]),nZ=(a[3]-a[0])*(a[7]-a[1])-(a[4]-a[1])*(a[6]-a[0]); const nl=Math.sqrt(nX*nX+nY*nY+nZ*nZ); if (nl>1e-12) { nX/=nl;nY/=nl;nZ/=nl; }
        for (let z=Math.max(zs,Math.ceil(z0-1)),zz=Math.min(ze-1,Math.floor(z1+1));z<=zz;z++) for (let y=Math.ceil(y0-1);y<=y1+1;y++) for (let x=Math.ceil(x0-1);x<=x1+1;x++) {
          const pd=(x-a[0])*nX+(y-a[1])*nY+(z-a[2])*nZ, i=x+y*nx+(z-zs+1)*nxy, cur=dist[i]; if (pd>cur||-pd>cur) continue;
          const d=Math.sqrt(ptTri(x,y,z,a[0],a[1],a[2],a[3],a[4],a[5],a[6],a[7],a[8])); if (d<cur) dist[i]=d; } } }
    // surface nets
    for (let z = 0; z < dz; z++) { const gz = zs-1+z; if (gz < 0) continue; const cur = sl[gz&1], prv = sl[(gz&1)^1];
      for (let y = 0; y < ny-1; y++) { let i = y*nx+z*nxy, c0 = ins[i]+ins[i+nx]+ins[i+nxy]+ins[i+nxy+nx];
        for (let x = 0; x < nx-1; x++, i++) { const c1 = ins[i+1]+ins[i+1+nx]+ins[i+1+nxy]+ins[i+1+nxy+nx], sum = c0+c1; c0 = c1; if (sum === 0 || sum === 8) continue;
          let ms = 0; for (let k = 0; k < 8; k++) { const j = i+co[k], d = dist[j] > 1e-4 ? dist[j] : 1e-4; if (ins[j]) { ms |= 1<<k; q[k] = -d; } else q[k] = d; }
          let px=0,py=0,pz=0,c=0; for (let e = 0; e < 36; e += 3) { const a = EN[e], bb = EN[e+1]; if ((ms>>a&1) === (ms>>bb&1)) continue; const k = EN[e+2], t = q[a]/(q[a]-q[bb]); px += (a&1)+(k===0?t:0); py += (a>>1&1)+(k===1?t:0); pz += (a>>2&1)+(k===2?t:0); c++; }
          const id = V.n/3, o = x+y*nx, s0 = ms&1; V.p3(org[0]+(x+px/c)*h,org[1]+(y+py/c)*h,org[2]+(gz+pz/c)*h); cur[o] = id;
          if ((ms>>1&1) !== s0 && y && gz) s0 ? F.p4(id,cur[o-nx],prv[o-nx],prv[o]) : F.p4(id,prv[o],prv[o-nx],cur[o-nx]);
          if ((ms>>2&1) !== s0 && x && gz) s0 ? F.p4(id,prv[o],prv[o-1],cur[o-1]) : F.p4(id,cur[o-1],prv[o-1],prv[o]);
          if ((ms>>4&1) !== s0 && x && y) s0 ? F.p4(id,cur[o-1],cur[o-1-nx],cur[o-nx]) : F.p4(id,cur[o-nx],cur[o-1-nx],cur[o-1]); } } }
    if (F.n/4 > MAXF) throw new Error('Wyszłoby ponad '+(MAXF/1e6)+' mln ścian. Zmniejsz rozdzielczość.');
    prog((s+1)/ns*.55); }
  if (!F.n) throw new Error('Model jest otwartą powierzchnią bez objętości, więc nie da się go przebudować. Użyj Divide.');
  const R = V.done(), G = F.done(); let vol = 0; V.a = F.a = null;
  for (let f = 0; f < G.length; f += 4) for (let k = 1; k < 3; k++) { const a=G[f]*3,b=G[f+k]*3,c=G[f+k+1]*3; vol += R[a]*(R[b+1]*R[c+2]-R[b+2]*R[c+1])+R[a+1]*(R[b+2]*R[c]-R[b]*R[c+2])+R[a+2]*(R[b]*R[c+1]-R[b+1]*R[c]); }
  if (vol < 0) for (let f = 0; f < G.length; f += 4) { const x = G[f+1]; G[f+1] = G[f+3]; G[f+3] = x; }
  const r = new Mesh(R,G,{ clean: true }); r.initOrder(); r.ord = null; prog(.65); r.buildTopo(); prog(.72);
  const free = new Uint8Array(r.nv), S0m = m.sm || [], out = S0m.length ? [0,0,0,0,0,0,0,0,0] : [0,0,0,0], X = r.pos; let nfr = 0; if (S0m.length) { r.sm = S0m.map(() => new Uint8Array(r.nv)); r.smn = m.smn; }
  const relax = only => { const c = X.slice(), S = r.nbS, N = r.nb; for (let v = 0; v < r.nv; v++) { if (only && !free[v]) continue; let x=0,y=0,z=0; const s=S[v],e=S[v+1],n=(e-s)*2; for (let j=s;j<e;j++) { const w=N[j]*3; x+=c[w];y+=c[w+1];z+=c[w+2]; } X[v*3]=c[v*3]/2+x/n; X[v*3+1]=c[v*3+1]/2+y/n; X[v*3+2]=c[v*3+2]/2+z/n; } };
  for (let i = 0; i < 4; i++) relax(false); // równe oczka, potem rzut na oryginał
  for (let v = 0; v < r.nv; v++) { if (m.closest(X[v*3],X[v*3+1],X[v*3+2],1.2*h,out)) { X[v*3]=out[0]; X[v*3+1]=out[1]; X[v*3+2]=out[2]; r.mask[v]=out[3]; for (let i = 0; i < S0m.length; i++) { const S = S0m[i]; r.sm[i][v] = S[out[4]]*(1-out[7]-out[8])+S[out[5]]*out[7]+S[out[6]]*out[8]+.5; } } else { free[v]=1; nfr++; } if (!(v & 262143)) prog(.75+.22*v/r.nv); }
  if (nfr) for (let i = 0; i < 20; i++) relax(true); // zaklejone dziury wygładzamy
  r.buildGeom(); r.ready = true; return r;
}

/* ---------- pędzle ----------
   Każde dotknięcie zbiera przesunięcia do m.acc (z wagą), a commit() je nakłada.
   Dzięki temu obie strony symetrii liczą się z tego samego stanu i szew nie puchnie. */
function falloff(t, hard) { // t = odległość / promień
  if (t >= 1) return 0; const k = hard >= .99 ? .99 : hard; t = t <= k ? 0 : (t-k)/(1-k); const a = 1-t*t; return a*a; }

const TOOLS = {
  standard:{ sp:.12, hard:.0,  s:.30 }, clay:{ sp:.06, hard:.15, s:.35 }, buildup:{ sp:.05, hard:.45, s:.35 },
  move:{ sp:0, hard:0, s:1 }, snake:{ sp:.08, hard:.1, s:1 }, inflate:{ sp:.12, hard:0, s:.25 },
  dam:{ sp:.07, hard:0, s:.40 }, crease:{ sp:.08, hard:0, s:.40 }, pinch:{ sp:.1, hard:0, s:.35 },
  flatten:{ sp:.07, hard:.4, s:.35 }, polish:{ sp:.06, hard:.5, s:.45 }, trim:{ sp:.05, hard:.6, s:.50 },
  smooth:{ sp:.14, hard:.2, s:.60 }, mask:{ sp:.12, hard:.5, s:.80 }
};

class Sculptor {
  constructor(mesh) { this.m = mesh; this.id = 0; this.rec = null; this.guard = true; this.sk = 1; /* rozrzedzenie dotknięć */ }
  begin() { this.id++; if (this.id === 1) this.m.sSt.fill(0); this.rec = { idx: new Uint32Array(4096), pos: new Float32Array(12288), mask: new Float32Array(4096), n: 0 }; }
  keep(v) { // zapamiętaj stan punktu sprzed pociągnięcia (undo)
    const m = this.m, r = this.rec; if (m.sSt[v] === this.id) return; m.sSt[v] = this.id;
    if (r.n === r.idx.length) { const g = a => { const b = new a.constructor(a.length*2); b.set(a); return b; }; r.idx = g(r.idx); r.pos = g(r.pos); r.mask = g(r.mask); }
    const i = r.n++; r.idx[i] = v; r.pos[i*3] = m.pos[v*3]; r.pos[i*3+1] = m.pos[v*3+1]; r.pos[i*3+2] = m.pos[v*3+2]; r.mask[i] = m.mask[v];
  }
  end() { const r = this.rec; this.rec = null; return r && r.n ? { idx: r.idx.slice(0,r.n), pos: r.pos.slice(0,r.n*3), mask: r.mask.slice(0,r.n) } : null; }
  add(v,w,x,y,z) { const A = this.m.acc, o = v*4; if (A[o+3] === 0) this.m.acl[this.m.nacl++] = v; A[o]+=w*x; A[o+1]+=w*y; A[o+2]+=w*z; A[o+3]+=w; }
  commit() { // nakłada przesunięcia; normalne i drzewo czekają na m.flush()
    const m = this.m, A = m.acc, L = m.acl, P = m.pos, M = m.mask, n = m.nacl; m.nacl = 0; let mx = 0;
    for (let i = 0; i < n; i++) { const v = L[i], o = v*4, p = v*3, k = (1-M[v])/A[o+3], x = A[o]*k, y = A[o+1]*k, z = A[o+2]*k, d = x*x+y*y+z*z; if (d > mx) mx = d; this.keep(v);
      P[p] += x; P[p+1] += y; P[p+2] += z; A[o]=A[o+1]=A[o+2]=A[o+3]=0; }
    if (n) m.touch(m.hit,m.nh,Math.sqrt(mx)*1.001+1e-7); m.nh = 0; return n;
  }
  /* c: środek, d: kierunek patrzenia, r: promień, s: siła 0..1, inv: odwrócenie, hard: twardość, mv: wektor (snake) */
  dab(tool, c, d, r, s, inv, hard, mv, op) { // op: { al: alfa, lut: profil, ta: kierunek osi U, mir }
    const al = op && op.al, lut = op && op.lut, qr = al ? r*1.19 : r;
    const m = this.m, P = m.pos, N = m.nrm, Q = m.q, cx = c[0], cy = c[1], cz = c[2], n = m.sphere(cx,cy,cz,qr); if (!n) return 0;
    const sg = inv ? -1 : 1, d0 = d[0], d1 = d[1], d2 = d[2], ir = 1/r, G = this.guard, hk = hard > .99 ? .99 : hard, hi = 1/(1-hk);
    // rama alfy: U wzdłuż ta, V w górę; odbicie symetryczne odwraca V
    let e0=0,e1=0,e2=0,f0=0,f1=0,f2=0; const frame = (x,y,z) => { const t = op.ta, k = t[0]*x+t[1]*y+t[2]*z; e0 = t[0]-x*k; e1 = t[1]-y*k; e2 = t[2]-z*k; const l = Math.sqrt(e0*e0+e1*e1+e2*e2)||1; e0/=l; e1/=l; e2/=l; const h = op.mir ? -1 : 1; f0 = (y*e2-z*e1)*h; f1 = (z*e0-x*e2)*h; f2 = (x*e1-y*e0)*h; };
    const AW = al ? al.w : 0, AH = al ? al.h : 0, AD = al ? al.d : null; let av = 1; // av: wartość alfy, może być ujemna
    const shape = (x,y,z) => { let t; if (al) { const u = (x*e0+y*e1+z*e2)*ir, v = (x*f0+y*f1+z*f2)*ir; if (u <= -1 || u >= 1 || v <= -1 || v >= 1) return 0; t = Math.sqrt(Math.sqrt(u*u*u*u+v*v*v*v));
        const px = (u+1)*.5*(AW-1), py = (1-v)*.5*(AH-1), i = px|0, j = py|0, fx = px-i, fy = py-j, o = j*AW+i; av = (AD[o]*(1-fx)+AD[o+1]*fx)*(1-fy)+(AD[o+AW]*(1-fx)+AD[o+AW+1]*fx)*fy; } else t = Math.sqrt(x*x+y*y+z*z)*ir;
      if (t >= 1) return 0; if (lut) { const p = t*63, i = p|0; return lut[i]*(1-p+i)+lut[i+1 > 63 ? 63 : i+1]*(p-i); } return falloff(t,hk); };
    if (tool === 'mask' && op && op.blur) { m.nh = 0; const M = m.mask, C = m.chunk; for (let r = 0; r < 2; r++) for (let i = 0; i < n; i++) { const v = Q[i], j = v*3; if (G && N[j]*d0+N[j+1]*d1+N[j+2]*d2 > .2) continue;
        const w = shape(P[j]-cx,P[j+1]-cy,P[j+2]-cz)*(s > 1 ? 1 : s); if (!w) continue; let a = M[v], k = 1; for (let q = m.nbS[v], e = m.nbS[v+1]; q < e; q++) { a += M[m.nb[q]]; k++; } const t = inv ? M[v]+(M[v]-.5)*w*.4 : M[v]+(a/k-M[v])*w; if (t === M[v]) continue; this.keep(v); M[v] = t > 1 ? 1 : t < 0 ? 0 : t; C[v>>>12] = 1; } return n; }
    if (tool === 'mask') { m.nh = 0; if (al) frame(-d0,-d1,-d2); const M = m.mask, C = m.chunk; for (let i = 0; i < n; i++) { const v = Q[i], j = v*3; if (G && N[j]*d0+N[j+1]*d1+N[j+2]*d2 > .2) continue;
        const x = P[j]-cx, y = P[j+1]-cy, z = P[j+2]-cz, w = shape(x,y,z)*av*s; if (!w) continue; this.keep(v); const k = M[v]+sg*w; M[v] = k > 1 ? 1 : k < 0 ? 0 : k; C[v>>>12] = 1; } return n; }
    if (tool === 'snake') { for (let i = 0; i < n; i++) { const v = Q[i], j = v*3, x = P[j]-cx, y = P[j+1]-cy, z = P[j+2]-cz, w = shape(x,y,z); if (w > 0) this.add(v,w,mv[0]*w,mv[1]*w,mv[2]*w); } return n; }
    // lokalna płaszczyzna: średnia normalna i środek z punktów zwróconych do kamery (przy dużych pędzlach z próbki)
    let ax=0,ay=0,az=0,ox=0,oy=0,oz=0,sw=0; const step = n > 24000 ? n/12000|0 : 1;
    if (tool !== 'smooth' && tool !== 'inflate' || G || al) for (let i = 0; i < n; i += step) { const j = Q[i]*3, nx=N[j],ny=N[j+1],nz=N[j+2]; if (nx*d0+ny*d1+nz*d2 > 0) continue;
      const px=P[j],py=P[j+1],pz=P[j+2],x=px-cx,y=py-cy,z=pz-cz,w = falloff(Math.sqrt(x*x+y*y+z*z)*ir,.3)+1e-6; ax+=nx*w; ay+=ny*w; az+=nz*w; ox+=px*w; oy+=py*w; oz+=pz*w; sw+=w; }
    if (!sw) { ax=-d0; ay=-d1; az=-d2; ox=cx; oy=cy; oz=cz; sw=1; }
    const nl = Math.sqrt(ax*ax+ay*ay+az*az)||1; ax/=nl; ay/=nl; az/=nl; if (al) frame(ax,ay,az); ox/=sw; oy/=sw; oz/=sw;
    const po = tool==='clay' ? sg*r*.10*(.4+s/this.sk) : tool==='buildup' ? sg*r*.16*(.4+s/this.sk) : tool==='trim' ? -sg*r*.06*s/this.sk : 0; ox+=ax*po; oy+=ay*po; oz+=az*po;
    const K = tool==='standard' ? 0 : tool==='inflate' ? 1 : tool==='smooth' ? 2 : tool==='dam' ? 3 : tool==='crease' ? 4 : tool==='pinch' ? 5 : 6;
    const side = tool==='clay'||tool==='buildup' ? -sg : tool==='polish'||tool==='trim' ? sg : 0, pull = Math.min(1,s*(tool==='polish' ? .4 : tool==='buildup' ? .34 : .4)), amp = s*r*.07*sg;
    const pk = K===5 ? sg*.16 : K===4 ? .12 : .08, cut = s*r*(K===3 ? .10 : .07)*sg, A = m.acc, L = m.acl; let na = m.nacl; const cust = al || lut;
    for (let i = 0; i < n; i++) {
      const v = Q[i], j = v*3, x=P[j],y=P[j+1],z=P[j+2], dx=cx-x,dy=cy-y,dz=cz-z, t = Math.sqrt(dx*dx+dy*dy+dz*dz)*ir; let w = 1;
      if (cust) { w = shape(-dx,-dy,-dz); if (w <= 0 || av === 0) continue; } else { if (t >= 1) continue; if (t > hk) { const q = (t-hk)*hi, u = 1-q*q; w = u*u; } }
      const nx = N[j], ny = N[j+1], nz = N[j+2]; if (G && K !== 2) { const g = nx*ax+ny*ay+nz*az; if (g < -.1) continue; if (g < .2) w *= (g+.1)/.3; } if (w <= 1e-6) continue; const f = w*av; // w waży średnią na szwie symetrii, f kształtuje ślad
      let ux, uy, uz;
      if (K === 6) { const h = (x-ox)*ax+(y-oy)*ay+(z-oz)*az; if (side && h*side <= 0) continue; const k = -h*f*pull; ux = ax*k; uy = ay*k; uz = az*k; }
      else if (K === 0) { const k = f*amp; ux = ax*k; uy = ay*k; uz = az*k; }
      else if (K === 1) { const k = f*amp; ux = nx*k; uy = ny*k; uz = nz*k; }
      else if (K === 2) { const B = m.bnd[v]; let sx=0,sy=0,sz=0,c=0; for (let q = m.nbS[v], e = m.nbS[v+1]; q < e; q++) { if (B && m.nbB[q] !== 1) continue; const u = m.nb[q]*3; sx+=P[u]; sy+=P[u+1]; sz+=P[u+2]; c++; } if (c < 2) continue; const k = f*(s > 1 ? 1 : s); ux = (sx/c-x)*k; uy = (sy/c-y)*k; uz = (sz/c-z)*k; }
      else { const nd = dx*ax+dy*ay+dz*az, k = Math.min(.8,f*s*pk), i1 = t < 1 ? 1-t : 0, q = -(K===3 ? i1*i1*i1 : K===4 ? i1*i1 : 0)*cut*av; ux = (dx-ax*nd)*k+ax*q; uy = (dy-ay*nd)*k+ay*q; uz = (dz-az*nd)*k+az*q; }
      const o = v*4; if (A[o+3] === 0) L[na++] = v; A[o]+=w*ux; A[o+1]+=w*uy; A[o+2]+=w*uz; A[o+3]+=w;
    }
    m.nacl = na; return n;
  }
}

/* ---------- ciężkie operacje: ten sam kod w workerze i w testach ---------- */
const PAY = { divide: ['pos','faces','mask','uv','fuv','grp','grpNames','nv','nf','nbS','nb','nbB','bnd','clean','sm','smn'], remesh: ['boundaryEdges','sm','smn','pos','mask','tris','triN','nt','nv','nBox','nL','nS','nC'], weld: ['pos','faces','mask','uv','fuv','grp','grpNames','nv','nf','sm','smn'],
  save: ['pos','faces','uv','fuv','tuv','grp','grpNames','ord','nv','nf','nt','tris','triN','nrm','nBox'], build: null, open: null };
const payload = (op, m) => { const o = {}; for (const k of PAY[op] || Object.keys(m)) if (m[k] !== undefined && m[k] !== null) o[k] = m[k]; return o; };
const revive = o => { const m = Object.create(Mesh.prototype); for (const k of ['uv','fuv','grp','grpNames','ord','nBox','triN','sm','smn']) m[k] = null; return Object.assign(m,o); };
const buffers = o => { const s = new Set(), g = x => { if (ArrayBuffer.isView(x)) s.add(x.buffer); else if (x instanceof ArrayBuffer) s.add(x); }; for (const k in o) { g(o[k]); if (Array.isArray(o[k])) o[k].forEach(g); } return [...s]; };
async function runOp(op, m, a, prog) { let r;
  if (op === 'open') { const p = await readModel(a.buf,a.ext); a.buf = null; prog(.5); r = { mesh: p.mesh.build(), xf: p.xf, skipped: p.skipped }; }
  else { m = m && revive(m);
    if (op === 'save') return { parts: saveParts(m,a) };
    if (op === 'build') r = { mesh: m.build() }; else if (op === 'remesh') r = { mesh: remesh(m,a.res,a.symX,prog) };
    else { const w = op === 'divide' ? divide(m,a.smooth) : weld(m); if (op === 'weld' && w.nv === m.nv) return { mesh: null }; m = null; prog(.3); r = { mesh: w.build() }; } }
  prog(.98); if (r.mesh.nt > 1.5e6) r.mesh.buildLOD(); return r; }
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) self.onmessage = async e => { const { op, m, a } = e.data;
  try { const r = await runOp(op,m,a,p => self.postMessage({ p })); const o = r.mesh ? { ...r, mesh: { ...r.mesh } } : r; self.postMessage({ r: o },[...buffers(o),...(o.mesh ? buffers(o.mesh) : [])]); }
  catch (x) { self.postMessage({ err: x instanceof RangeError ? 'Zabrakło pamięci na tę operację. Zmniejsz rozdzielczość.' : x.message }); } };
if (typeof module !== 'undefined') module.exports = { runOp, Buf,  Mesh, Sculptor, makePrimitive, parseOBJ, writeOBJ, writeSTL, divide, weld, remesh, NONE, falloff, TOOLS };
