// Desvíos en vigor aplicados al recorrido de cada línea, para planificar viajes reales:
// - las paradas suprimidas no sirven ni para subir ni para bajar;
// - las paradas provisionales sí, en su sitio a lo largo del desvío;
// - el rodeo suma tiempo en proporción a lo que se alarga el trazado.
// Fuente: /api/alerts (avisos de Avanza interpretados en incidencias/interpretacion.json).
//
// seqOf(net, route, dirIdx) devuelve la secuencia de paradas con servicio de ese sentido:
//   { ids[], t[] (s desde la cabecera), idx[] (índice en el GTFS, o null si es provisional), geo[], prov: Set(pos), notes[] }
// Sin desvío, ids/t son los del GTFS e idx es null (identidad).
import { haversine, cumulative, project, pointAt } from "./geo.js";

let items = [], loadedAt = 0, inflight = null, version = 0;
const seqs = new Map();      // `${route.id}|${dirIdx}` -> secuencia (sólo líneas con desvío)
const provServed = {};       // id de parada provisional -> [{ route, dirIdx, pos }]
export const altStops = {};  // paradas provisionales sin poste propio: id -> { name, p, prov: true }

export const stopInfo = (net, id) => net.stops[id] || altStops[id];
export const altVersion = () => version;

export function loadAlterations(net, force = false) {
  if (!force && loadedAt && Date.now() - loadedAt < 10 * 60e3) return Promise.resolve(false);
  return (inflight ||= fetch("/api/alerts").then((r) => r.json()).then((res) => {
    items = res.items || []; loadedAt = Date.now(); build(net); return true;
  }).catch(() => false).finally(() => (inflight = null)));
}

// Desvíos de una línea vigentes ahora (digest por línea).
function active(short) {
  const now = Date.now(), out = [];
  for (const x of items) {
    const g = x.digest?.[short];
    if (!g || g.from > now || (g.until ?? x.until ?? Infinity) < now) continue;
    out.push(g);
  }
  return out;
}

function build(net) {
  seqs.clear(); version++;
  for (const k of Object.keys(provServed)) delete provServed[k];
  for (const k of Object.keys(altStops)) delete altStops[k];
  if (!net) return;
  const shorts = new Set(items.flatMap((x) => Object.keys(x.digest || {})));
  for (const r of net.routes) {
    if (!shorts.has(r.short)) continue;
    const gs = active(r.short); if (!gs.length) continue;
    r.dirs.forEach((d, dirIdx) => {
      const s = makeSeq(net, r, dirIdx, d, gs);
      if (!s) return;
      seqs.set(`${r.id}|${dirIdx}`, s);
      s.prov.forEach((pos) => (provServed[s.ids[pos]] ??= []).push({ route: r, dirIdx, pos }));
    });
  }
}

function makeSeq(net, r, dirIdx, d, gs) {
  const h = d.headsign, cut = new Set(), detours = [], notes = [];
  let n = 0;
  for (const g of gs) {
    const sup = (g.suppressed?.[h] || []).map(String), provs = [];
    sup.forEach((id) => cut.add(id));
    for (const s of g.provisional?.[h] || []) {
      const id = s?.stop != null && net.stops[String(s.stop)] ? String(s.stop) : s?.p ? `prov:${r.id}:${dirIdx}:${n++}` : null;
      if (!id) continue; // sólo un nombre, sin situar: no se puede usar
      const p = net.stops[id]?.p || s.p;
      if (!net.stops[id]) altStops[id] = { name: s.name, p, prov: true };
      provs.push({ id, p });
    }
    if (!sup.length && !provs.length) continue;
    notes.push(g.summary);
    // Tramos del desvío: los trazados interpretados o, si no hay, de la parada anterior a la primera suprimida
    // a la siguiente a la última, pasando por las provisionales.
    const vs = [].concat(g.detour?.[h] || []).map((v) => ({ i: v.from == null ? 0 : d.stops.indexOf(String(v.from)), k: v.to == null ? d.stops.length - 1 : d.stops.indexOf(String(v.to)), path: v.path }))
      .filter((v) => v.i >= 0 && v.k > v.i && v.path?.length > 1);
    if (!vs.length && sup.length) {
      const js = sup.map((id) => d.stops.indexOf(id)).filter((j) => j >= 0);
      if (js.length) {
        const i = Math.max(0, Math.min(...js) - 1), k = Math.min(d.stops.length - 1, Math.max(...js) + 1);
        vs.push({ i, k, path: [net.stops[d.stops[i]].p, ...provs.map((x) => x.p), net.stops[d.stops[k]].p] });
      }
    }
    for (const v of vs) { v.cum = cumulative(v.path); v.len = v.cum[v.cum.length - 1]; v.provs = []; detours.push(v); }
    // Cada provisional, en el tramo cuyo trazado le pasa más cerca.
    for (const x of provs) {
      let best = null;
      for (const v of vs) { const pr = project(v.path, v.cum, x.p); if (!best || pr.dist < best.pr.dist) best = { v, pr }; }
      if (best && best.pr.dist < 250) best.v.provs.push({ ...x, f: best.pr.along / (best.v.len || 1) });
    }
  }
  if (!cut.size && !detours.some((v) => v.provs.length)) return null;
  // Tiempo del rodeo: el del tramo original estirado según la longitud del desvío (nunca menos).
  for (const v of detours) {
    const origT = d.offsets[v.k] - d.offsets[v.i], origL = (d.along[v.k] - d.along[v.i]) || 1;
    v.T = origT * Math.max(1, v.len / origL); v.extra = v.T - origT;
    v.provs.sort((a, b) => a.f - b.f);
  }
  const ids = [], t = [], idx = [], geo = [], prov = new Set();
  let shift = 0;
  for (let j = 0; j < d.stops.length; j++) {
    for (const v of detours) if (v.k === j) shift += v.extra;
    const id = d.stops[j];
    if (!cut.has(id)) { ids.push(id); t.push(d.offsets[j] + shift); idx.push(j); geo.push({ a: d.along[j] }); }
    for (const v of detours) if (v.i === j) for (const x of v.provs) {
      prov.add(ids.length); ids.push(x.id); t.push(d.offsets[j] + shift + x.f * v.T); idx.push(null); geo.push({ v, f: x.f });
    }
  }
  return { ids, t, idx, geo, prov, notes, detours, d };
}

