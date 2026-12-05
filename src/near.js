// Qué transporte hay cerca de un punto: postes a menos de R metros y, por cada línea, su poste más cercano.
// Lo usan la app (vista de lugar, barrio y estación Bizi) y el servidor (páginas SEO), así que no depende del
// navegador. byStop: { stopId: [{ route|r, dirIdx, idx }] } (la app usa «route»; el servidor, «r»).
import { PLACES, DISTRICTS } from "./places.js";

export const metres = (a, b) => { const k = Math.cos((a[1] * Math.PI) / 180) * 111320; return Math.hypot((a[0] - b[0]) * k, (a[1] - b[1]) * 110540); };
export const slugify = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/n\.?\s*º/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "x";

export function areaInfo(net, byStop, p, R = 450) {
  let stops = [];
  for (const r of [R, R * 2]) { // en las afueras, si no hay nada cerca, se amplía el radio
    stops = Object.keys(byStop).map((id) => ({ id, d: metres(net.stops[id].p, p) })).filter((x) => x.d <= r).sort((a, b) => a.d - b.d);
    if (stops.length) break;
  }
  const lines = new Map();
  for (const s of stops) for (const x of byStop[s.id]) {
    const route = x.route || x.r;
    if (!lines.has(route.id)) lines.set(route.id, { route, stopId: s.id, d: s.d, dirIdx: x.dirIdx, idx: x.idx });
  }
  return { stops, lines: [...lines.values()] };
}

// Lugares con página propia: destinos populares (/como-llegar/<id>) y barrios (/barrio/<slug>).
export const placeById = (id) => PLACES.find((x) => x.id === id) || null;
export const districtBySlug = (s) => DISTRICTS.find((x) => slugify(x.name) === s) || null;
export const biziSlug = (s) => `${s.num}-${slugify(s.name)}`;
export { PLACES, DISTRICTS };
