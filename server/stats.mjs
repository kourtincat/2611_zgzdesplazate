// Contador propio y anónimo para la analítica pública: sólo totales por día, nunca quién ni desde dónde.
//   - visitas: cargas de la app (sin cookies ni identificadores: no se cuentan personas, sólo aperturas)
//   - postes y líneas consultados: cuántas veces se abrió cada uno
// Se guarda en data/stats/AAAA-MM-DD.json (se vuelca cada 5 min y al cerrar). Ninguna IP, hora exacta ni secuencia.
import fs from "node:fs";
import path from "node:path";

const DIR = path.join(process.cwd(), "data", "stats");
const day = (t = Date.now()) => new Date(t).toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" });
let cur = null, dirty = false;

function load(d) {
  try { return JSON.parse(fs.readFileSync(path.join(DIR, `${d}.json`), "utf8")); } catch { return { day: d, visitas: 0, postes: {}, lineas: {} }; }
}
function today() {
  const d = day();
  if (!cur || cur.day !== d) { if (cur && dirty) flush(); cur = load(d); }
  return cur;
}
export function flush() {
  if (!cur || !dirty) return;
  try { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(path.join(DIR, `${cur.day}.json`), JSON.stringify(cur)); dirty = false; } catch {}
}
setInterval(flush, 5 * 60e3).unref?.();
for (const sig of ["SIGTERM", "SIGINT"]) process.once(sig, () => { flush(); process.exit(0); });

// t: "visita" | "poste" (k = nº de poste) | "linea" (k = línea). Claves cortas y validadas: nada de texto libre.
export function hit(t, k) {
  const s = today();
  if (t === "visita") s.visitas++;
  else if (t === "poste" && /^\d{1,5}$/.test(String(k))) s.postes[k] = (s.postes[k] || 0) + 1;
  else if (t === "linea" && /^[A-Za-z0-9]{1,5}$/.test(String(k))) { const L = String(k).toUpperCase(); s.lineas[L] = (s.lineas[L] || 0) + 1; }
  else return false;
  dirty = true;
  return true;
}
export const statsDir = DIR;
