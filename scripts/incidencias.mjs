// Ayuda para la revisión diaria de alteraciones (ver incidencias/README.md).
//   node scripts/incidencias.mjs            -> avisos del RSS de Avanza: fecha, líneas, planos, si ya están interpretados
//                                              y, para cada línea afectada, sus paradas por sentido (id: nombre)
//   node scripts/incidencias.mjs --check    -> valida incidencias/interpretacion.json contra network.json (sale con 1 si hay errores)
//   node scripts/incidencias.mjs --line 35  -> sólo los avisos de esa línea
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

if (args.includes("--check")) check(); else await list();
