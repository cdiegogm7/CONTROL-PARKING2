// Trabajador en segundo plano del tablero del clima (clima.html).
// Lee los archivos públicos del satélite GOES-19 (NOAA) y le pasa a la página:
//   - los rayos (GLM), un archivo cada 20 segundos
//   - la temperatura de las nubes (ABI, banda 13), una imagen cada 10 minutos
importScripts('h5wasm.js');

const S3 = 'https://noaa-goes19.s3.amazonaws.com/';
const ZONA = { n: 6.6, s: 2.9, w: -76.8, e: -71.7 };   // Cundinamarca y alrededores
const REJILLA = { w: 170, h: 124 };                    // celdas de la imagen de nubes (unos 3 km)
const VENTANA = 3600;                                  // segundos de historia de rayos
let desfase = 0;                                       // ms; distinto de 0 solo en la simulación
let FS, vistos = new Set(), consecutivo = 0, ultimaNube = '';

const ahora = () => Date.now() + desfase;
const dos = (n, l = 2) => String(n).padStart(l, '0');

// carpeta por hora UTC: AAAA/día del año/HH/
function carpeta(ms) {
  const d = new Date(ms);
  const dia = Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / 864e5) + 1;
  return `${d.getUTCFullYear()}/${dos(dia, 3)}/${dos(d.getUTCHours())}/`;
}
// inicio de la medición, en segundos, según el nombre del archivo (_sAAAADDDHHMMSSd)
function inicio(clave) {
  const m = /_s(\d{4})(\d{3})(\d{2})(\d{2})(\d{2})/.exec(clave);
  return Date.UTC(+m[1], 0, +m[2], +m[3], +m[4], +m[5]) / 1000;
}
async function pedir(url) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 30000);
  try {
    const r = await fetch(url, { signal: c.signal, cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.arrayBuffer();
  } finally { clearTimeout(t); }
}
const pesos = new Map();
async function listar(prefijo) {
  const x = new TextDecoder().decode(await pedir(`${S3}?list-type=2&prefix=${prefijo}`));
  return [...x.matchAll(/<Key>([^<]+)<\/Key>.*?<Size>(\d+)</gs)].map(m => { pesos.set(m[1], +m[2]); return m[1]; });
}

/* ---------- Rayos ---------- */
function leerRayos(buf) {
  const nombre = `r${consecutivo++}.nc`;
  FS.writeFile(nombre, new Uint8Array(buf));
  let f;
  try {
    f = new h5wasm.File(nombre, 'r');
    const la = f.get('flash_lat').value, lo = f.get('flash_lon').value, r = [];
    for (let i = 0; i < la.length; i++)
      if (la[i] > ZONA.s && la[i] < ZONA.n && lo[i] > ZONA.w && lo[i] < ZONA.e) r.push([+la[i].toFixed(3), +lo[i].toFixed(3)]);
    return r;
  } finally { if (f) f.close(); FS.unlink(nombre); }
}
async function cicloRayos() {
  const t = ahora(), lista = [];
  for (const h of new Set([carpeta(t - VENTANA * 1000), carpeta(t)])) {
    lista.push(...await listar('GLM-L2-LCFA/' + h));
  }
  const s = t / 1000;
  const cola = lista.filter(k => !vistos.has(inicio(k)) && inicio(k) > s - VENTANA && inicio(k) + 20 <= s).reverse();
  postMessage({ tipo: 'lista', faltan: cola.length });
  const uno = async () => {
    for (let k; (k = cola.shift());) {
      try {
        const r = leerRayos(await pedir(S3 + k));
        vistos.add(inicio(k));
        postMessage({ tipo: 'rayos', t: inicio(k), r });
      } catch (e) { console.warn('Rayos: se reintenta', k, e); }
    }
  };
  await Promise.all([uno(), uno(), uno(), uno()]);
  for (const v of vistos) if (v < s - VENTANA - 600) vistos.delete(v);
}

/* ---------- Nubes ---------- */
// Posición de cada celda del mapa en el ángulo de barrido del satélite (manual GOES-R, PUG L1b/L2)
function angulos(lat0) {
  const H = 42164160, a = 6378137, b = 6356752.31414, rad = Math.PI / 180, L0 = lat0 * rad, e2 = 1 - (b / a) ** 2, r = [];
  for (let j = 0; j < REJILLA.h; j++) for (let i = 0; i < REJILLA.w; i++) {
    const la = (ZONA.n + (ZONA.s - ZONA.n) * j / (REJILLA.h - 1)) * rad, lo = (ZONA.w + (ZONA.e - ZONA.w) * i / (REJILLA.w - 1)) * rad;
    const pc = Math.atan((b / a) ** 2 * Math.tan(la)), rc = b / Math.sqrt(1 - e2 * Math.cos(pc) ** 2);
    const sx = H - rc * Math.cos(pc) * Math.cos(lo - L0), sy = -rc * Math.cos(pc) * Math.sin(lo - L0), sz = rc * Math.sin(pc);
    r.push([Math.asin(-sy / Math.hypot(sx, sy, sz)), Math.atan(sz / sx)]);
  }
  return r;
}
// El archivo pesa unos 24 MB: createLazyFile pide solo los pedazos que cubren la zona.
// Antes pregunta el tamaño con HEAD, que el servidor de la NOAA no permite desde otra página,
// así que se le responde con el tamaño que ya vino en la lista de archivos.
let pesoNube = 0;
self.XMLHttpRequest = class extends XMLHttpRequest {
  open(metodo, ...r) { this.cabeza = metodo === 'HEAD'; if (!this.cabeza) super.open(metodo, ...r); }
  send(...r) { if (!this.cabeza) super.send(...r); }
  get status() { return this.cabeza ? 200 : super.status; }
  getResponseHeader(n) {
    if (!this.cabeza) return super.getResponseHeader(n);
    return { 'content-length': String(pesoNube), 'accept-ranges': 'bytes' }[n.toLowerCase()] || null;
  }
};

const num = v => Number(v.length === undefined ? v : v[0]);
function leerNubes(url) {
  const nombre = `n${consecutivo++}.nc`;
  FS.createLazyFile('/', nombre, url, true, false);
  let f;
  try {
    f = new h5wasm.File(nombre, 'r');
    const at = (d, n) => num(f.get(d).attrs[n].value);
    const L0 = at('goes_imager_projection', 'longitude_of_projection_origin');
    const xs = at('x', 'scale_factor'), x0 = at('x', 'add_offset'), ys = at('y', 'scale_factor'), y0 = at('y', 'add_offset');
    const p = angulos(L0).map(([x, y]) => [Math.round((x - x0) / xs), Math.round((y - y0) / ys)]);
    let i0 = 1e9, i1 = 0, j0 = 1e9, j1 = 0;
    for (const [i, j] of p) { i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); }
    const d = f.get('CMI'), v = d.slice([[j0, j1 + 1], [i0, i1 + 1]]), an = i1 - i0 + 1;
    const es = at('CMI', 'scale_factor'), de = at('CMI', 'add_offset'), nulo = num(d.attrs._FillValue.value) & 0xffff;
    return Float32Array.from(p, ([i, j]) => { const q = v[(j - j0) * an + i - i0] & 0xffff; return q === nulo ? NaN : q * es + de - 273.15; });
  } finally { if (f) f.close(); FS.unlink(nombre); }
}
async function cicloNubes() {
  const t = ahora();
  let l = [];
  for (const m of [0, 3600e3]) {
    if (!l.length) l = (await listar('ABI-L2-CMIPF/' + carpeta(t - m) + 'OR_ABI-L2-CMIPF-M6C13')).filter(k => inicio(k) + 600 <= t / 1000);
  }
  const k = l.pop();
  if (!k || k === ultimaNube) return;
  pesoNube = pesos.get(k);
  const temp = leerNubes(S3 + k);
  pesos.clear();
  ultimaNube = k;
  // la imagen completa tarda 10 minutos; esta zona se barre hacia la mitad
  postMessage({ tipo: 'nubes', t: inicio(k) + 300, zona: ZONA, w: REJILLA.w, h: REJILLA.h, temp });
}

/* ---------- Ciclos ---------- */
async function repetir(fn, fuente, cada) {
  for (;;) {
    const t = Date.now();
    try { await fn(); postMessage({ tipo: 'bien', fuente }); }
    catch (e) { console.warn(fuente, e); postMessage({ tipo: 'error', fuente, texto: String(e && e.message || e) }); }
    await new Promise(r => setTimeout(r, Math.max(2000, cada - (Date.now() - t))));
  }
}
onmessage = async e => {
  desfase = e.data.desfase;
  vistos = new Set(e.data.vistos);
  FS = (await h5wasm.ready).FS;
  repetir(cicloRayos, 'rayos', 20000);
  repetir(cicloNubes, 'nubes', 60000);
};
