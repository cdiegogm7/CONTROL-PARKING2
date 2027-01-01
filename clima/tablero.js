// Tablero del clima para el televisor de la sala. Página: clima.html
{
// Distancias de alerta (km). Son una propuesta: cambiar aquí si ENEL define otras.
const NIVELES = [
  { n: 'Alerta roja', c: '#ff5c5c', km: 10, a: .62 },
  { n: 'Alerta naranja', c: '#ff9d3c', km: 20, a: .46 },
  { n: 'Atención', c: '#ffe066', km: 40, a: .34 },
  { n: 'Sin rayos cerca', c: '#5fd39a', km: Infinity },
];
const SIN_DATOS = { n: 'Sin datos', c: '#b9c4d2' };
const REPOSO = 180e3;                 // ms sin tocar nada para volver a Bogotá en vivo
const CIUDADES = [['Tunja', 5.535, -73.36], ['Chiquinquirá', 5.62, -73.82], ['Honda', 5.2, -74.74], ['Ibagué', 4.44, -75.23], ['Villavicencio', 4.14, -73.63]];
const PRINCIPALES = ['Bogotá', 'Girardot', 'Facatativá', 'Zipaquirá', 'Fusagasugá', 'Villeta', 'Villa de San Diego de Ubaté', 'Chocontá', 'Puerto Salgar', 'Medina', 'Gachetá', 'Pacho', 'La Mesa', 'Soacha', 'Yacopí', 'Guaduas', 'Cáqueza'];

const ZN = window.ZONAS, TONOS = ['#3f78c9', '#8a63c4', '#2f98a0', '#7f93ad', '#4b9a6a'];
const D = window.LIMITES, $ = i => document.getElementById(i), cv = $('c'), x = cv.getContext('2d');
const DEMO = location.hash === '#demo';
const desfase = DEMO ? Date.UTC(2026, 10, 30, 21, 40) - Date.now() : 0;
const ahora = () => (Date.now() + desfase) / 1000;     // segundos
const CLAVE = (/^\/control-parking2(\/|$)/i.test(location.pathname) ? 'pruebas_' : '') + 'clima_rayos';
const BOG = D.mun.findIndex(m => m.n === 'Bogotá');
const corto = n => n.replace('Villa de San Diego de ', '');
const hhmm = s => new Date(s * 1000).toLocaleTimeString('es-CO', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const esc = s => String(s).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const coma = v => v.toFixed(1).replace('.', ',');

let sel = BOG, atras = 0, ultimoToque = Date.now(), arranque = Date.now();
let rayos = [], archivos = new Set(), faltan = null, nubes = [], pron = new Map(), fallas = {};
const on = { R: 1, N: 1, L: 1, A: 1, E: 1 };
const zonaDe = []; ZN.forEach((z, i) => z.mun.forEach(m => { zonaDe[m] = i; }));
let estZ = [];
let W, H, k, k0, ox, oy, base, est = [], cob = 0, sinDatos = true, paths;

/* ---------- Geometría ---------- */
const K = Math.cos(4.7 * Math.PI / 180);
const px = (o, a) => [(o + 74.05) * K * k + ox, (4.75 - a) * k + oy];
const km = (a, o, m) => Math.hypot((a - m.c[1]) * 110.6, (o - m.c[0]) * 110.9);
const caja = D.mun.map(m => { const p = m.r.flat(); return [Math.min(...p.map(q => q[0])), Math.max(...p.map(q => q[0])), Math.min(...p.map(q => q[1])), Math.max(...p.map(q => q[1]))]; });
function dentro(o, a, r) { let c = false; for (let i = 1; i < r.length; i++) { const p = r[i - 1], q = r[i]; if ((p[1] > a) !== (q[1] > a) && o < (q[0] - p[0]) * (a - p[1]) / (q[1] - p[1]) + p[0]) c = !c; } return c; }
const enZona = (a, o) => D.mun.some((m, i) => o >= caja[i][0] && o <= caja[i][1] && a >= caja[i][2] && a <= caja[i][3] && m.r.some(r => dentro(o, a, r)));

const cajaZ = ZN.map(z => { const p = z.r.flat(); return [Math.min(...p.map(q => q[0])), Math.max(...p.map(q => q[0])), Math.min(...p.map(q => q[1])), Math.max(...p.map(q => q[1]))]; });
// zona ENEL en la que cayó un rayo (-1 si fue fuera); se calcula una vez por rayo
const memoZ = new WeakMap();
function zonaDelRayo(r) { if (!memoZ.has(r)) memoZ.set(r, ZN.findIndex((z, i) => r[2] >= cajaZ[i][0] && r[2] <= cajaZ[i][1] && r[1] >= cajaZ[i][2] && r[1] <= cajaZ[i][3] && z.r.some(q => dentro(r[2], r[1], q)))); return memoZ.get(r); }

/* ---------- Datos ---------- */
function guardar() { if (!DEMO) try { localStorage.setItem(CLAVE, JSON.stringify({ rayos, archivos: [...archivos] })); } catch (e) { /* sin espacio: se vuelve a descargar */ } }
function podar() { const l = ahora() - 3700; rayos = rayos.filter(r => r[0] > l); archivos = new Set([...archivos].filter(t => t > l)); nubes = nubes.filter(n => n.t > l - 900); }
if (!DEMO) try { const g = JSON.parse(localStorage.getItem(CLAVE)); if (g) { rayos = g.rayos; archivos = new Set(g.archivos); podar(); } } catch (e) { /* guardado dañado: se ignora */ }

function imagenNube(m) {
  const c = document.createElement('canvas'); c.width = m.w; c.height = m.h;
  const g = c.getContext('2d'), im = g.createImageData(m.w, m.h);
  m.temp.forEach((T, i) => { const v = isNaN(T) ? 0 : Math.max(0, Math.min(1, (-25 - T) / 50)); im.data.set([110 + 75 * v, 150 + 50 * v, 200 + 35 * v, 205 * v], i * 4); });
  g.putImageData(im, 0, 0); return c;
}
let obrero;
function iniciar() {
  obrero = new Worker('clima/satelite.js');
  obrero.onmessage = ({ data: m }) => {
    if (m.tipo === 'rayos') { archivos.add(m.t); for (const [a, o] of m.r) rayos.push([m.t, a, o, enZona(a, o) ? 1 : 0]); if (faltan) faltan--; }
    else if (m.tipo === 'lista') faltan = m.faltan;
    else if (m.tipo === 'nubes') nubes.push({ ...m, img: imagenNube(m), temp: null });
    else if (m.tipo === 'error') fallas[m.fuente] = m.texto;
    else if (m.tipo === 'bien') { delete fallas[m.fuente]; if (m.fuente === 'rayos') { podar(); guardar(); } }
  };
  obrero.onerror = e => { fallas.rayos = fallas.nubes = e.message || 'no se pudo iniciar'; };
  obrero.postMessage({ desfase, vistos: [...archivos] });
}

// Pronóstico de MET Norway: pocos puntos, uno por segundo, y solo cuando vence el anterior
const puntos = [...PRINCIPALES.map(n => D.mun.find(m => m.n === n)).map(m => ({ n: m.n, a: m.c[1], o: m.c[0] })), ...CIUDADES.map(c => ({ n: c[0], a: c[1], o: c[2], fuera: 1 }))];
async function pedirPron(p) {
  const v = pron.get(p.n);
  if (v && v.vence > Date.now()) return;
  try {
    const r = await fetch(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${p.a.toFixed(3)}&lon=${p.o.toFixed(3)}`);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json(), h = [];
    for (const q of j.properties.timeseries) if (q.data.next_1_hours) h.push({ t: Date.parse(q.time) / 1000, mm: q.data.next_1_hours.details.precipitation_amount, s: q.data.next_1_hours.summary.symbol_code, c: q.data.instant.details.air_temperature });
    pron.set(p.n, { h, vence: Date.now() + 40 * 60e3 }); delete fallas.pron;
  } catch (e) { console.warn('Pronóstico', p.n, e); fallas.pron = e.message; if (v) v.vence = Date.now() + 5 * 60e3; }
}
async function cicloPron() {
  for (;;) {
    for (const p of puntos) { const v = pron.get(p.n); if (v && v.vence > Date.now()) continue; await pedirPron(p); await new Promise(r => setTimeout(r, 1000)); }
    await new Promise(r => setTimeout(r, 60e3));
  }
}
const horas = (n, cuantas) => { const v = pron.get(n), h0 = Math.floor(ahora() / 3600) * 3600; return v ? v.h.filter(q => q.t >= h0).slice(0, cuantas) : []; };

/* ---------- Cálculo ---------- */
const T = () => ahora() + atras;
function calcular() {
  const t = T(), v = rayos.filter(r => r[0] <= t && r[0] > t - 600);
  est = D.mun.map(m => { let d = Infinity, u = 0; for (const r of v) { const q = km(r[1], r[2], m); if (q < d) { d = q; u = r[0]; } } return { d, u, n: NIVELES.findIndex(z => d <= z.km) }; });
  // Zona: cuántos rayos cayeron dentro; su alerta es la del municipio más afectado (en Bogotá, la distancia al centro de cada zona)
  estZ = ZN.map((z, i) => {
    const d = z.bog ? v.reduce((q, r) => Math.min(q, km(r[1], r[2], z)), Infinity) : Math.min(...z.mun.map(m => est[m].d));
    let c = 0, u = 0; for (const r of v) if (zonaDelRayo(r) === i) { c++; if (r[0] > u) u = r[0]; }
    return { i, d, c, u, n: c ? 0 : NIVELES.findIndex(q => d <= q.km) };
  });
  // Cobertura: archivos recibidos de los 30 que hay en 10 minutos (el último minuto y medio puede venir en camino)
  let c = 0, ult = 0; for (const a of archivos) if (a <= t) { if (a > t - 690 && a <= t - 90) c++; if (a > ult) ult = a; }
  cob = c / 30; sinDatos = cob < .8 || t - ult > 180;
  return { t, ult };
}

/* ---------- Mapa ---------- */
function medir() {
  const r = $('mapa').getBoundingClientRect(), d = devicePixelRatio || 1; W = r.width; H = r.height; cv.width = W * d; cv.height = H * d; x.setTransform(d, 0, 0, d, 0, 0);
  k0 = H / 2.45; const m = $('mapa').getBoundingClientRect();
  tapado = ['capas', 'ley', 'zoom'].flatMap(i => i === 'capas' ? [...$(i).children] : [$(i)]).map(e => { const q = e.getBoundingClientRect(); return [q.left - m.left, q.top - m.top, q.right - m.left, q.bottom - m.top]; });
  encuadrar();
}
// Los límites se trazan una sola vez a escala 1; al acercar o mover solo se transforman
const trazo = o => { const p = new Path2D(); o.r.forEach(r => { r.forEach((q, i) => p[i ? 'lineTo' : 'moveTo']((q[0] + 74.05) * K, 4.75 - q[1])); p.closePath(); }); return p; };
base = { m: D.mun.map(trazo), d: D.dep.map(trazo), z: ZN.map(trazo) };

/* ---------- Acercar, alejar y mover ---------- */
const CENTRO = [-74.05, 4.75], ZMAX = 8, V = { c: CENTRO, z: 1 };
let tapado = [], viaje = null, cuadro = 0;
const cerca = () => V.z > 1.5, movido = () => V.z > 1.001 || Math.abs(V.c[0] - CENTRO[0]) > .001;
// No deja salir el mapa de la vista general
function limitar(c, z) {
  const q = k0 * z, lo = Math.max(0, Math.max(W / 2 / K / k0, 1.15) - W / 2 / K / q), la = H / 2 / k0 - H / 2 / q;
  return [Math.max(CENTRO[0] - lo, Math.min(CENTRO[0] + lo, c[0])), Math.max(CENTRO[1] - la, Math.min(CENTRO[1] + la, c[1]))];
}
function encuadrar() {
  V.c = limitar(V.c, V.z); k = k0 * V.z; ox = W / 2 - (V.c[0] + 74.05) * K * k; oy = H / 2 - (4.75 - V.c[1]) * k;
  const t = new DOMMatrix([k, 0, 0, k, ox, oy]), f = p => { const q = new Path2D(); q.addPath(p, t); return q; };
  paths = { m: base.m.map(f), d: base.d.map(f), z: base.z.map(f) };
  cv.style.touchAction = V.z > 1.001 ? 'none' : 'pan-y';   // en el celular, la vista general deja bajar la página
  poner('zn', coma(V.z) + '×'); $('zm').disabled = V.z <= 1.001; $('zp').disabled = V.z >= ZMAX - .001; $('zt').disabled = !movido();
  pintar();
}
function irA(c, z, ms = 260) {
  z = Math.max(1, Math.min(ZMAX, z)); c = limitar(c, z);
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) ms = 0;
  viaje = { c, z, c0: V.c, z0: V.z, t0: performance.now(), ms };
  if (!cuadro) cuadro = requestAnimationFrame(paso);
}
function paso(h) {
  cuadro = 0; if (!viaje) return;
  const v = viaje, q = v.ms ? Math.max(0, Math.min(1, (h - v.t0) / v.ms)) : 1, e = 1 - (1 - q) ** 3;
  V.z = v.z0 * (v.z / v.z0) ** e;
  const u = Math.abs(v.z - v.z0) < 1e-6 ? e : (1 / V.z - 1 / v.z0) / (1 / v.z - 1 / v.z0);   // mantiene fijo el punto bajo el cursor
  V.c = [v.c0[0] + (v.c[0] - v.c0[0]) * u, v.c0[1] + (v.c[1] - v.c0[1]) * u];
  if (q === 1) { V.z = v.z; V.c = v.c; viaje = null; } else cuadro = requestAnimationFrame(paso);
  encuadrar();
}
// Cambia el acercamiento f veces dejando quieto el punto (a, b) de la pantalla
function acercar(f, a = W / 2, b = H / 2, ms) {
  const z = Math.max(1, Math.min(ZMAX, (viaje ? viaje.z : V.z) * f)), o = V.c[0] + (a - W / 2) / K / k, l = V.c[1] - (b - H / 2) / k, q = k0 * z;
  irA([o - (a - W / 2) / K / q, l + (b - H / 2) / q], z, ms);
}
function txt(s, a, b, c = '#fff') { x.lineWidth = 4; x.strokeStyle = '#08111fcc'; x.lineJoin = 'round'; x.strokeText(s, a, b); x.fillStyle = c; x.fillText(s, a, b); }
const nubeActual = t => nubes.filter(n => n.t <= t && n.t > t - 1800).pop();
// Con las zonas encendidas, la alerta tapa el tono de la zona para que su color se lea igual
function alerta(p, z) { if (on.E) { x.globalAlpha = 1; x.fillStyle = '#1b2f4b'; x.fill(p); } x.globalAlpha = z.a; x.fillStyle = z.c; x.fill(p); }
function pintar() {
  const t = T(); x.clearRect(0, 0, W, H);
  paths.d.forEach((p, i) => { x.fillStyle = /Cundi|Bogot/.test(D.dep[i].n) ? '#1b2f4b' : '#0f1c2f'; x.fill(p); });
  if (on.E) paths.z.forEach((p, i) => { x.globalAlpha = .34; x.fillStyle = TONOS[ZN[i].t]; x.fill(p); });
  x.globalAlpha = 1;
  if (on.A) paths.m.forEach((p, i) => { if (on.E && i === BOG) return; const z = NIVELES[est[i].n]; if (z.a) alerta(p, z); });
  x.globalAlpha = 1;
  if (on.A && on.E) ZN.forEach((z, i) => { const q = NIVELES[estZ[i].n]; if (z.bog && q.a) alerta(paths.z[i], q); });
  x.globalAlpha = 1;
  const nb = on.N && nubeActual(t);
  if (nb) { const a = px(nb.zona.w, nb.zona.n), b = px(nb.zona.e, nb.zona.s); x.globalAlpha = .62; x.imageSmoothingQuality = 'high'; x.drawImage(nb.img, a[0], a[1], b[0] - a[0], b[1] - a[1]); x.globalAlpha = 1; }
  x.strokeStyle = '#5b7596'; x.lineWidth = .7; paths.m.forEach(p => x.stroke(p));
  x.strokeStyle = '#93a9c4'; x.lineWidth = 1.4; paths.d.forEach(p => x.stroke(p));
  if (on.E) { x.lineJoin = 'round'; x.strokeStyle = '#08111f'; x.lineWidth = 5; paths.z.forEach(p => x.stroke(p)); x.strokeStyle = '#dbe8f7'; x.lineWidth = 2.2; paths.z.forEach(p => x.stroke(p)); }
  x.strokeStyle = '#fff'; x.lineWidth = on.E ? 3.6 : 3; if (!on.E || sel !== BOG) x.stroke(paths.m[sel]);
  const c = px(...D.mun[sel].c); x.textAlign = 'center';
  const aros = []; for (const z of NIVELES) if (z.a) { const r = z.km / 110.6 * k; x.strokeStyle = '#ffffff99'; x.lineWidth = 1.5; x.setLineDash([6, 6]); x.beginPath(); x.arc(...c, r, 0, 7); x.stroke(); x.setLineDash([]); if (on.E && !cerca() && z.km < 40) continue; x.font = '500 14px "Red Hat Text",sans-serif'; txt(z.km + ' km', c[0], c[1] + r - 5); aros.push([c[0] - 24, c[1] + r - 18, c[0] + 24, c[1] + r]); }
  if (on.R) for (const f of rayos) {
    const e = t - f[0]; if (e < 0 || e > 1800) continue; const [a, b] = px(f[2], f[1]); if (a < 0 || b < 0 || a > W || b > H) continue;
    if (e < 300) {
      x.fillStyle = '#fff6c4'; x.strokeStyle = '#3a2600'; x.lineWidth = 1.5; x.beginPath(); [[2, -11], [-6, 2], [-1, 2], [-3, 11], [6, -3], [1, -3]].forEach((q, i) => i ? x.lineTo(a + q[0], b + q[1]) : x.moveTo(a + q[0], b + q[1])); x.closePath(); x.stroke(); x.fill();
      if (e < 90) { x.strokeStyle = '#fff6c4'; x.globalAlpha = 1 - e / 90; x.lineWidth = 2.5; x.beginPath(); x.arc(a, b, 10 + e / 4, 0, 7); x.stroke(); x.globalAlpha = 1; }
    } else { x.fillStyle = e < 900 ? '#ffc21a' : '#b8690c'; x.beginPath(); x.arc(a, b, e < 900 ? 4 : 3, 0, 7); x.fill(); }
  }
  const lluvia = [];
  if (on.L && !DEMO) puntos.forEach(p => {
    if (on.E && !p.fuera && p.n !== 'Bogotá' && !cerca()) return;
    const h = horas(p.n, 3); if (!h.length) return; const s = h.reduce((q, v) => q + v.mm, 0); if (s < .1) return;
    const q = px(p.o, p.a), a = p.n === 'Honda' ? q[0] - 34 : q[0], b = q[1], l = coma(s) + ' mm'; x.font = '700 14px "Red Hat Text",sans-serif'; const w = x.measureText(l).width + 14;
    lluvia.push([a, b, w, l]);
  });
  nombres(lluvia, aros);
  x.font = '700 14px "Red Hat Text",sans-serif';
  for (const [a, b, w, l] of lluvia) { x.fillStyle = '#4fa8ff'; x.beginPath(); x.roundRect(a - w / 2, b + 11, w, 21, 5); x.fill(); x.fillStyle = '#08111f'; x.fillText(l, a, b + 27); }
}

// Nombres: se escriben por importancia y solo donde caben; al acercar aparecen los que faltan
const area = r => Math.abs(r.reduce((s, q, i) => { const p = r[i ? i - 1 : r.length - 1]; return s + p[0] * q[1] - q[0] * p[1]; }, 0));
const ORDEN = D.mun.map((m, i) => i).sort((a, b) => PRINCIPALES.includes(D.mun[b].n) - PRINCIPALES.includes(D.mun[a].n) || area(D.mun[b].r[0]) - area(D.mun[a].r[0]));
function renglones(n) {
  const p = n.split(' '); if (n.length < 13 || p.length < 2) return [n];
  let m = null; for (let i = 1; i < p.length; i++) { const q = [p.slice(0, i).join(' '), p.slice(i).join(' ')], l = Math.max(q[0].length, q[1].length); if (!m || l < m.l) m = { l, q }; } return m.q;
}
function nombres(lluvia, aros) {
  const puestos = [...tapado, ...aros, ...lluvia.map(([a, b, w]) => [a - w / 2, b + 11, a + w / 2, b + 32])];
  const poner1 = (l, a, b, t, fuente, color, saltos, fijo) => {
    x.font = fuente; const w = Math.max(...l.map(q => x.measureText(q).width)) / 2 + 3, h = l.length * t * .58 + 1;
    if (a + w < 0 || a - w > W || b + h < 0 || b - h > H) return;
    for (const d of saltos) {
      const y = b + d, c = [a - w, y - h, a + w, y + h];
      if (!fijo && puestos.some(q => c[0] < q[2] && c[2] > q[0] && c[1] < q[3] && c[3] > q[1])) continue;
      puestos.push(c); l.forEach((q, i) => txt(q, a, y + t * .35 + (i - (l.length - 1) / 2) * t * 1.12, color)); return;
    }
  };
  const t = Math.min(19, 13 + 3 * Math.log2(V.z)), T1 = '"Red Hat Text",sans-serif', T2 = '"Red Hat Display",sans-serif', lejos = !cerca();
  if (!on.E || sel !== BOG) poner1([corto(D.mun[sel].n)], ...px(...D.mun[sel].c), 20, '700 20px ' + T1, '#fff', [0], 1);
  const deZona = new Set();
  if (on.E) ZN.forEach(z => {
    if (!lejos && !z.bog) return;   // de cerca mandan los municipios; el borde marca la zona
    const corta = z.bog && lejos, f = corta ? 15 : 17; deZona.add(z.n);
    poner1(corta ? [z.n.slice(7)] : lejos ? z.n.split(' ') : [z.n], ...px(...z.c), f, `700 ${f}px ${T2}`, '#ffe9a8', [0], 1);
  });
  CIUDADES.forEach(q => { const [a, b] = px(q[2], q[1]); poner1([q[0]], q[0] === 'Honda' ? a - 34 : a, b, 15, '500 15px ' + T1, '#d5dfec', [0], 1); });
  if (lejos) [['Boyacá', -73.05, 5.35], ['Tolima', -75.2, 4.1], ['Meta', -73.3, 3.75], ['Caldas', -75.2, 5.35], ['Casanare', -72.75, 5.1]].forEach(l => poner1([l[0]], ...px(l[1], l[2]), 17, '700 17px ' + T2, '#8fa3bd', [0]));
  for (const i of ORDEN) {
    const n = corto(D.mun[i].n); if (i === sel || (on.E && i === BOG) || deZona.has(n)) continue;
    poner1(renglones(n), ...px(...D.mun[i].c), t, `500 ${t.toFixed(1)}px ${T1}`, '#fff', [0, -t * .7, t * .7, -t * 1.3, t * 1.3]);
  }
}

/* ---------- Panel ---------- */
const poner = (i, s) => { if ($(i).textContent !== s) $(i).textContent = s; };
const html = (i, s) => { if ($(i)._h !== s) { $(i)._h = s; $(i).innerHTML = s; } };
function panel({ t, ult }) {
  const e = est[sel], cargando = faltan > 3 || (faltan === null && !fallas.rayos && Date.now() - arranque < 60e3);
  const z = e.n < 3 ? NIVELES[e.n] : sinDatos ? SIN_DATOS : NIVELES[3], hace = u => { const q = Math.floor((t - u) / 60); return q < 1 ? 'hace menos de 1 min' : `hace ${q} min`; };
  poner('hora', hhmm(t));
  poner('fecha', new Date(t * 1000).toLocaleDateString('es-CO', { timeZone: 'America/Bogota', weekday: 'long', day: 'numeric', month: 'long' }) + (atras ? ', viendo la última hora' : ''));
  $('est').style.background = z.c; poner('lug', corto(D.mun[sel].n) + (zonaDe[sel] === undefined ? '' : `, zona ${ZN[zonaDe[sel]].n}${ZN[zonaDe[sel]].num ? ` (${ZN[zonaDe[sel]].num})` : ''}`)); poner('niv', z === SIN_DATOS && cargando ? 'Cargando datos' : z.n);
  poner('det', e.n < 3 ? `Rayo más cercano a ${e.d < 5 ? 'menos de 5' : Math.round(e.d)} km, ${hace(e.u)}` : sinDatos ? (cargando ? 'Trayendo los rayos de la última hora' : 'No se sabe si hay rayos cerca') : 'Ningún rayo a menos de 40 km en 10 min');
  const cta = (a, b) => rayos.filter(r => r[3] && r[0] <= a && r[0] > b).length, a = cta(t, t - 600), b = cta(t - 600, t - 1200);
  const cobAntes = [...archivos].filter(q => q > t - 1200 && q <= t - 600).length / 30;
  poner('n10', sinDatos && !a ? '–' : String(a));
  poner('ten', sinDatos ? 'datos incompletos' : cobAntes < .8 ? '' : !a && !b ? 'sin actividad' : a > b * 1.15 ? `y aumentando (antes ${b})` : a < b * .85 ? `y bajando (antes ${b})` : `y estable (antes ${b})`);
  const l = est.map((q, i) => ({ ...q, i })).filter(q => q.n < 3).sort((p, q) => p.d - q.d), cab = Math.max(3, Math.min(10, Math.floor(($('lista').parentNode.clientHeight - 175) / 44)));
  const lz = estZ.filter(q => q.n < 3).sort((p, q) => q.c - p.c || p.d - q.d);
  poner('tl2', on.E ? 'Zonas ENEL con rayos cerca' : 'Municipios con rayos más cerca');
  if (on.E) html('lista', lz.slice(0, cab).map(q => `<li><i style="background:${NIVELES[q.n].c}"></i><span>${esc(ZN[q.i].n)}</span><span>${q.c ? `${q.c} ${q.c === 1 ? 'rayo' : 'rayos'}, ${esc(hace(q.u)).replace('menos de ', '&lt;')}` : `ninguno, a ${Math.round(q.d)} km`}</span></li>`).join('') || `<li><i></i><span>${sinDatos ? 'Sin datos por ahora' : 'Ninguna a menos de 40 km'}</span></li>`);
  else html('lista', l.slice(0, cab).map(q => `<li><i style="background:${NIVELES[q.n].c}"></i><span>${esc(corto(D.mun[q.i].n))}</span><span>${q.d < 5 ? '&lt;5' : Math.round(q.d)} km, ${esc(hace(q.u)).replace('menos de ', '&lt;')}</span></li>`).join('') || `<li><i></i><span>${sinDatos ? 'Sin datos por ahora' : 'Ninguno a menos de 40 km'}</span></li>`);
  // lluvia
  const n = D.mun[sel].n, h = horas(n, 12); poner('lp', corto(n));
  const mx = Math.max(2, ...h.map(q => q.mm)), suma = h.reduce((q, v) => q + v.mm, 0), tor = h.find(q => /thunder/.test(q.s)), fin = h.find(q => q.mm >= .1);
  poner('sint', DEMO ? 'El pronóstico solo aparece en el clima en vivo.' : !h.length ? (fallas.pron ? 'Pronóstico no disponible por ahora.' : 'Cargando el pronóstico.') : (tor ? `Posible tormenta hacia las ${hhmm(tor.t)}. ` : '') + (suma < .1 ? 'Sin lluvia en las próximas 12 horas.' : `Desde las ${hhmm(fin.t)}, ${coma(suma)} mm en 12 horas.`) + ` Ahora ${Math.round(h[0].c)} °C.`);
  html('llu', DEMO ? '' : h.map(q => `<div><b>${q.mm ? coma(q.mm) : '0'}</b><i style="height:${q.mm / mx * 62}%"></i>${+hhmm(q.t).slice(0, 2)} h</div>`).join(''));
  // última hora
  const n0 = ahora(), B = Array.from({ length: 30 }, (_, i) => { const a0 = n0 - 3600 + i * 120, f = q => q > a0 && q <= a0 + 120; let ar = 0, r = 0; for (const q of archivos) if (f(q)) ar++; for (const q of rayos) if (q[3] && f(q[0])) r++; return { r, nd: ar < 3 && i < 29, a0 }; }), bm = Math.max(5, ...B.map(q => q.r));
  html('bar', B.map(q => `<i class="${q.nd ? 'nd' : q.a0 > t ? 'f' : ''}" style="height:${q.r / bm * 100}%" title="${hhmm(q.a0)}: ${q.nd ? 'sin datos' : q.r + ' rayos'}"></i>`).join(''));
  poner('h0', hhmm(n0 - 3600)); poner('h1', hhmm(n0)); $('vivo').setAttribute('aria-pressed', !atras); if (document.activeElement !== $('t') || !atras) $('t').value = atras;
  // avisos
  const nb = nubeActual(t), av = [];
  if (!cargando && sinDatos) av.push(['', ult ? (t - ult > 180 ? `Sin datos de rayos desde las ${hhmm(ult + 20)}` : 'Datos de rayos incompletos en los últimos 10 min') : 'Sin conexión con los datos de rayos']);
  if (cargando) av.push(['info', `Cargando la última hora${faltan ? `: faltan ${faltan} archivos` : ''}`]);
  if (!nb && !atras && Date.now() - arranque > 90e3) av.push(['', 'Sin imagen reciente de nubes']);
  if (!DEMO && fallas.pron && !pron.size) av.push(['', 'Sin pronóstico de lluvia']);
  html('avisos', av.map(q => `<p class="${q[0]}">${esc(q[1])}</p>`).join(''));
  poner('ln', nb ? `Nube alta y fría (posible lluvia fuerte), ${hhmm(nb.t)}` : 'Nube alta y fría (posible lluvia fuerte)');
}
function todo() {
  if (Date.now() - ultimoToque > REPOSO && (atras || sel !== BOG || movido())) { atras = 0; sel = BOG; if (movido()) irA(CENTRO, 1, 700); }
  const r = calcular(); panel(r); pintar();
}

/* ---------- Controles ---------- */
const en = e => { const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1; return paths.m.findIndex(p => x.isPointInPath(p, (e.clientX - r.left) * d, (e.clientY - r.top) * d)); };
cv.onclick = e => {
  if (arrastro) return;   // fue mover el mapa, no elegir un municipio
  const i = en(e); if (i < 0) return; sel = i; const m = D.mun[i];
  if (!DEMO) pedirPron({ n: m.n, a: m.c[1], o: m.c[0] }).then(todo);
  todo();
};
cv.onmousemove = e => { if (dedos.size) { $('tip').style.display = 'none'; return; } const i = en(e), q = $('tip'); if (i < 0) { q.style.display = 'none'; return; } const r = cv.getBoundingClientRect(), s = est[i]; q.style.display = 'block'; q.style.left = Math.min(e.clientX - r.left + 16, W - 250) + 'px'; q.style.top = e.clientY - r.top + 16 + 'px'; q.textContent = `${corto(D.mun[i].n)}${zonaDe[i] === undefined ? '' : ` (${ZN[zonaDe[i]].n})`}: ` + (s.n < 3 ? `${NIVELES[s.n].n.toLowerCase()}, rayo a ${s.d < 5 ? 'menos de 5' : Math.round(s.d)} km` : sinDatos ? 'sin datos de rayos' : 'sin rayos cerca'); };
cv.onmouseleave = () => { $('tip').style.display = 'none'; };
// Rueda del mouse, arrastre, dos dedos, doble clic, botones y teclas
const dedos = new Map(); let arrastro = false;
const punto = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
cv.addEventListener('wheel', e => {
  if (e.deltaY > 0 && V.z <= 1.001 && !viaje && !e.ctrlKey) return;   // ya está todo el mapa: que baje la página
  e.preventDefault(); const d = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
  acercar(Math.exp(-Math.max(-200, Math.min(200, d)) * (e.ctrlKey ? .01 : .0032)), ...punto(e), 180);
}, { passive: false });
cv.addEventListener('pointerdown', e => { if (e.button) return; if (!dedos.size) arrastro = false; dedos.set(e.pointerId, punto(e)); viaje = null; });
addEventListener('pointermove', e => {
  if (!dedos.has(e.pointerId)) return;
  const antes = [...dedos.values()], v = dedos.get(e.pointerId), n = punto(e);
  if (!arrastro && dedos.size < 2 && Math.hypot(n[0] - v[0], n[1] - v[1]) < 6) return;
  arrastro = true; dedos.set(e.pointerId, n); const d = [...dedos.values()], med = q => q.length > 1 ? [(q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2] : q[0];
  const a = med(antes), b = med(d), o = V.c[0] + (a[0] - W / 2) / K / k, l = V.c[1] - (a[1] - H / 2) / k, sep = q => Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1]) || 1;
  const z = d.length > 1 ? Math.max(1, Math.min(ZMAX, V.z * sep(d) / sep(antes))) : V.z, q = k0 * z;
  irA([o - (b[0] - W / 2) / K / q, l + (b[1] - H / 2) / q], z, 0); paso(performance.now()); cv.style.cursor = 'grabbing';
});
for (const q of ['pointerup', 'pointercancel']) addEventListener(q, e => { dedos.delete(e.pointerId); if (!dedos.size) cv.style.cursor = ''; });
for (const q of ['touchstart', 'touchmove']) cv.addEventListener(q, e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });   // dos dedos: acercar el mapa, no la página
cv.ondblclick = e => acercar(2, ...punto(e));
$('zp').onclick = () => acercar(1.6); $('zm').onclick = () => acercar(1 / 1.6); $('zt').onclick = () => irA(CENTRO, 1, 450);
$('bZ').onclick = () => irA([-74.1, 4.66], 4.2, 600);
addEventListener('keydown', e => { if (e.ctrlKey || e.metaKey || e.altKey) return; if (e.key === '+' || e.key === '=') acercar(1.6); else if (e.key === '-') acercar(1 / 1.6); else if (e.key === '0') irA(CENTRO, 1, 450); });
for (const q of 'RNLAE') $('b' + q).onclick = e => { on[q] ^= 1; e.currentTarget.setAttribute('aria-pressed', !!on[q]); todo(); };
$('bP').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {});
$('t').oninput = e => { atras = +e.target.value; todo(); };
$('vivo').onclick = () => { atras = 0; todo(); };
for (const q of ['pointerdown', 'keydown', 'pointermove', 'input']) addEventListener(q, () => { ultimoToque = Date.now(); }, { passive: true });
addEventListener('hashchange', () => location.reload());

if (DEMO) { $('sim').classList.remove('oculto'); $('ld').remove(); }
calcular(); medir(); const ro = new ResizeObserver(medir); ro.observe($('mapa'));
if (document.fonts) document.fonts.ready.then(pintar);
iniciar(); if (!DEMO) cicloPron(); todo(); setInterval(todo, 1000);

// Recarga diaria a las 3:00 para tomar versiones nuevas; solo si la página responde
setInterval(async () => {
  if (hhmm(Date.now() / 1000).slice(0, 2) !== '03' || Date.now() - arranque < 2 * 3600e3) return;
  try { if ((await fetch(location.pathname, { cache: 'no-store' })).ok) location.reload(); } catch (e) { /* sin red: se intenta luego */ }
}, 600e3);
}
