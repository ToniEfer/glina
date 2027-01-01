const C=require('./core.js');const T=(n,f)=>{const t=Date.now();const r=f();console.log(n,Date.now()-t+'ms',r);return r};
const ok=(c,m)=>{console.log(c?'  ok ':'  FAIL ',m);if(!c)process.exitCode=1};
const vol=m=>{let v=0;const R=m.pos,T=m.tris;for(let t=0;t<m.nt;t++){const a=T[t*3]*3,b=T[t*3+1]*3,c=T[t*3+2]*3;v+=R[a]*(R[b+1]*R[c+2]-R[b+2]*R[c+1])+R[a+1]*(R[b+2]*R[c]-R[b]*R[c+2])+R[a+2]*(R[b]*R[c+1]-R[b+1]*R[c])}return v/6};
let s;for(const k of['sphere','cube','cylinder']){s=C.makePrimitive(k,32).build();ok(s.boundaryEdges===0&&vol(s)>0,k+' szczelna, objętość '+vol(s).toFixed(3)+' nv-e+f='+(s.nv-s.nb.length/2+s.nf))}
s=C.makePrimitive('sphere',128);T('build 196k tri',()=>{s.build();return s.nt});
let h=s.raycast(0,0,5,0,0,-1);ok(Math.abs(h.t-4)<1e-3,'raycast');
// roundtrip OBJ z UV, grupami, trójkątem i pięciokątem
const src='mtllib a.mtl\no Box\nv 10 0 0\nv 14 0 0\nv 14 4 0\nv 10 4 0\nv 12 6 1e0\nv 9 2 0\nvt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\nusemtl red\nf 1/1/1 2/2/1 3/3/1 4/4/1\nusemtl blue\nf 4/4 3/3 5/1\nf -6 -5 -4 -3 -1\n';
let o=C.parseOBJ(new TextEncoder().encode(src).buffer);let txt=C.writeOBJ(o.mesh,o.xf,'x').map(b=>new TextDecoder().decode(b)).join('');console.log(txt);
ok(txt.includes('v 14 4 0')&&txt.includes('usemtl blue')&&txt.includes('f 1/1 2/2 3/3 4/4'),'roundtrip');
o.mesh.build();ok(C.writeOBJ(o.mesh,o.xf,'x').map(b=>new TextDecoder().decode(b)).join('')===txt,'kolejność punktów zachowana po build');let dv=C.divide(o.mesh,true).build();ok(dv.uv&&dv.grp.length===dv.nf&&[...dv.fuv].every(x=>x===C.NONE||x<dv.uv.length/2),'divide UV');
let cube=C.makePrimitive('cube',1).build(),d1=C.divide(cube,true).build();ok(d1.nf===24&&d1.nv===26&&d1.boundaryEdges===0&&Math.abs(d1.pos[0])<.8,'divide sześcian '+vol(d1).toFixed(3));
ok(Math.abs(vol(C.divide(cube,false).build())-vol(cube))<1e-5,'divide bez wygładzania');
let big=T('divide do 393k quad',()=>{const d=C.divide(s,true);d.build();return d.nf});
for(const r of[64,128,256]){let m;T('remesh '+r,()=>{m=C.remesh(s,r,0);return m.nf+' brzeg '+m.boundaryEdges+' vol '+vol(m).toFixed(4)});let e=0;for(let i=0;i<m.nv;i++)e=Math.max(e,Math.abs(Math.hypot(m.pos[i*3],m.pos[i*3+1],m.pos[i*3+2])-1));ok(e<.01&&m.boundaryEdges===0,'błąd '+e.toFixed(5))}
let lc=C.remesh(cube,200,0);ok(Math.abs(vol(lc)-vol(cube))/vol(cube)<.01,'remesh low-poly sześcianu '+vol(lc).toFixed(3)+' / '+vol(cube).toFixed(3));
// dwie przenikające się kule -> jedna
{const a=C.makePrimitive('sphere',32),n=a.nv,p=new Float32Array(n*6),f=new Uint32Array(a.nf*8);for(let i=0;i<n;i++)for(let k=0;k<3;k++){p[i*3+k]=a.pos[i*3+k];p[(n+i)*3+k]=a.pos[i*3+k]+(k?0:1)}f.set(a.faces);for(let i=0;i<a.faces.length;i++)f[a.faces.length+i]=a.faces[i]+n;
const u=C.remesh(new C.Mesh(p,f).build(),96,.5);ok(u.nv-u.nb.length/2+u.nf===2&&u.boundaryEdges===0,'suma brył, charakterystyka Eulera '+(u.nv-u.nb.length/2+u.nf))}
// dziura
{const a=C.makePrimitive('sphere',32);const g=[];for(let f=0;f<a.nf;f++){if(a.pos[a.faces[f*4]*3+1]<.9)g.push(...a.faces.slice(f*4,f*4+4))}const m=new C.Mesh(a.pos,new Uint32Array(g)).build();const r=C.remesh(m,96,0);ok(m.boundaryEdges>0&&r.boundaryEdges===0,'zamykanie dziury, vol '+vol(r).toFixed(3))}
// pędzle: undo i symetria
for(const t of Object.keys(C.TOOLS)){if(t==='move')continue;const m=C.makePrimitive('sphere',96).build(),S=new C.Sculptor(m),p0=m.pos.slice(),k0=m.mask.slice();S.begin();const t0=Date.now();let lo=9,hi=0;
 for(let i=0;i<30;i++){const a=i*.02;const c=[.15+a*.5,a,Math.sqrt(1-(.15+a*.5)**2-a*a)];for(const q of[1,-1])S.dab(t,[c[0]*q,c[1],c[2]],[0,0,-1],.25,C.TOOLS[t].s,false,C.TOOLS[t].hard,[.01*q,.01,.01]);S.commit();if(i%3===2)m.flush()}
 const ms=(Date.now()-t0)/30;for(let i=0;i<m.nv;i++){const l=Math.hypot(m.pos[i*3],m.pos[i*3+1],m.pos[i*3+2]);lo=Math.min(lo,l);hi=Math.max(hi,l)}
 const key=(x,y,z)=>Math.round(x*2e3)+','+Math.round(y*2e3)+','+Math.round(z*2e3);let bad=0;const mir=new Map();for(let i=0;i<m.nv;i++)mir.set(key(p0[i*3],p0[i*3+1],p0[i*3+2]),i);
 for(let i=0;i<m.nv;i++){const j=mir.get(key(-p0[i*3]||0,p0[i*3+1],p0[i*3+2]));if(j===undefined||Math.hypot(m.pos[i*3]+m.pos[j*3],m.pos[i*3+1]-m.pos[j*3+1],m.pos[i*3+2]-m.pos[j*3+2])>2e-3)bad++}
 m.flush();const chk=m.nrm.slice(),bx=m.nBox.slice();m.buildGeom();let ne=0;for(let i=0;i<chk.length;i++)ne=Math.max(ne,Math.abs(chk[i]-m.nrm[i]));for(let i=0;i<bx.length;i++)ne=Math.max(ne,Math.abs(bx[i]-m.nBox[i]));if(ne>1e-6)console.log('FAIL normalne/pudełka',t,ne);const r=S.end();for(let i=0;i<r.idx.length;i++){const v=r.idx[i];for(let k=0;k<3;k++)m.pos[v*3+k]=r.pos[i*3+k];m.mask[v]=r.mask[i]}
 ok(m.pos.every((x,i)=>x===p0[i])&&!m.pos.some(isNaN)&&m.mask.every((x,i)=>x===k0[i]),`${t}: min ${lo.toFixed(3)} max ${hi.toFixed(3)} ${ms.toFixed(1)}ms/dab, asymetria ${bad}`)}
// zapisane maski wędrują z siatką
{const m=C.makePrimitive('sphere',48);m.sm=[Uint8Array.from({length:m.nv},(_,v)=>m.pos[v*3+1]>0?255:0)];m.smn=['a'];m.build();const chk=(x,n)=>{let b=0;for(let v=0;v<x.nv;v++){const y=x.pos[v*3+1];if(y>.06&&x.sm[0][v]<250||y<-.06&&x.sm[0][v]>5)b++}ok(x.sm&&x.sm[0].length===x.nv&&b===0&&x.smn[0]==='a','zapisana maska: '+n+', błędnych '+b)};
chk(m,'build');chk(C.divide(m,true).build(),'divide');chk(C.remesh(m,96,0),'remesh');chk(C.weld(m).build(),'weld')}
