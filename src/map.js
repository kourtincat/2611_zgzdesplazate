// Mapa MapLibre: base vectorial oscura (OpenFreeMap) con edificios 3D, limitada al área de la red.
// Capas propias: red tenue, línea seleccionada (uno o ambos sentidos, en paralelo como en el metro),
// flechas de sentido animadas, paradas con SUBES/BAJAS, buses (bolas amarillas), postes buscados y trayectos planificados.
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

const STYLE = "https://tiles.openfreemap.org/styles/dark";
const EMPTY = { type: "FeatureCollection", features: [] };
export const TRIP_RED = "#ff2a2a";
const BUS_YELLOW = "#ffd400";
export const BIZI_BLUE = "#54a097";

async function darkStyle() {
  const style = await (await fetch(STYLE)).json();
  for (const l of style.layers) {
    if (l.id === "background") l.paint = { "background-color": "#050506" };
    else if (l.id === "water") l.paint = { "fill-color": "#0a1018" };
    else if (l.id === "building") l.layout = { visibility: "none" };
    else if (/^(landuse|landcover|park)/.test(l.id)) l.paint = { ...l.paint, "fill-opacity": 0.25 };
    else if (/^highway|^road|^railway/.test(l.id) && l.type === "line") l.paint = { ...l.paint, "line-color": "#1b1d22" };
    else if (l.type === "symbol" && !/^place_|water_name|highway_name/.test(l.id)) l.layout = { ...l.layout, visibility: "none" };
    // Nombres de calles y barrios legibles sobre fondo negro (el estilo original los deja casi invisibles).
    else if (/^highway_name/.test(l.id)) l.paint = { ...l.paint, "text-color": "#b9bdc5", "text-halo-color": "#000", "text-halo-width": 1.6, "text-halo-blur": 0 };
    else if (/^place_/.test(l.id)) l.paint = { ...l.paint, "text-color": "#c9ccd2", "text-halo-color": "#000", "text-halo-width": 1.6 };
  }
  return style;
}

export const fc = (features) => ({ type: "FeatureCollection", features });
export const line = (coords, props = {}) => ({ type: "Feature", properties: props, geometry: { type: "LineString", coordinates: coords } });
export const point = (p, props = {}) => ({ type: "Feature", properties: props, geometry: { type: "Point", coordinates: p } });