const plain = new WeakMap();
export function seqOf(route, dirIdx) {
  const s = seqs.get(`${route.id}|${dirIdx}`);
  if (s) return s;
  const d = route.dirs[dirIdx];
  let p = plain.get(d);
  if (!p) plain.set(d, (p = { ids: d.stops, t: d.offsets, idx: null, geo: null, prov: null, notes: [], detours: [], d }));
  return p;
}
export const idxAt = (s, pos) => (s.idx ? s.idx[pos] : pos);
export const isProv = (s, pos) => !!s.prov?.has(pos);

// Sentidos que paran en una parada (posición en su secuencia con desvíos): sin las suprimidas, con las provisionales.
export function servedAt(net, id) {
  const out = [];
  for (const x of net.byStop[id] || []) {
    const s = seqOf(x.route, x.dirIdx);
    if (!s.idx) { out.push({ route: x.route, dirIdx: x.dirIdx, pos: x.idx, seq: s }); continue; }
    const pos = s.idx.indexOf(x.idx);
    if (pos >= 0) out.push({ route: x.route, dirIdx: x.dirIdx, pos, seq: s });
  }
  for (const x of provServed[id] || []) out.push({ ...x, seq: seqOf(x.route, x.dirIdx) });
  return out;
}
// Paradas provisionales cerca de un punto (las de poste propio ya salen en stopsNear si tienen otras líneas).
export function provsNear(net, p, radius) {
  return Object.keys(provServed).filter((id) => !net.byStop[id]).map((id) => ({ id, d: haversine(p, stopInfo(net, id).p) })).filter((x) => x.d <= radius);
}
// Paradas a ≤ 200 m de una provisional (para transbordar a pie).
const walkCache = new Map();
export function walkNear(net, id) {
  if (net.walk[id]) return net.walk[id];
  const k = `${version}|${id}`;
  if (!walkCache.has(k)) { const p = stopInfo(net, id).p; walkCache.set(k, Object.keys(net.byStop).map((b) => ({ id: b, d: haversine(p, net.stops[b].p) })).filter((x) => x.d <= 200)); }
  return walkCache.get(k);
}

// Trazado de un tramo en bus (de la posición `from` a la `to` de su secuencia), siguiendo el desvío si lo hay.
// g: geometría del sentido (d.real o d.flat).
export function legPath(s, from, to, g, step = 25) {
  const pts = [], along = (a, b) => { for (let a2 = a; a2 < b; a2 += step) pts.push(g.at(a2)); pts.push(g.at(b)); };
  const slice = (v, f0, f1) => {
    const a = f0 * v.len, b = f1 * v.len;
    pts.push(pointAt(v.path, v.cum, a));
    for (let i = 0; i < v.path.length; i++) if (v.cum[i] > a && v.cum[i] < b) pts.push(v.path[i]);
    pts.push(pointAt(v.path, v.cum, b));
  };
  if (!s.geo) { along(s.d.along[from], s.d.along[to]); return pts; }
  for (let u = from; u < to; u++) {
    const A = s.geo[u], B = s.geo[u + 1];
    if (A.a != null && B.a != null) {
      // Entre dos paradas del recorrido: si en medio hay un desvío entero, se va por él.
      const ja = s.idx[u], jb = s.idx[u + 1], v = s.detours.find((x) => x.i >= ja && x.k <= jb);
      if (v) { along(A.a, s.d.along[v.i]); slice(v, 0, 1); along(s.d.along[v.k], B.a); } else along(A.a, B.a);
    } else if (A.a != null) { along(A.a, s.d.along[B.v.i]); slice(B.v, 0, B.f); }
    else if (B.a != null) { slice(A.v, A.f, 1); along(s.d.along[A.v.k], B.a); }
    else slice(A.v, A.f, B.f);
  }
  return pts;
}
