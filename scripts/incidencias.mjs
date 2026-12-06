// Ayuda para la revisión diaria de alteraciones (ver incidencias/README.md).
//   node scripts/incidencias.mjs            -> avisos del RSS de Avanza: fecha, líneas, planos, si ya están interpretados
//                                              y, para cada línea afectada, sus paradas por sentido (id: nombre)
//   node scripts/incidencias.mjs --check    -> valida incidencias/interpretacion.json contra network.json (sale con 1 si hay errores)
//   node scripts/incidencias.mjs --line 35  -> sólo los avisos de esa línea
//   node scripts/incidencias.mjs --route    -> traza por calles (OSRM, perfil coche) el `path` de cada desvío a partir de
//                                              from → via → to, y lista las calles por las que pasa para compararlas con el aviso
import fs from "node:fs";
import path from "node:path";
import { feedItems } from "../server/alerts.mjs";

const net = JSON.parse(fs.readFileSync(path.join(process.cwd(), "public", "data", "network.json"), "utf8"));
const FILE = path.join(process.cwd(), "incidencias", "interpretacion.json");
const routeOf = (short) => net.routes.find((r) => !r.tram && r.short === short);
const args = process.argv.slice(2), only = args.includes("--line") ? args[args.indexOf("--line") + 1] : null;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function check() {
  const errs = [], warn = [];
  let j;
  try { j = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (e) { console.error("JSON no válido:", e.message); process.exit(1); }
  if (!Date.parse(j.updated)) errs.push("`updated` debe ser una fecha ISO con hora");
  for (const [url, it] of Object.entries(j.items || {})) {
    const at = url.replace(/^https:\/\/zaragoza\.avanzagrupo\.com/, "");
    if (!/^https:\/\/zaragoza\.avanzagrupo\.com\//.test(url)) errs.push(`${url}: la clave debe ser la URL del aviso en Avanza`);
    if ("until" in it && it.until !== null && !DAY.test(it.until)) errs.push(`${at}: until debe ser AAAA-MM-DD o null`);
    for (const [l, d] of Object.entries(it.lines || {})) {
      const r = routeOf(l);
      if (!r) { errs.push(`${at}: la línea ${l} no existe en network.json`); continue; }
      const heads = new Map(r.dirs.map((x) => [x.headsign, x]));
      if (!d.summary || d.summary.length > 220) errs.push(`${at} L${l}: summary obligatorio y de una frase (≤220 caracteres)`);
      for (const k of ["from", "until"]) if (d[k] != null && !DAY.test(d[k])) errs.push(`${at} L${l}: ${k} debe ser AAAA-MM-DD`);
      for (const k of ["dirs", "suppressed", "provisional"]) for (const h of Object.keys(d[k] || {}))
        if (!heads.has(h)) errs.push(`${at} L${l}: «${h}» no es un sentido de la línea (${[...heads.keys()].join(" / ")})`);
      for (const [h, vs] of Object.entries(d.detour || {})) for (const v of [].concat(vs)) {
        const dir = heads.get(h);
        if (!dir) { errs.push(`${at} L${l}: detour «${h}» no es un sentido de la línea`); continue; }
        const i = v.from == null ? 0 : dir.stops.indexOf(String(v.from)), k = v.to == null ? dir.stops.length - 1 : dir.stops.indexOf(String(v.to));
        if (i < 0 || k < 0) errs.push(`${at} L${l} → ${h}: detour.from/to deben ser paradas de ese sentido`);
        else if (i >= k) errs.push(`${at} L${l} → ${h}: detour.from va después de detour.to`);
        for (const w of v.via || []) if (!(Array.isArray(w) && w.length === 2) && !(w && typeof w === "object" && w.line) && !net.stops[String(w)]) errs.push(`${at} L${l} → ${h}: via ${w} no es una parada ni [lon, lat]`);
        if ((v.via?.length || (v.from != null && v.to != null)) && !(v.path?.length > 1)) errs.push(`${at} L${l} → ${h}: falta path (ejecuta --route)`);
      }
      for (const [h, list] of Object.entries(d.provisional || {})) for (const s of list) {
        if (typeof s === "string") continue;
        const p = s?.p, ok = s?.stop != null ? !!net.stops[String(s.stop)] : Array.isArray(p) && p.length === 2 && Math.abs(p[0] + 0.89) < 0.3 && Math.abs(p[1] - 41.65) < 0.3;
        if (!ok) errs.push(`${at} L${l} → ${h}: parada provisional mal situada (${JSON.stringify(s)}): usa { name, p: [lon, lat] } o { name, stop: "id" }`);
      }
      for (const [h, ids] of Object.entries(d.suppressed || {})) {
        const dir = heads.get(h); if (!dir) continue;
        for (const id of ids) if (!dir.stops.includes(String(id))) errs.push(`${at} L${l} → ${h}: la parada ${id} no está en ese sentido`);
      }
    }
  }
  for (const w of warn) console.warn("aviso:", w);
  if (errs.length) { for (const e of errs) console.error("ERROR:", e); process.exit(1); }
  console.log(`OK · ${Object.keys(j.items || {}).length} avisos interpretados`);
}

async function list() {
  const cur = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")).items || {} : {};
  const items = (await feedItems()).filter((x) => !only || x.lines.includes(only)).sort((a, b) => b.date - a.date);
  const day = (t) => (t ? new Date(t).toISOString().slice(0, 10) : "—");
  const lines = new Set();
  for (const x of items) {
    const c = cur[x.url];
    console.log(`\n### ${x.title}\n${x.url}\npublicado ${day(x.date)} · fin deducido ${day(x.until)} · líneas ${x.lines.join(", ") || "?"}`);
    console.log(c ? `interpretado: ${c.hide ? "oculto" : Object.keys(c.lines || {}).join(", ") || "(sin líneas)"}` : "interpretado: NO");
    if (x.images.length) console.log("planos:\n" + x.images.map((u) => "  " + u).join("\n"));
    console.log(x.body);
    x.lines.forEach((l) => lines.add(l));
  }
  console.log("\n## Paradas por línea y sentido");
  for (const l of [...lines].sort()) {
    const r = routeOf(l); if (!r) continue;
    for (const d of r.dirs) console.log(`\nL${l} → ${d.headsign}: ` + d.stops.map((s) => `${s}: ${net.stops[s].name}`).join(" | "));
  }
}

// Trazado por calles de cada desvío: from → via → to con OSRM.
// Perfil a pie: sigue las calles sin sentidos únicos ni prohibiciones a coches (los buses pasan por carriles y calles
// cerradas al tráfico); con paradas o puntos intermedios en cada calle del desvío se ciñe al recorrido real.
// `profile: "line"`: tramos rectos entre los puntos (calles rectas donde el enrutador da vueltas por sentidos únicos).
// `profile: "car"` en un desvío usa el perfil de coche (mejor por avenidas, donde a pie busca atajos).
const OSRM = "https://routing.openstreetmap.de/routed-foot/route/v1/driving/";
let base = OSRM;
const r5 = (x) => Math.round(x * 1e5) / 1e5;
// Un `via` puede ser una parada (id), un punto [lon, lat] o un tramo del recorrido oficial de otra línea por la misma
// calle: { "line": "35", "dir": "Parque Goya", "from": "17441", "to": "17443" } (sentido: prefijo del headsign; si
// from va después de to, el tramo se recorre al revés). Los tramos se copian tal cual; entre ellos, OSRM.
const dist = (a, b) => Math.hypot((a[0] - b[0]) * 83000, (a[1] - b[1]) * 111000);
function slice(w) {
  const r = routeOf(String(w.line)), d = r?.dirs.find((x) => x.headsign.startsWith(w.dir));
  if (!d) throw new Error(`via: no existe la línea ${w.line} → ${w.dir}`);
  let i = d.stops.indexOf(String(w.from)), k = d.stops.indexOf(String(w.to));
  if (i < 0 || k < 0) throw new Error(`via: ${w.from} o ${w.to} no están en L${w.line} → ${d.headsign}`);
  const rev = i > k, a0 = d.along[Math.min(i, k)], a1 = d.along[Math.max(i, k)], out = [];
  let acc = 0;
  for (let n = 0; n < d.shape.length; n++) {
    if (n) acc += dist(d.shape[n - 1], d.shape[n]);
    if (acc >= a0 && acc <= a1) out.push(d.shape[n]);
  }
  out.unshift(net.stops[d.stops[Math.min(i, k)]].p); out.push(net.stops[d.stops[Math.max(i, k)]].p);
  return rev ? out.reverse() : out;
}
async function osrm(pts) {
  const res = await fetch(base + pts.map((p) => `${r5(p[0])},${r5(p[1])}`).join(";") + "?overview=full&geometries=geojson&steps=true&continue_straight=true",
    { headers: { "User-Agent": "ZGZ-Desplazate/1.0 (+https://github.com/kourtincat/2611_zgzdesplazate)" }, signal: AbortSignal.timeout(20000) });
  const r = (await res.json()).routes?.[0];
  await new Promise((ok) => setTimeout(ok, 400)); // sin saturar el servicio público
  if (!r) throw new Error("sin ruta");
  const streets = [];
  for (const g of r.legs) for (const st of g.steps) if (st.name && streets.at(-1) !== st.name) streets.push(st.name);
  return { coords: r.geometry.coordinates, streets, m: r.distance };
}
async function route() {
  const j = JSON.parse(fs.readFileSync(FILE, "utf8"));
  for (const [url, it] of Object.entries(j.items || {})) for (const [l, d] of Object.entries(it.lines || {})) for (const [h, vs] of Object.entries(d.detour || {})) for (const v of [].concat(vs)) {
    if (only && l !== only) continue;
    base = v.profile === "car" ? OSRM.replace("routed-foot", "routed-car") : OSRM;
    const items = [...(v.from != null ? [v.from] : []), ...(v.via || []), ...(v.to != null ? [v.to] : [])];
    if (items.length < 2) { delete v.path; continue; }
    if (v.profile === "line") {
      v.path = items.map((w) => (Array.isArray(w) ? w : net.stops[String(w)].p)).map(([x, y]) => [r5(x), r5(y)]);
      console.log(`L${l} → ${h}: tramos rectos (${v.path.length} puntos)`);
      continue;
    }
    try {
      // Tramos: listas de puntos sueltos (se trazan con OSRM) y tramos copiados de otras líneas.
      const path = [], streets = [];
      let pend = [];
      const flush = async (next) => {
        const pts = [...pend, ...(next ? [next] : [])];
        if (pts.length > 1) { const r = await osrm(pts); path.push(...r.coords); streets.push(...r.streets); }
        pend = [];
      };
      for (const w of items) {
        if (w && typeof w === "object" && !Array.isArray(w)) {
          const s = slice(w);
          if (pend.length) { pend.push(s[0]); await flush(); }
          else if (path.length) { const r = await osrm([path.at(-1), s[0]]); path.push(...r.coords); streets.push(...r.streets); }
          path.push(...s); streets.push(`[L${w.line}]`);
          pend = [s.at(-1)];
        } else pend.push(Array.isArray(w) ? w : net.stops[String(w)].p);
      }
      await flush();
      v.path = path.map(([x, y]) => [r5(x), r5(y)]).filter((p, n, a) => !n || p[0] !== a[n - 1][0] || p[1] !== a[n - 1][1]);
      const m = v.path.reduce((s, p, n, a) => s + (n ? dist(a[n - 1], p) : 0), 0);
      console.log(`L${l} → ${h}: ${Math.round(m)} m · ${streets.filter((s, n, a) => s !== a[n - 1]).join(" → ")}`);
    } catch (e) { console.error(`L${l} → ${h}: ${e.message}`); }
  }
  fs.writeFileSync(FILE, JSON.stringify(j, null, 2) + "\n");
}

if (args.includes("--check")) check(); else if (args.includes("--route")) await route(); else await list();
