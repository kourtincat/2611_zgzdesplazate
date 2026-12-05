// Exportación diaria de datos abiertos al repositorio público 2611_zgzdesplazate-data (y su visor en GitHub Pages).
// Sólo datos agregados y anónimos:
//   - puntualidad: lo que anunció Avanza frente a cuándo pasó el bus (lo mide el servidor, no los usuarios)
//   - frecuencias: intervalo real entre buses por línea y hora
//   - uso: visitas, postes y líneas consultados, subidas y bajadas más comunes (totales por día, nunca registros sueltos)
//   - incidencias: alteraciones del servicio publicadas por Avanza
// Uso (en el servidor, como el usuario zgz):  node server/export.mjs [--dia AAAA-MM-DD] [--sin-push]
// Por defecto exporta el día de ayer y rehace los resúmenes de los últimos 28 días.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { alerts } from "./alerts.mjs";

const ROOT = process.cwd(), DATA = path.join(ROOT, "data"), SNAP = path.join(DATA, "snapshots");
const REPO = process.env.DATA_REPO || "/home/zgz/datos";
const KEY = process.env.DATA_REPO_KEY || "/home/zgz/.ssh/datos_github";
const net = JSON.parse(fs.readFileSync(path.join(ROOT, "public", "data", "network.json"), "utf8"));
const byCode = {}; for (const [id, s] of Object.entries(net.stops)) if (s.code) byCode[s.code] = s;
const args = process.argv.slice(2), arg = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };

const madrid = (t) => new Date(t).toLocaleString("sv-SE", { timeZone: "Europe/Madrid" }); // «AAAA-MM-DD hh:mm:ss»
const dayOf = (t) => madrid(t).slice(0, 10), hourOf = (t) => +madrid(t).slice(11, 13);
const yesterday = () => dayOf(Date.now() - 864e5);
const DAY = arg("--dia") || yesterday();
const DAYS28 = Array.from({ length: 28 }, (_, i) => dayOf(Date.parse(`${DAY}T12:00:00Z`) - i * 864e5));
const tipoDia = (d) => ["domingo", "laborable", "laborable", "laborable", "laborable", "laborable", "sábado"][new Date(`${d}T12:00:00Z`).getUTCDay()];

