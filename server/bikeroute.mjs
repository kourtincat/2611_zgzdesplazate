// Ruta en bici entre dos estaciones Bizi, por calles y con preferencia por carriles bici: perfil «bike» de OSRM
// del servidor público de FOSSGIS (routing.openstreetmap.de, datos de OpenStreetMap).
// Sólo se envían coordenadas de estaciones Bizi (públicas), nunca la ubicación del usuario.
// Caché en memoria por par de puntos (las calles no cambian de un día para otro) para no cargar ese servicio.
const BASE = "https://routing.openstreetmap.de/routed-bike/route/v1/driving/";
const UA = "ZGZ-Desplazate/1.0 (+https://github.com/kourtincat/2611_zgzdesplazate)";
const cache = new Map(), MAX = 3000, TTL = 7 * 86400e3;
const r5 = (x) => Math.round(x * 1e5) / 1e5;

export async function bikeRoute(a, b) {
  const k = `${r5(a[0])},${r5(a[1])};${r5(b[0])},${r5(b[1])}`;
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < TTL) return hit.v;
  const res = await fetch(`${BASE}${k}?overview=full&geometries=geojson&steps=true`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw Object.assign(new Error(`rutas en bici: HTTP ${res.status}`), { code: 502 });
  const j = await res.json(), r = j.routes?.[0];
  if (j.code !== "Ok" || !r) throw Object.assign(new Error("sin ruta en bici"), { code: 404 });
  // Calles en orden, uniendo tramos seguidos de la misma vía. Sin nombre = carril bici / vía ciclista o paso.
  const streets = [];
  for (const s of r.legs[0].steps) {
    if (s.distance < 15) continue;
    const name = s.name || (s.mode === "pushing bike" ? "a pie con la bici" : "carril bici / vía ciclista");
    const last = streets[streets.length - 1];
    if (last && last.name === name) last.m += s.distance; else streets.push({ name, m: s.distance, push: s.mode === "pushing bike" });
  }
  const v = { coords: r.geometry.coordinates.map(([x, y]) => [r5(x), r5(y)]), m: Math.round(r.distance), s: Math.round(r.duration), streets: streets.map((x) => ({ ...x, m: Math.round(x.m) })) };
  if (cache.size >= MAX) cache.delete(cache.keys().next().value);
  cache.set(k, { at: Date.now(), v });
  return v;
}
