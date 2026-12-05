// Bizi Zaragoza: estaciones con bicis y anclajes libres, del feed GBFS del operador o, si falla, de la API del Ayuntamiento.
// Las fuentes son irregulares, así que:
//  - cada intento tiene 9 s y se prueban las dos fuentes, dos veces;
//  - una sola petición a la vez aunque pidan varios móviles;
//  - con datos de hace > 60 s se sirve lo último conocido al instante y se actualiza por detrás.
import fs from "node:fs";
import path from "node:path";

const URL_BIZI = "https://www.zaragoza.es/sede/servicio/urbanismo-infraestructuras/estacion-bicicleta.json?srsname=wgs84&rows=500";
let cache = { at: 0, v: null }, inflight = null;

// Lista de estaciones (nº, nombre, posición) guardada en disco: las páginas SEO de cada estación existen aunque
// la API del Ayuntamiento no responda al arrancar.
const LIST_FILE = path.join(process.cwd(), "data", "bizi-stations.json");
let list = (() => { try { return JSON.parse(fs.readFileSync(LIST_FILE, "utf8")); } catch { return []; } })();
export const biziStations = () => (cache.v?.stations?.length ? cache.v.stations : list);
function saveList(stations) {
  const next = stations.filter((s) => s.num).map(({ id, num, name, p }) => ({ id, num, name, p }));
  if (JSON.stringify(next) === JSON.stringify(list)) return;
  list = next;
  try { fs.mkdirSync(path.dirname(LIST_FILE), { recursive: true }); fs.writeFileSync(LIST_FILE, JSON.stringify(list)); } catch {}
}

export async function bizi() {
  if (cache.v && Date.now() - cache.at < 60000) return cache.v;
  const job = (inflight ||= load().finally(() => (inflight = null)));
  if (cache.v) return { ...cache.v, stale: Date.now() - cache.at > 5 * 60000 }; // lo último conocido mientras se actualiza
  return job;
}

// Fuente 1: el feed oficial del operador en el estándar GBFS (tiempo real). Fuente 2: la API del Ayuntamiento.
// Si una falla (el Ayuntamiento a veces responde vacío durante horas), se usa la otra.
const GBFS = "https://zaragoza.publicbikesystem.net/customer/gbfs/v2/es";
const madrid = (ms) => new Date(ms).toLocaleString("sv-SE", { timeZone: "Europe/Madrid" }).replace(" ", "T");
const r6 = (x) => Math.round(x * 1e6) / 1e6;
const splitName = (t) => { const m = String(t || "").match(/^\s*(\d+)\s*-\s*(.*)$/); return m ? { num: +m[1], name: m[2].trim() } : { num: null, name: String(t || "").trim() }; };
const getJson = async (url) => {
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "ZGZ-Desplazate/1.0" }, signal: AbortSignal.timeout(9000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (!text.trim()) throw new Error("respuesta vacía");
  return JSON.parse(text);
};
async function fromGbfs() {
  const [info, status] = await Promise.all([getJson(`${GBFS}/station_information`), getJson(`${GBFS}/station_status`)]);
  const st = new Map((status.data?.stations || []).map((x) => [String(x.station_id), x]));
  return (info.data?.stations || []).filter((x) => Number.isFinite(x.lat) && Number.isFinite(x.lon)).map((x) => {
    const y = st.get(String(x.station_id)) || {}, n = splitName(x.name);
    return { id: String(x.station_id), ...n, p: [r6(x.lon), r6(x.lat)], bikes: y.num_bikes_available ?? null, docks: y.num_docks_available ?? null,
      on: y.status ? y.status === "IN_SERVICE" && y.is_renting !== false : !!y.is_installed, updated: y.last_reported ? madrid(y.last_reported * 1000) : null };
  });
}
async function fromCity() {
  const data = await getJson(URL_BIZI);
  return (data.result || []).filter((x) => x.geometry?.coordinates?.length === 2).map((x) => ({
    id: x.id, ...splitName(x.title), p: x.geometry.coordinates.map(r6),
    bikes: x.bicisDisponibles ?? null, docks: x.anclajesDisponibles ?? null, on: x.estado === "IN_SERVICE", updated: x.lastUpdated || null,
  }));
}

async function load() {
  let err;
  for (let i = 0; i < 2; i++) {
    for (const [name, get] of [["GBFS", fromGbfs], ["Ayuntamiento", fromCity]]) {
      try {
        const stations = await get();
        if (!stations.length) throw new Error("sin estaciones");
        cache = { at: Date.now(), v: { ok: true, at: Date.now(), source: name, stations } };
        saveList(stations);
        return cache.v;
      } catch (e) { err = `${name}: ${e.message || e}`; }
    }
  }
  if (cache.v) return { ...cache.v, stale: true, error: err };
  return { ok: false, error: err, stations: [] };
}
