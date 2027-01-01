/* ============================================================
   Dotyk i układ na telefon
   Jeden palec na modelu rzeźbi, obok modelu obraca. Dwa palce: przesuwanie i zoom.
   Stuknięcie dwoma palcami cofa, trzema ponawia.
   ============================================================ */
const fingers = new Map(); let gest = null, tap = { n: 0, t: 0, moved: false }, spent = false; // spent: po geście pozostały palec już nic nie robi
function isPhone() { let l = 'auto'; try { l = localStorage.getItem('glina-uklad') || 'auto'; } catch (e) {} if (l !== 'auto') return l === 'phone'; const coarse = matchMedia('(pointer:coarse)').matches; return coarse && Math.min(screen.width,screen.height) <= 600 || innerWidth <= 640; }
const onPhone = () => root.classList.contains('phone');
function gestureState() { const [a,b] = [...fingers.values()]; return { x: (a.x+b.x)/2, y: (a.y+b.y)/2, d: Math.max(20,Math.hypot(a.x-b.x,a.y-b.y)) }; }
function planeAt(x, y) { const h = pick(x,y); if (h) return h.p; const [o,d] = ray(x,y), t = dot(sub(center,o),cam.F)/dot(d,cam.F); return addS(o,d,t > 0 ? t : cam.dist); }
cv.addEventListener('pointerdown',e => { if (e.pointerType !== 'touch') return; e.preventDefault(); if (!mesh || busyOn || stroke && stroke.pen) return; if (document.activeElement) document.activeElement.blur(); if (root.classList.contains('sheet-brush')) { sheet(''); return; }
  try { cv.setPointerCapture(e.pointerId); } catch (_) {} const [x,y] = loc(e); if (!fingers.size) { tap = { n: 0, t: performance.now(), moved: false }; spent = false; } fingers.set(e.pointerId,{ x, y, x0: x, y0: y }); tap.n = Math.max(tap.n,fingers.size);
  if (fingers.size === 1) { ptr = { x, y, in: true, type: 'touch', p: 1 }; if (navLock || fingerNav || !TOOLS[cur()].area && !pick(x,y)) startNav(navLock || 'rotate',x,y,e.pointerId); else { beginStroke(e); stroke.touch = true; } return; }
  if (fingers.size === 2) { if (stroke) { if (performance.now()-stroke.t0 > 260 && stroke.far > 12) return; cancelStroke(); } if (nav) { nav = null; $('#pivot').hidden = true; } gest = gestureState(); gest.Q = planeAt(gest.x,gest.y); spent = true; ptr.in = false; hover(); ui.nav(null); } });
cv.addEventListener('pointermove',e => { if (e.pointerType !== 'touch') return; const f = fingers.get(e.pointerId); if (!f) return; const [x,y] = loc(e); f.x = x; f.y = y; if (Math.hypot(x-f.x0,y-f.y0) > 9) tap.moved = true;
  if (stroke && stroke.id === e.pointerId) { ptr = { x, y, in: true, type: 'touch', p: 1 }; const c = e.getCoalescedEvents ? e.getCoalescedEvents() : []; (c.length ? c : [e]).forEach(sample); needHover = true; }
  else if (nav && nav.id === e.pointerId) doNav(x,y);
  else if (gest && fingers.size >= 2) { const g = gestureState(), k = wpp(gest.Q); cam.pos = addS(addS(cam.pos,cam.R,-(g.x-gest.x)*k),cam.U,(g.y-gest.y)*k); zoom(gest.Q,gest.d/g.d); gest.x = g.x; gest.y = g.y; gest.d = g.d; perf.moved = performance.now(); draw(); } });
function fingerUp(e) { if (e.pointerType !== 'touch' || !fingers.delete(e.pointerId)) return; const ok = e.type === 'pointerup';
  if (stroke && stroke.id === e.pointerId) endStroke(); else if (nav && nav.id === e.pointerId) endNav(); if (fingers.size < 2) gest = null; ptr.in = false; needHover = true;
  if (!fingers.size && ok && !tap.moved && performance.now()-tap.t < 380) { if (tap.n === 2) undo(); else if (tap.n === 3) redo(); } }
for (const t of ['pointerup','pointercancel','lostpointercapture']) cv.addEventListener(t,fingerUp);
for (const t of ['gesturestart','gesturechange']) document.addEventListener(t,e => e.preventDefault()); // Safari: bez powiększania strony
/* rysik na ekranie dotykowym: od tej chwili palce tylko obracają widok */
cv.addEventListener('pointerdown',e => { if (e.pointerType === 'pen' && navigator.maxTouchPoints > 0 && !fingerAsked) { fingerAsked = true; setFinger(true); toast('Rysuje rysik, a palce obracają widok. Zmienisz to w sekcji Pióro.',5000); } });
function setFinger(v) { fingerNav = v; fingerAsked = true; try { localStorage.setItem('glina-palce',v ? '1' : '0'); } catch (e) {} ui.sync(); }

