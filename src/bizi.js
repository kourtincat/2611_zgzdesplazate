// Bizi (cliente): estaciones en vivo desde /api/bizi, capa del mapa y búsqueda de las más cercanas.
// La capa sólo se ve en la pantalla Bizi; «Cerca de mí» usa biziNear() para su bloque «Bizi cerca».
import { app, esc, toast, go, myPos } from "./app.js";
import { setBizi, showLayers, showPopup } from "./map.js";

export const biziState = { stations: [], at: 0, stale: false };
// Bizi se presenta como una «línea» más (lista de líneas, opciones de trayecto): su insignia con el color corporativo.
export const BIZI = { short: "Bizi", color: "#54a097", text: "#fff" };

export async function loadBizi(force = false) {
  if (!force && biziState.stations.length && Date.now() - biziState.at < 60000) return biziState.stations;
  try {
    const r = await (await fetch("/api/bizi")).json();
    if (r.stations?.length) { biziState.stations = r.stations; biziState.at = Date.now(); biziState.stale = !!r.stale; setBizi(app.map, r.stations); }
    if (!r.ok) toast("Bizi no responde ahora mismo");
  } catch { toast("Bizi no responde ahora mismo"); }
  return biziState.stations;
}
export const showBizi = (on) => showLayers(app.map, ["bizi", "bizi-labels"], on);

const dist = (a, b) => { const k = Math.cos((a[1] * Math.PI) / 180) * 111320; return Math.hypot((a[0] - b[0]) * k, (a[1] - b[1]) * 110540); };
export async function biziNear(p, max = 3, radius = 500) {
  const list = await loadBizi();
  return list.map((s) => ({ ...s, d: dist(s.p, p) })).filter((s) => s.d <= radius).sort((a, b) => a.d - b.d).slice(0, max);
}

export const biziClass = (s) => (!s.on ? "off" : s.bikes === 0 ? "none" : s.bikes < 5 ? "low" : "");
export const biziLegend = `<span class="bz-key"><span class="bz-dot"></span>5+ bicis <span class="bz-dot low"></span>1-4 <span class="bz-dot none"></span>ninguna <span class="bz-dot off"></span>fuera de servicio</span>`;
export function biziPopup(s) {
  showPopup(app.map, s.p, `<b>Bizi${s.num ? ` ${s.num}` : ""} · ${esc(s.name)}</b>
    <span>${s.on ? `<b class="live">${s.bikes}</b> bicis · ${s.docks} anclajes libres` : "Estación fuera de servicio"}</span>
    <span>${s.updated ? `actualizado ${s.updated.slice(11, 16)}` : ""}</span>
`);
}
export function onBiziClick(f) {
  if (f.layer.id !== "bizi") return false;
  const s = biziState.stations.find((x) => String(x.id) === String(f.properties.id));
  if (s) biziPopup(s);
  return !!s;
}

// Trayecto en Bizi de estación a estación (como una línea más): andar ≤ 600 m a una estación con bicis,
// pedalear (≈ 15 km/h, la calle no es recta) hasta otra con anclajes libres a ≤ 600 m del destino y andar.
// Sólo si compensa: más de 800 m en línea recta. null si no hay estaciones útiles.
const WALK = 1.2, DETOUR = 1.3, BIKE = 4.2, UNLOCK = 60, DOCK = 30, NEAR = 700;
// Margen: una estación con 1-2 bicis (o anclajes) puede quedarse a 0 mientras llegas. Se prefiere la más cercana
// que tenga al menos OK; si no hay ninguna así, la más cercana con alguna.
export const OK = 3;
const nowSec = () => { const n = new Date(); return n.getHours() * 3600 + n.getMinutes() * 60 + n.getSeconds(); };
const walkT = (m) => (m * DETOUR) / WALK;

// Elige estación junto a un punto según lo que necesitas ahí: «bikes» al salir, «docks» al llegar.
// Devuelve la elegida y, si la más cercana no valía (sin bicis/anclajes suficientes o fuera de servicio), cuál era y por qué.
function pickStation(list, p, need, exclude = null) {
  const near = list.filter((s) => s.id !== exclude).map((s) => ({ s, d: dist(s.p, p) })).filter((x) => x.d <= NEAR).sort((a, b) => a.d - b.d);
  const has = (x) => x.s.on && x.s[need] > 0;
  const pick = near.find((x) => has(x) && x.s[need] >= OK) || near.find(has);
  if (!pick) return null;
  const closest = near[0];
  const skipped = closest && closest.s.id !== pick.s.id ? { s: closest.s, d: closest.d, why: !closest.s.on ? "fuera de servicio" : `${closest.s[need]} ${need === "bikes" ? "bici" : "anclaje"}${closest.s[need] === 1 ? "" : "s"}` } : null;
  return { ...pick, skipped, low: pick.s[need] < OK };
}
const trip = (a, b, origin, dest) => {
  const rideM = dist(a.s.p, b.s.p) * DETOUR, ride = rideM / BIKE, total = walkT(a.d) + UNLOCK + ride + DOCK + walkT(b.d);
  return { total, ride, rideM, walkA: a.d, walkB: b.d, from: a.s, to: b.s, skippedA: a.skipped || null, skippedB: b.skipped || null,
    lowA: a.s.bikes < OK, lowB: b.s.docks < OK, arrive: nowSec() + total };
};

// Trayecto en Bizi de estación a estación (como una línea más). fixed = [nº salida, nº llegada] de la URL: se usan
// esas estaciones, pero si ya no tienen bicis/anclajes suficientes se indica la alternativa (better).
export async function biziTrip(origin, dest, fixed = null) {
  const list = await loadBizi();
  const A = pickStation(list, origin, "bikes"), B = A && pickStation(list, dest, "docks", A.s.id);
  if (fixed) {
    const a = list.find((x) => x.num === fixed[0]), b = list.find((x) => x.num === fixed[1]);
    if (a && b) {
      const o = trip({ s: a, d: dist(a.p, origin) }, { s: b, d: dist(b.p, dest) }, origin, dest);
      const okNow = a.on && a.bikes >= OK && b.on && b.docks >= OK;
      if (!okNow && A && B && (A.s.id !== a.id || B.s.id !== b.id)) o.better = trip(A, B, origin, dest);
      return o;
    }
  }
  if (dist(origin, dest) < 800 || !A || !B) return null;
  return trip(A, B, origin, dest);
}

// Ruta real en bici entre las dos estaciones (servidor → OSRM, prefiere carriles bici). Ajusta tiempos del trayecto.
export async function withBikeRoute(o) {
  try {
    const q = (p) => `${p[0]},${p[1]}`;
    const r = await (await fetch(`/api/bikeroute?from=${q(o.from.p)}&to=${q(o.to.p)}`)).json();
    if (!r.coords) return o;
    const ride = Math.max(r.s, r.m / BIKE), total = o.total - o.ride + ride;
    return { ...o, route: r, rideM: r.m, ride, total, arrive: o.arrive - o.total + total };
  } catch { return o; }
}