export async function createMap(container, bounds) {
  const map = new maplibregl.Map({
    container, style: await darkStyle(), center: [-0.889, 41.6488], zoom: 13, pitch: 55, bearing: -18, maxPitch: 75,
    maxBounds: bounds, minZoom: 9.5, attributionControl: { compact: true },
  });
  await new Promise((ok) => map.on("load", ok));

  // Chevron de sentido (SDF para poder colorearlo), apuntando al este.
  const c = document.createElement("canvas"); c.width = c.height = 32;
  const g = c.getContext("2d");
  g.strokeStyle = "#fff"; g.lineWidth = 5; g.lineCap = g.lineJoin = "round";
  g.beginPath(); g.moveTo(11, 7); g.lineTo(21, 16); g.lineTo(11, 25); g.stroke();
  map.addImage("chev", { width: 32, height: 32, data: g.getImageData(0, 0, 32, 32).data }, { sdf: true });

  // Edificios por encima de calles y por debajo de los rótulos (barrios, nombres de calle): primer rótulo visible
  // tras la última capa de líneas del estilo base.
  const base = map.getStyle().layers, lastLine = base.findLastIndex((l) => l.type === "line");
  const labelsFrom = base.find((l, i) => i > lastLine && l.type === "symbol" && l.layout?.visibility !== "none")?.id;
  map.addLayer({
    id: "buildings-3d", type: "fill-extrusion", source: "openmaptiles", "source-layer": "building", minzoom: 13,
    paint: {
      "fill-extrusion-color": ["interpolate", ["linear"], ["coalesce", ["get", "render_height"], 8], 0, "#0b0c0f", 60, "#15161b"],
      "fill-extrusion-height": ["coalesce", ["get", "render_height"], 8],
      "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
      "fill-extrusion-opacity": 1,
    },
  }, labelsFrom);
  for (const id of ["net", "sel", "alt", "trip", "plan", "arrows", "stops", "postes", "buses", "bizi", "places"]) map.addSource(id, { type: "geojson", data: EMPTY });
  const round = { "line-cap": "round", "line-join": "round" };
  map.addLayer({ id: "net", type: "line", source: "net", layout: round, paint: { "line-color": ["get", "color"], "line-width": 2.5, "line-opacity": ["get", "op"] } });
  // Calle por la que pasa la línea elegida, en gris claro, para leer el recorrido sobre el plano oscuro.
  map.addLayer({ id: "sel-street", type: "line", source: "sel", layout: round, filter: ["get", "active"],
    paint: { "line-color": "#3d4049", "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 12, 6, 15, 18, 18, 60], "line-opacity": 0.95 } });
  map.addLayer({ id: "plan-street", type: "line", source: "plan", layout: round, filter: ["==", ["get", "kind"], "ride"],
    paint: { "line-color": "#3d4049", "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 12, 6, 15, 18, 18, 60], "line-opacity": 0.95 } });
  map.addLayer({ id: "sel-glow", type: "line", source: "sel", layout: round, filter: ["get", "active"],
    paint: { "line-color": ["get", "color"], "line-width": 22, "line-blur": 14, "line-opacity": 0.4, "line-offset": ["get", "off"] } });
  map.addLayer({ id: "sel-casing", type: "line", source: "sel", layout: round,
    paint: { "line-color": "#000", "line-width": ["case", ["get", "active"], 12, 8], "line-offset": ["get", "off"] } });
  map.addLayer({ id: "sel-line", type: "line", source: "sel", layout: round,
    paint: { "line-color": ["get", "color"], "line-width": ["case", ["get", "active"], 8, 4], "line-opacity": ["case", ["get", "active"], 1, 0.35], "line-offset": ["get", "off"] } });
  // Alteraciones: el tramo que ya no hace la línea, apagado en gris (encima de su color), y el desvío en un tono
  // hermano del color de la línea (mismo matiz, más claro y algo menos saturado), con un trazo blanco discontinuo.
  map.addLayer({ id: "alt-gone", type: "line", source: "alt", layout: round, filter: ["==", ["get", "kind"], "gone"],
    paint: { "line-color": ["get", "color"], "line-width": 8, "line-opacity": 0.95 } });
  map.addLayer({ id: "alt-gone-dash", type: "line", source: "alt", layout: { "line-cap": "butt", "line-join": "round" }, filter: ["==", ["get", "kind"], "gone"],
    paint: { "line-color": "#000", "line-width": 2, "line-opacity": 0.55, "line-dasharray": [1.5, 2] } });
  map.addLayer({ id: "alt-casing", type: "line", source: "alt", layout: round, filter: ["==", ["get", "kind"], "detour"], paint: { "line-color": "#000", "line-width": 12 } });
  map.addLayer({ id: "alt-line", type: "line", source: "alt", layout: round, filter: ["==", ["get", "kind"], "detour"], paint: { "line-color": ["get", "color"], "line-width": 8 } });
  map.addLayer({ id: "alt-dash", type: "line", source: "alt", layout: { "line-cap": "butt", "line-join": "round" }, filter: ["==", ["get", "kind"], "detour"],
    paint: { "line-color": "#fff", "line-width": 1.5, "line-opacity": 0.8, "line-dasharray": [2, 3] } });
  // Paradas provisionales del desvío: amarillo «obra temporal», para distinguirlas de las paradas de siempre (blancas).
  map.addLayer({ id: "alt-prov", type: "circle", source: "alt", filter: ["==", ["get", "kind"], "prov"],
    paint: { "circle-radius": 6, "circle-color": BUS_YELLOW, "circle-stroke-color": "#000", "circle-stroke-width": 2.5, "circle-pitch-alignment": "map" } });
  map.addLayer({ id: "alt-prov-label", type: "symbol", source: "alt", minzoom: 13.5, filter: ["all", ["==", ["get", "kind"], "prov"], ["has", "name"]],
    layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-offset": [0, 1.3], "text-anchor": "top", "text-max-width": 9 },
    paint: { "text-color": BUS_YELLOW, "text-halo-color": "#000", "text-halo-width": 1.5 } });
  map.addLayer({ id: "plan-walk", type: "line", source: "plan", filter: ["==", ["get", "kind"], "walk"], layout: round,
    paint: { "line-color": "#fff", "line-width": 3, "line-dasharray": [0.5, 2] } });
  map.addLayer({ id: "plan-casing", type: "line", source: "plan", filter: ["==", ["get", "kind"], "ride"], layout: round, paint: { "line-color": "#000", "line-width": 12 } });
  map.addLayer({ id: "plan-ride", type: "line", source: "plan", filter: ["==", ["get", "kind"], "ride"], layout: round, paint: { "line-color": ["get", "color"], "line-width": 8 } });
  map.addLayer({ id: "trip-line", type: "line", source: "trip", layout: round, paint: { "line-color": TRIP_RED, "line-width": 5 } });
  map.addLayer({ id: "arrows", type: "symbol", source: "arrows",
    layout: { "icon-image": "chev", "icon-size": 0.42, "icon-allow-overlap": true, "icon-ignore-placement": true, "icon-rotation-alignment": "map", "icon-pitch-alignment": "map", "icon-rotate": ["get", "r"] },
    paint: { "icon-color": ["get", "text"] } });
  const key = ["any", ["get", "board"], ["get", "dest"]];
  map.addLayer({ id: "stops", type: "circle", source: "stops",
    paint: {
      "circle-radius": ["case", key, 10, ["get", "xfer"], 7, 5],
      "circle-color": ["case", ["get", "off"], "#3a3c42", "#fff"],
      "circle-stroke-color": ["case", key, TRIP_RED, "#000"],
      "circle-stroke-width": ["case", key, 5, ["get", "xfer"], 3.5, 2.5],
      "circle-pitch-alignment": "map",
    } });
  map.addLayer({ id: "stop-labels", type: "symbol", source: "stops", minzoom: 14.5, filter: ["!", key],
    layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-offset": [0, 1.3], "text-anchor": "top", "text-max-width": 9 },
    paint: { "text-color": "#e8e8e8", "text-halo-color": "#000", "text-halo-width": 1.5 } });
  // SUBES / BAJAS, igual que en el recorrido vertical.
  map.addLayer({ id: "stop-marks", type: "symbol", source: "stops", filter: key,
    layout: { "text-field": ["case", ["get", "board"], "SUBES", "BAJAS"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-offset": [0, -1.8], "text-allow-overlap": true, "text-letter-spacing": 0.08 },
    paint: { "text-color": "#fff", "text-halo-color": TRIP_RED, "text-halo-width": 4 } });
  map.addLayer({ id: "postes-glow", type: "circle", source: "postes", filter: ["get", "sel"],
    paint: { "circle-radius": 26, "circle-color": BUS_YELLOW, "circle-blur": 0.9, "circle-opacity": 0.55, "circle-pitch-alignment": "map" } });
  map.addLayer({ id: "postes", type: "circle", source: "postes",
    paint: { "circle-radius": ["case", ["get", "sel"], 12, 7], "circle-color": ["case", ["get", "sel"], BUS_YELLOW, "#fff"], "circle-stroke-color": "#000", "circle-stroke-width": 3, "circle-pitch-alignment": "map" } });
  map.addLayer({ id: "poste-labels", type: "symbol", source: "postes",
    layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-offset": [0, 1.4], "text-anchor": "top", "text-max-width": 10 },
    paint: { "text-color": "#fff", "text-halo-color": "#000", "text-halo-width": 2 } });
  // Capa «Bizi»: aro azul corporativo; el relleno indica disponibilidad (lleno ≥ 5 bicis · claro 1-4 · vacío 0;
  // gris = fuera de servicio). Dentro, el nº de bicis libres.
  map.addLayer({ id: "bizi", type: "circle", source: "bizi", layout: { visibility: "none" },
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 12, 5, 16, 12],
      "circle-color": ["case", ["!", ["get", "on"]], "#2a2c31", [">=", ["get", "bikes"], 5], BIZI_BLUE, [">", ["get", "bikes"], 0], "rgba(84,160,151,0.38)", "#0b0b0d"],
      "circle-stroke-color": ["case", ["!", ["get", "on"]], "#666", BIZI_BLUE],
      "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 12, 2, 16, 3], "circle-pitch-alignment": "map",
    } });
  map.addLayer({ id: "bizi-labels", type: "symbol", source: "bizi", minzoom: 14, layout: { visibility: "none", "text-field": ["to-string", ["get", "bikes"]], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-allow-overlap": true },
    paint: { "text-color": ["case", ["==", ["get", "bikes"], 0], "#9fd6ce", "#fff"] } });
  // Destinos populares («Cómo llegar»): se tocan en el mapa para elegirlos.
  map.addLayer({ id: "places", type: "circle", source: "places", layout: { visibility: "none" },
    paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 11, 4, 16, 8], "circle-color": "#fff", "circle-stroke-color": TRIP_RED, "circle-stroke-width": 2.5, "circle-pitch-alignment": "map" } });
  map.addLayer({ id: "place-labels", type: "symbol", source: "places", minzoom: 12, layout: { visibility: "none", "text-field": ["get", "name"], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-offset": [0, 1.2], "text-anchor": "top", "text-max-width": 9 },
    paint: { "text-color": "#fff", "text-halo-color": TRIP_RED, "text-halo-width": 2 } });
  map.addLayer({ id: "bus-pulse", type: "circle", source: "buses", filter: ["get", "next"],
    paint: { "circle-radius": 10, "circle-color": "rgba(255,212,0,0.25)", "circle-stroke-color": BUS_YELLOW, "circle-stroke-width": 3,
      "circle-opacity": 0, "circle-stroke-opacity": 0, "circle-pitch-alignment": "map" } });
  busPulse.map = map; requestAnimationFrame(pulseLoop);
  map.addLayer({ id: "buses-glow", type: "circle", source: "buses", filter: ["!=", ["get", "kind"], "schedule"],
    paint: { "circle-radius": 18, "circle-color": BUS_YELLOW, "circle-blur": 1, "circle-opacity": 0.6, "circle-pitch-alignment": "map" } });
  map.addLayer({ id: "buses", type: "circle", source: "buses",
    paint: {
      "circle-radius": 8,
      "circle-color": ["match", ["get", "kind"], "schedule", "rgba(0,0,0,0)", BUS_YELLOW],
      "circle-stroke-color": ["match", ["get", "kind"], "schedule", BUS_YELLOW, ["user", "me"], "#fff", "#000"],
      "circle-stroke-width": ["match", ["get", "kind"], "schedule", 2.5, 3],
      "circle-pitch-alignment": "map",
    } });
  map.addLayer({ id: "bus-labels", type: "symbol", source: "buses", filter: ["!=", ["get", "label"], ""],
    layout: { "text-field": ["get", "label"], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-offset": [0, -1.6], "text-allow-overlap": true },
    paint: { "text-color": BUS_YELLOW, "text-halo-color": "#000", "text-halo-width": 2 } });
  return map;
}

// Tema claro: se cambian en caliente los colores del mapa base (y de lo propio que dependa del fondo);
// el oscuro restaura los valores originales, guardados la primera vez.
const OWN = new Set(["buildings-3d", "net", "sel-street", "plan-street", "bizi", "bizi-labels", "places", "place-labels", "sel-glow", "sel-casing", "sel-line", "alt-gone", "alt-gone-dash", "alt-casing", "alt-line", "alt-dash", "alt-prov", "alt-prov-label","plan-walk", "plan-casing", "plan-ride", "trip-line", "arrows",
  "stops", "stop-labels", "stop-marks", "postes-glow", "postes", "poste-labels", "bus-pulse", "buses-glow", "buses", "bus-labels"]);
let darkPaint = null;
function lightPaint(l) {
  const id = l.id;
  if (l.type === "background") return { "background-color": "#e2e1d9" }; // más oscuro que el panel blanco: se distingue mapa de menú
  if (/water/.test(id) && l.type === "fill") return { "fill-color": "#b7d2e8" };
  if (/park|landcover_wood|landcover_grass/.test(id) && l.type === "fill") return { "fill-color": "#d5e8c8", "fill-opacity": 0.7 };
  if (l.type === "fill") return { "fill-opacity": 0 };
  if (/^highway|^road|^railway|^bridge|^tunnel/.test(id) && l.type === "line") return { "line-color": /railway/.test(id) ? "#c9c9c4" : "#ffffff" };
  if (/boundary/.test(id) && l.type === "line") return { "line-color": "#b8b8b2" };
  if (l.type === "symbol") return { "text-color": "#3c3f45", "text-halo-color": "#ffffff" };
  return {};
}
export function setMapTheme(map, theme) {
  const base = map.getStyle().layers.filter((l) => !OWN.has(l.id));
  if (!darkPaint) darkPaint = Object.fromEntries(base.map((l) => [l.id, Object.fromEntries(Object.keys(lightPaint(l)).map((k) => [k, map.getPaintProperty(l.id, k)]))]));
  for (const l of base) {
    const p = theme === "light" ? lightPaint(l) : darkPaint[l.id];
    for (const [k, v] of Object.entries(p || {})) { try { map.setPaintProperty(l.id, k, v ?? undefined); } catch {} }
  }
  const light = theme === "light";
  map.setPaintProperty("buildings-3d", "fill-extrusion-color", light
    ? ["interpolate", ["linear"], ["coalesce", ["get", "render_height"], 8], 0, "#ebeae6", 60, "#e2e0db"]
    : ["interpolate", ["linear"], ["coalesce", ["get", "render_height"], 8], 0, "#0b0c0f", 60, "#15161b"]);
  // Modo claro: las caras de los edificios con poco contraste entre sí (luz suave, sin degradado vertical y algo
  // transparentes); con el contraste del modo oscuro se veían dientes de sierra en las aristas.
  map.setPaintProperty("buildings-3d", "fill-extrusion-opacity", light ? 0.6 : 1); // opacos en oscuro: translúcidos se veían unos a través de otros
  map.setPaintProperty("buildings-3d", "fill-extrusion-vertical-gradient", !light);
  map.setLight(light ? { anchor: "viewport", intensity: 0.15, color: "#ffffff" } : { anchor: "viewport", intensity: 0.5, color: "#ffffff" });
  map.setPaintProperty("plan-walk", "line-color", light ? "#222" : "#fff");
  for (const id of ["sel-street", "plan-street"]) map.setPaintProperty(id, "line-color", light ? "#d3d5da" : "#3d4049");
  map.setPaintProperty("net", "line-opacity", light ? ["min", 1, ["*", 1.6, ["get", "op"]]] : ["get", "op"]);
}

export const setData = (map, source, data) => map.getSource(source).setData(data || EMPTY);
export const setBizi = (map, stations) => setData(map, "bizi", fc(stations.map((s) => point(s.p, { id: s.id, bikes: s.bikes ?? 0, docks: s.docks ?? 0, on: s.on }))));
export const setPlaces = (map, list) => setData(map, "places", fc(list.map((x) => point(x.p, { id: x.id, name: x.name }))));
export function showLayers(map, ids, on) { for (const id of ids) map.setLayoutProperty(id, "visibility", on ? "visible" : "none"); }
export function clearLayers(map) { for (const s of ["sel", "alt", "trip", "plan", "stops", "postes", "buses"]) setData(map, s); animateArrows(map, null); }

// Red completa. `near` = ids de líneas a resaltar (null = todas por igual).
export function setNetwork(map, net, near = null, visible = true, dim = 0.08) {
  map.setLayoutProperty("net", "visibility", visible ? "visible" : "none");
  setData(map, "net", fc(net.routes.flatMap((r) => r.dirs.slice(0, 1).map((d) =>
    line(d.shape, { id: r.id, color: r.color, op: !near ? 0.35 : near.has(r.id) ? 0.9 : dim })))));
}

// Línea: todos los sentidos a la vez y el activo resaltado. El activo va centrado en la calle, donde están sus paradas y
// sus buses (si se desplazara, quedarían en el borde); el otro sentido se aparta a un lado para no pisarlo.
export function setLine(map, route, geoms, activeIdx, { onlyActive = false } = {}) {
  setData(map, "sel", fc(geoms.map((g, i) => (onlyActive && i !== activeIdx ? null : line(g.coords, {
    color: route.color, text: route.text, active: i === activeIdx, off: geoms.length > 1 && !onlyActive && i !== activeIdx ? 10 : 0,
  }))).filter(Boolean)));
}

// Colores de una alteración a partir del de la línea: gris con un rastro de su color (tramo suprimido) y
// el mismo matiz algo más claro y menos saturado (desvío).
function hsl(hex) {
  const n = parseInt(hex.replace("#", ""), 16), r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  const h = !d ? 0 : mx === r ? 60 * (((g - b) / d) % 6) : mx === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
  return [(h + 360) % 360, s, l];
}
const css = ([h, s, l]) => `hsl(${Math.round(h)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`;
export function altColors(color, light = false) {
  const [h, s, l] = hsl(color || "#888888");
  return {
    gone: css([h, Math.min(s, 0.12), light ? 0.72 : 0.36]),
    // Colores apagados (poca saturación) necesitan más salto de luz para distinguirse del original.
    detour: css([h, Math.min(1, s * 0.85), l < 0.62 ? Math.min(0.8, l + (s < 0.3 ? 0.26 : 0.16)) : Math.max(0.26, l - (s < 0.3 ? 0.24 : 0.14))]),
  };
}
// alts: [{ along0, along1 (tramo suprimido del sentido activo), path?: [[lon, lat]] (desvío, sólo en el mapa real) }]
// alts: [{ along0, along1, path }]; provs: [{ p: [lon, lat], name? }] (paradas provisionales, sólo en el mapa real).
export function setAlt(map, route, geom, alts = [], { light = false, real = true, provs = [] } = {}) {
  const c = altColors(route?.color, light), feats = [];
  for (const a of alts) {
    if (a.along1 > a.along0) {
      const pts = [];
      for (let x = a.along0; x < a.along1; x += 15) pts.push(geom.at(x));
      pts.push(geom.at(a.along1));
      feats.push(line(pts, { kind: "gone", color: c.gone }));
    }
    if (real && a.path?.length > 1) feats.push(line(a.path, { kind: "detour", color: c.detour }));
  }
  if (real) for (const s of provs) feats.push(point(s.p, s.name ? { kind: "prov", name: s.name } : { kind: "prov" }));
  setData(map, "alt", fc(feats));
}

export function setStops(map, net, dir, geom, { board = null, dest = null, xfer = () => false, off = () => false } = {}) {
  setData(map, "stops", fc(dir.stops.map((id, i) => point(geom.at(dir.along[i]), {
    i, id, name: net.stops[id].name, board: i === board, dest: i === dest, xfer: xfer(id), off: off(i),
  }))));
}

export function setTrip(map, dir, geom, board, dest) {
  if (dest == null || dest <= board) return setData(map, "trip");
  const a0 = dir.along[board], a1 = dir.along[dest], pts = [];
  for (let a = a0; a < a1; a += 20) pts.push(geom.at(a));
  pts.push(geom.at(a1));
  setData(map, "trip", line(pts));
}

export function setBuses(map, geom, buses) {
  busPulse.on = buses.some((b) => b.next);
  setData(map, "buses", fc(buses.map((b) => point(geom.at(b.along), { kind: b.kind, label: b.label || "", next: !!b.next }))));
}
// Pulso del siguiente bus: una onda amarilla que sale del bus y se desvanece (1,6 s), sólo si hay «siguiente».
const busPulse = { on: false, map: null };
function pulseLoop(t) {
  requestAnimationFrame(pulseLoop);
  const m = busPulse.map;
  if (!m || !busPulse.on || document.hidden || t - (busPulse.last || 0) < 33) return; // ~30 fps
  busPulse.last = t;
  const k = (t % 1600) / 1600;
  m.setPaintProperty("bus-pulse", "circle-radius", 10 + k * 34);
  m.setPaintProperty("bus-pulse", "circle-opacity", 0.75 * (1 - k) ** 1.5);
  m.setPaintProperty("bus-pulse", "circle-stroke-opacity", 0.9 * (1 - k));
}
export const setPostes = (map, list) => setData(map, "postes", fc(list.map((x) => point(x.p, { id: x.id, label: x.label || "", sel: !!x.sel }))));

// Flechas que avanzan en el sentido de la ruta.
let anim = null;
export function animateArrows(map, route, dir, geom) {
  cancelAnimationFrame(anim?.raf);
  if (!route) { setData(map, "arrows"); return; }
  const SPACING = 160, SPEED = 40; // m entre flechas, m/s de desplazamiento visual
  const bearing = (a, b) => (Math.atan2((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]) * 180) / Math.PI;
  let lastDraw = 0;
  const step = (t) => {
    anim.raf = requestAnimationFrame(step);
    if (t - lastDraw < 50) return; // ~20 fps
    lastDraw = t;
    const phase = ((t / 1000) * SPEED) % SPACING, feats = [];
    for (let a = phase; a < dir.length; a += SPACING) {
      const p = geom.at(a), q = geom.at(a + 6);
      feats.push(point(p, { r: bearing(p, q) - 90, text: route.text }));
    }
    setData(map, "arrows", fc(feats));
  };
  anim = { raf: requestAnimationFrame(step) };
}

// Marcadores DOM: tu ubicación, punto elegido y origen/destino del trayecto.
const markers = {};
export function setMarker(map, name, p, { className, text, onClick } = {}) {
  if (!markers[name]) {
    const el = document.createElement("div");
    el.className = className || name;
    if (text) el.textContent = text;
    if (onClick) el.addEventListener("click", (e) => { e.stopPropagation(); onClick(); });
    markers[name] = new maplibregl.Marker({ element: el, anchor: name === "me" ? "center" : "bottom" });
  }
  if (p) markers[name].setLngLat(p).addTo(map); else markers[name].remove();
}

let popup = null;
export function showPopup(map, p, html, onClick) {
  popup?.remove();
  popup = new maplibregl.Popup({ closeButton: false, offset: 14, className: "stop-pop" }).setLngLat(p).setHTML(html).addTo(map);
  popup.getElement().addEventListener("click", (e) => { const b = e.target.closest("[data-pop]"); if (b) { onClick(b.dataset.pop); popup.remove(); } });
}
export const closePopup = () => popup?.remove();