/* ---------- układ ---------- */
function sheet(name) { const was = root.classList.contains('sheet-'+name); root.classList.remove('sheet-brush','sheet-side'); if (name && !was) root.classList.add('sheet-'+name); closeMenus(); barState(); }
function setStick(v) { stick = stick === v ? null : v; ui.sync(); needHover = true; }
function barState() { if (!$('#mbar')) return; const t = cur(), b = document.querySelector(`#blist [data-b="${shelfId(t)}"]`), act = document.querySelector(`#blist [data-b="${CB.has(st.tool) && !CB.get(st.tool).draft ? st.tool : shelfId(st.tool)}"]`) || b; if (act) { const q = act.querySelector('svg,img'); $('#mb-brush i').innerHTML = q ? q.outerHTML : ''; $('#mb-brush span').textContent = act.querySelector('span').textContent; }
  const on = { 'mb-smooth': stick === 'smooth', 'mb-mask': stick === 'mask', 'mb-inv': st.inv, 'mb-sym': st.sym, 'mb-brush': root.classList.contains('sheet-brush'), 'mb-side': root.classList.contains('sheet-side') }; for (const k in on) $('#'+k).setAttribute('aria-pressed',on[k]); }
{ const ic = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`, B = [['mb-brush','Pędzel','',() => sheet('brush')],['mb-smooth','Wygładź',ic('<path d="M3 15c3 0 3-5 6-5s3 5 6 5 3-3 6-3"/>'),() => setStick('smooth')],['mb-mask','Maska',ic('<rect x="5" y="5" width="14" height="14" rx="2"/><path d="M5 14L14 5M8 19L19 8M14 19l5-5"/>'),() => setStick('mask')],['mb-inv','Odwróć',ic('<path d="M3 9h4c3 0 3-5 5-5s2 5 5 5h4M3 15h4c3 0 3 5 5 5s2-5 5-5h4"/>'),() => { st.inv = !st.inv; ui.sync(); needHover = true; }],['mb-sym','Symetria',ic('<path d="M12 3v18" stroke-dasharray="2.500 3"/><path d="M8 7L3 17h5zM16 7l5 10h-5z"/>'),() => { st.sym = !st.sym; ui.sync(); needHover = true; }],['mb-side','Panel',ic('<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.600"/><circle cx="8" cy="17" r="2.600"/>'),() => sheet('side')]];
  for (const [id,n,i,fn] of B) { const b = el('button','',`<i>${i}</i><span>${n}</span>`); b.id = id; b.onclick = () => { fn(); b.blur(); }; $('#mbar').append(b); } syncs.push(barState);
  /* pionowe suwaki przy krawędzi: przeciąganie względne, więc palec nie musi trafić w uchwyt */
  const vs = (label, get, set, fm) => { const e = el('div','vs',`<u><i></i></u><span>${label}</span>`); e.setAttribute('role','slider'); e.setAttribute('aria-label',label); let y0 = 0, v0 = 0, h = 1; syncs.push(() => { e.style.setProperty('--t',get()); e.setAttribute('aria-valuetext',fm()); });
    e.onpointerdown = q => { q.preventDefault(); e.setPointerCapture(q.pointerId); y0 = q.clientY; v0 = get(); h = e.firstChild.offsetHeight-22; set(v0); e.onpointermove = m => set(Math.max(0,Math.min(1,v0+(y0-m.clientY)/h))); }; e.onpointerup = e.onpointercancel = () => { e.onpointermove = null; }; $('#qs').append(e); };
  vs('Rozmiar',() => Math.sqrt(Math.max(0,Math.min(1,(st.size-3)/197))),t => setSize(3+197*t*t),() => Math.round(st.size)+' px'); vs('Siła',() => st.s[st.tool],setS,() => pct(st.s[st.tool]));
  $('#bedit').onclick = () => { sheet(''); if (!edS) editBrush(st.tool); };
  $('#uklad').onchange = e => { try { localStorage.setItem('glina-uklad',e.target.value); } catch (x) {} layout(); }; try { $('#uklad').value = localStorage.getItem('glina-uklad') || 'auto'; } catch (e) {} $('#gesty').onclick = ui.help; }
let laid = null; const shelfHome = $('#shelf').nextElementSibling, viewsHome = $('#views').nextElementSibling;
function layout() { const p = isPhone(); root.classList.toggle('touchy',navigator.maxTouchPoints > 0); if (p === laid) return; laid = p; root.classList.toggle('phone',p); sheet('');
  if (p) { $('#blist').before($('#shelf')); $('#side').prepend($('#views')); } else { shelfHome.before($('#shelf')); viewsHome.before($('#views')); navLock = null; stick = null; ui.nav(null); } if (!document.fullscreenEnabled) $('#full').hidden = true;
  if (p || navigator.maxTouchPoints > 0) $('#file').removeAttribute('accept'); /* iOS wyszarza rozszerzenia, których nie zna */ if (p && st.size === 60) st.size = 34; ui.sync(); resize(); }
window.addEventListener('resize',layout); layout();
{ const close = ui.closeStart; ui.closeStart = () => { const was = !$('#start').hidden; close(); if (was && onPhone()) try { if (!localStorage.getItem('glina-wstep')) { localStorage.setItem('glina-wstep','1'); toast('Palec na modelu rzeźbi, obok modelu obraca. Dwa palce przesuwają i powiększają.',6500); } } catch (e) {} }; $('#sclose').onclick = () => ui.closeStart(); }
