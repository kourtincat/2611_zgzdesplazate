// Reconstruye los pasos (*.passes.ndjson) y la puntualidad (*.punct.ndjson) desde los snapshots crudos
// (data/snapshots/AAAA-MM-DD.ndjson: todo lo que dijo Avanza cada 30 s) con el detector actual de recorder.mjs.
// Sirve cuando cambia el detector: los ficheros viejos se mueven a data/snapshots/antes-<fecha>/ (no se borra nada)
// y se conservan las entradas de puntualidad que vienen de usuarios («He subido»).
//   node server/rebuild-observations.mjs          -> sólo cuenta (no toca nada)
//   node server/rebuild-observations.mjs --write  -> reescribe; después, reiniciar el servicio
import fs from "node:fs";
import path from "node:path";
import { makeDetector } from "./recorder.mjs";

const SNAP = path.resolve(process.cwd(), "data", "snapshots");
const write = process.argv.includes("--write");
const day = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const lines = (f) => fs.readFileSync(path.join(SNAP, f), "utf8").split("\n").filter(Boolean);

const detect = makeDetector(), out = new Map(); // fichero -> líneas
const add = (f, o) => { if (!out.has(f)) out.set(f, []); out.get(f).push(JSON.stringify(o)); };
let snaps = 0;
for (const f of fs.readdirSync(SNAP).filter((x) => /^\d{4}-\d\d-\d\d\.ndjson$/.test(x)).sort()) {
  for (const l of lines(f)) {
    let s; try { s = JSON.parse(l); } catch { continue; }
    snaps++;
    for (const [p, rows] of Object.entries(s.postes || {})) {
      for (const ev of detect(+p, rows.map(([line, min]) => ({ line, min })), s.t)) {
        if (ev.pass) add(`${day(s.t)}.passes.ndjson`, ev.pass);
        if (ev.punct) add(`${day(s.t)}.punct.ndjson`, ev.punct);
      }
    }
  }
}
// Puntualidad aportada por usuarios: se queda tal cual.
const old = fs.readdirSync(SNAP).filter((x) => /\.(passes|punct)\.ndjson$/.test(x));
for (const f of old.filter((x) => x.endsWith(".punct.ndjson"))) for (const l of lines(f)) if (l.includes('"src":"user"')) { if (!out.has(f)) out.set(f, []); out.get(f).push(l); }

const count = (re, m) => [...m].filter(([f]) => re.test(f)).reduce((a, [, v]) => a + v.length, 0);
const before = new Map(old.map((f) => [f, lines(f)]));
const errs = [...out].filter(([f]) => f.endsWith(".punct.ndjson")).flatMap(([, v]) => v.map((l) => JSON.parse(l).err));
const hit = errs.length ? Math.round((100 * errs.filter((e) => Math.abs(e) <= 1).length) / errs.length) : 0;
console.log(`${snaps} snapshots leídos`);
console.log(`pasos: ${count(/passes/, before)} antes -> ${count(/passes/, out)} ahora`);
console.log(`puntualidad: ${count(/punct/, before)} antes -> ${count(/punct/, out)} ahora · acierto ±1 min: ${hit} %`);
if (!write) { console.log("(sin --write: no se ha tocado nada)"); process.exit(0); }

const bak = path.join(SNAP, `antes-${new Date().toISOString().slice(0, 10)}`);
fs.mkdirSync(bak, { recursive: true });
for (const f of old) fs.renameSync(path.join(SNAP, f), path.join(bak, f));
for (const [f, v] of out) fs.writeFileSync(path.join(SNAP, f), v.join("\n") + "\n");
console.log(`Escrito. Copia de los ficheros anteriores en ${bak}`);
process.exit(0);