const readNd = (f) => { try { return fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; } };
const q = (arr, p) => { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b), i = (s.length - 1) * p, lo = Math.floor(i); return +(s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo)).toFixed(1); };
const csvCell = (v) => (v == null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const csv = (head, rows) => [head.join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\n") + "\n";
const write = (rel, text) => { const f = path.join(REPO, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const nombre = (code) => byCode[code]?.name || "";
const bucket = (m) => (m <= 2 ? "0-2" : m <= 5 ? "3-5" : m <= 10 ? "6-10" : m <= 20 ? "11-20" : "21+");

// ---------- Puntualidad: error = minutos reales - minutos anunciados (positivo = llegó más tarde de lo anunciado) ----------
function puntualidad(days, byPoste) {
  const g = new Map();
  for (const d of days) for (const e of readNd(path.join(SNAP, `${d}.punct.ndjson`))) {
    if (!Number.isFinite(e.err)) continue;
    const k = byPoste ? `${e.line}|${e.poste}|${bucket(e.m)}` : `${e.line}`;
    (g.get(k) || g.set(k, []).get(k)).push(e.err);
  }
  return [...g].map(([k, errs]) => {
    const [line, poste, tramo] = k.split("|");
    const ok = errs.filter((x) => Math.abs(x) <= 2).length, late = errs.filter((x) => x > 2).length;
    const base = [errs.length, q(errs, 0.5), q(errs, 0.25), q(errs, 0.75), Math.round((ok / errs.length) * 100), Math.round((late / errs.length) * 100)];
    return byPoste ? [line, poste, nombre(+poste), tramo, ...base] : [line, ...base];
  }).sort((a, b) => String(a[0]).localeCompare(String(b[0]), "es", { numeric: true }) || (byPoste ? a[1] - b[1] : 0));
}
const P_HEAD = ["muestras", "error_mediano_min", "p25_min", "p75_min", "pct_a_tiempo_2min", "pct_mas_tarde"];

// ---------- Frecuencias: minutos entre pasos consecutivos del mismo poste, por línea, tipo de día y hora ----------
function frecuencias(days) {
  const g = new Map();
  for (const d of days) {
    const by = new Map();
    for (const p of readNd(path.join(SNAP, `${d}.passes.ndjson`))) { const k = `${p.line}|${p.poste}`; (by.get(k) || by.set(k, []).get(k)).push(p.t); }
    for (const [k, ts] of by) {
      ts.sort((a, b) => a - b);
      for (let i = 1; i < ts.length; i++) {
        const gap = (ts[i] - ts[i - 1]) / 60000;
        if (gap < 1.5 || gap > 90) continue; // el mismo bus detectado dos veces, o un hueco sin datos
        const key = `${k.split("|")[0]}|${tipoDia(d)}|${hourOf(ts[i])}`;
        (g.get(key) || g.set(key, []).get(key)).push(gap);
      }
    }
  }
  return [...g].map(([k, gaps]) => { const [line, tipo, hora] = k.split("|"); return [line, tipo, +hora, gaps.length, q(gaps, 0.5), q(gaps, 0.25), q(gaps, 0.75)]; })
    .sort((a, b) => String(a[0]).localeCompare(String(b[0]), "es", { numeric: true }) || a[1].localeCompare(b[1]) || a[2] - b[2]);
}
const F_HEAD = ["linea", "tipo_dia", "hora", "intervalos", "intervalo_mediano_min", "p25_min", "p75_min"];

// ---------- Uso: contador anónimo por día + subidas y bajadas (agregadas; sin registros sueltos) ----------
function uso(days) {
  const add = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
  const postes = new Map(), lineas = new Map(), subidas = new Map(), bajadas = new Map();
  let visitas = 0;
  const set = new Set(days);
  for (const d of days) {
    let s = null; try { s = JSON.parse(fs.readFileSync(path.join(DATA, "stats", `${d}.json`), "utf8")); } catch {}
    if (!s) continue;
    visitas += s.visitas || 0;
    for (const [k, n] of Object.entries(s.postes || {})) add(postes, k, n);
    for (const [k, n] of Object.entries(s.lineas || {})) add(lineas, k, n);
  }
  for (const b of readNd(path.join(DATA, "boardings.ndjson"))) {
    if (b.demo || b.quality === "baja" || !set.has(dayOf(b.ts))) continue;
    if (b.code) add(subidas, `${b.code}|${b.line}`);
    if (b.destCode) add(bajadas, `${b.destCode}|${b.line}`);
  }
  const rows = [["visitas", "", "", "", visitas]];
  const top = (m, tipo, max = 100) => [...m].sort((a, b) => b[1] - a[1]).slice(0, max).forEach(([k, n]) => {
    const [a, b] = k.split("|");
    rows.push(tipo === "linea" ? [tipo, "", "", a, n] : [tipo, a, nombre(+a), b || "", n]);
  });
  top(postes, "poste_consultado"); top(lineas, "linea"); top(subidas, "subida"); top(bajadas, "bajada");
  return rows;
}
const U_HEAD = ["tipo", "poste", "nombre", "linea", "veces"];

// ---------- Incidencias: alteraciones de Avanza (se acumulan sin repetir) ----------
async function incidencias() {
  const f = path.join(REPO, "resumen", "incidencias.csv"), known = new Map();
  try {
    const [, ...lines] = fs.readFileSync(f, "utf8").trim().split("\n");
    for (const l of lines) { const cols = l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"')); known.set(cols[4], cols); }
  } catch {}
  const r = await alerts().catch(() => ({ items: [] }));
  for (const x of r.items || []) known.set(x.url, [dayOf(x.date), x.until ? dayOf(x.until) : "", x.lines.join(" "), x.title, x.url]);
  return [...known.values()].sort((a, b) => b[0].localeCompare(a[0]));
}

async function main() {
  if (!fs.existsSync(path.join(REPO, ".git"))) throw new Error(`No está el repositorio de datos en ${REPO}`);
  const git = (...a) => execFileSync("git", ["-C", REPO, ...a], { stdio: "pipe", env: { ...process.env, GIT_SSH_COMMAND: `ssh -i ${KEY} -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new` } }).toString();
  if (!args.includes("--sin-push")) try { git("pull", "--ff-only", "-q"); } catch {}

  // Día concreto
  write(`dias/${DAY}/puntualidad.csv`, csv(["linea", "poste", "nombre", "tramo_anunciado_min", ...P_HEAD], puntualidad([DAY], true)));
  write(`dias/${DAY}/frecuencias.csv`, csv(F_HEAD, frecuencias([DAY])));
  write(`dias/${DAY}/uso.csv`, csv(U_HEAD, uso([DAY])));
  // Resúmenes de 28 días
  write("resumen/puntualidad_lineas.csv", csv(["linea", ...P_HEAD], puntualidad(DAYS28, false)));
  write("resumen/puntualidad_postes.csv", csv(["linea", "poste", "nombre", "tramo_anunciado_min", ...P_HEAD], puntualidad(DAYS28, true)));
  write("resumen/frecuencias.csv", csv(F_HEAD, frecuencias(DAYS28)));
  write("resumen/uso.csv", csv(U_HEAD, uso(DAYS28)));
  write("resumen/incidencias.csv", csv(["publicada", "hasta", "lineas", "titulo", "url"], await incidencias()));
  // Índice para el visor
  const dias = fs.existsSync(path.join(REPO, "dias")) ? fs.readdirSync(path.join(REPO, "dias")).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().reverse() : [];
  write("indice.json", JSON.stringify({ generado: madrid(Date.now()), ultimo_dia: DAY, ventana_resumen_dias: 28, dias }, null, 1) + "\n");
  // Visor (se copia del proyecto para que siempre esté al día)
  const viewer = path.join(ROOT, "server", "datos-visor", "index.html");
  if (fs.existsSync(viewer)) write("index.html", fs.readFileSync(viewer, "utf8"));

  if (args.includes("--sin-push")) return console.log(`Exportado ${DAY} en ${REPO} (sin subir)`);
  git("add", "-A");
  const changed = git("status", "--porcelain").trim();
  if (!changed) return console.log("Sin cambios");
  git("-c", "user.name=ZGZ Desplázate (servidor)", "-c", "user.email=59604224+kourtincat@users.noreply.github.com", "commit", "-q", "-m", `Datos del ${DAY}`);
  git("push", "-q", "origin", "HEAD:main");
  console.log(`Exportado y subido: ${DAY}`);
}
main().catch((e) => { console.error(String(e.message || e)); process.exit(1); });
