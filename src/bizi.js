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
const WALK = 1.2, DETOUR = 1.3, BIKE = 4.2, UNLOCK = 60, DOCK = 30, NEAR = 600;
// fixed = [nº estación de salida, nº de llegada] (elegidas antes y guardadas en la URL): se usan esas.
export async function biziTrip(origin, dest, fixed = null) {
  const list = await loadBizi();
  if (fixed) {
    const a = list.find((s) => s.num === fixed[0]), b = list.find((s) => s.num === fixed[1]);
    if (a && b) {
      const da = dist(a.p, origin), db = dist(b.p, dest), rideM = dist(a.p, b.p) * DETOUR, ride = rideM / BIKE;
      const n = new Date(), total = (da * DETOUR) / WALK + UNLOCK + ride + DOCK + (db * DETOUR) / WALK;
      return { total, ride, rideM, walkA: da, walkB: db, from: a, to: b, arrive: n.getHours() * 3600 + n.getMinutes() * 60 + n.getSeconds() + total };
    }
  }
  if (dist(origin, dest) < 800) return null;
  const A = list.filter((s) => s.on && s.bikes > 0).map((s) => ({ s, d: dist(s.p, origin) })).filter((x) => x.d <= NEAR).sort((a, b) => a.d - b.d).slice(0, 6);
  const B = list.filter((s) => s.on && s.docks > 0).map((s) => ({ s, d: dist(s.p, dest) })).filter((x) => x.d <= NEAR).sort((a, b) => a.d - b.d).slice(0, 6);
  let best = null;
  for (const a of A) for (const b of B) {
    if (a.s.id === b.s.id) continue;
    const rideM = dist(a.s.p, b.s.p) * DETOUR, ride = rideM / BIKE;
    const total = (a.d * DETOUR) / WALK + UNLOCK + ride + DOCK + (b.d * DETOUR) / WALK;
    if (!best || total < best.total) best = { total, ride, rideM, walkA: a.d, walkB: b.d, from: a.s, to: b.s };
  }
  if (!best) return null;
  const n = new Date(), nowSec = n.getHours() * 3600 + n.getMinutes() * 60 + n.getSeconds();
  return { ...best, arrive: nowSec + best.total };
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
