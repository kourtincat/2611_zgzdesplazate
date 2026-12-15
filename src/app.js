// Contexto compartido por las vistas: red, mapa, navegación, Localizador (panel deslizable) y utilidades.
import { trip, startGps } from "./trip.js";
import { setMarker, clearLayers, setNetwork, closePopup } from "./map.js";
import { fmtClock } from "./prediction.js";
import { serviceInfo, dayType, secOfDay } from "./network.js";
import { addRecent } from "./saved.js";
import { ic } from "./icons.js";
import { PLACES, DISTRICTS } from "./places.js";

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export const pref = {
  get: (k, d = null) => { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
};

export const app = {
  net: null, map: null, views: {},
  view: null, params: null, stack: [],
  flat: false,
  social: pref.get("pw-social", "1") === "1",
  pick: null, // punto elegido en el mapa (o tu ubicación) para "Empezar aquí"
  cool: {},
};

// ---------- Navegación ----------
// Cada vista tiene su URL (/poste/262, /linea/35?sentido=1&sube=236…) y entra en el historial del navegador:
// el botón atrás del móvil funciona, y si el sistema cierra la pestaña al saltar a otra app, al volver se recupera
// la misma pantalla. history.state guarda los parámetros completos; la URL basta para reconstruir lo esencial.
export function go(name, params = {}, { replace = false } = {}) {
  enter(name, params, replace ? "replace" : "push");
}
export function back() {
  if ((history.state?.n || 0) > 0) history.back();
  else enter("menu", {}, "replace"); // entrada directa por enlace: no hay a dónde volver dentro de la app
}
export function home() { enter("menu", {}, "push"); }

function enter(name, params, mode = "push") {
  app.view?.leave?.();
  closePopup();
  clearLayers(app.map);
  setNetwork(app.map, app.net, null, true);
  setPick(null);
  app.view = app.views[name];
  app.params = params;
  document.body.dataset.view = name;
  $("sheet-body").scrollTop = 0;
  if (mode !== "none") {
    const n = (history.state?.n || 0) + (mode === "push" && history.state ? 1 : 0);
    history[mode === "push" && history.state ? "pushState" : "replaceState"]({ view: name, params: plain(params), n }, "", toUrl(name, params));
  }
  // Primero el Localizador a su altura: la cámara de la vista (fly/fitTo) se calcula con la zona de mapa visible.
  if (app.view.snap) snap(app.view.snap);
  app.view.enter(params);
  document.title = pageTitle(name, app.params);
  if (app.view.snap && app.view.snap !== current) snap(app.view.snap);
  record(name, app.params);
  // Analítica pública y anónima: qué postes y líneas se consultan (sólo totales por día en el servidor).
  if (name === "poste" && app.net.stops[params.id]?.code) hit("poste", app.net.stops[params.id].code);
  if (name === "route" && app.net.byId[params.routeId]) hit("linea", app.net.byId[params.routeId].short);
}

// Título de la pestaña (y del historial y al compartir): el estado de la pantalla + la marca.
//   «Línea 35 → Parque Goya · Desplázate Zaragoza | by kourtin». Igual en el servidor (server/seo.mjs).
export const TITLE_SUFFIX = "Desplázate Zaragoza | by kourtin";
export const withSuffix = (state) => (state ? `${state} · ${TITLE_SUFFIX}` : TITLE_SUFFIX);
const HOME_STATE = "Buses en tiempo real, tranvía y Bizi"; // portada: lo que la gente busca, delante de la marca
const INFO_SECTIONS = { "para-que": "Para qué sirve", privacidad: "Privacidad", sugerencias: "Buzón de sugerencias", "codigo-abierto": "Código abierto", "como-funciona": "Cómo calcula los tiempos", instalar: "Instalar en el móvil", datos: "Datos y créditos" };
function pageState(name, p) {
  const net = app.net, code = (id) => net.stops[id]?.code;
  if (name === "menu") return HOME_STATE;
  if (name === "poste" && net.stops[p.id]) { const s = net.stops[p.id]; if (s.tram) { const x = net.byStop[p.id][0]; return `Tranvía ${s.name} → ${x.route.dirs[x.dirIdx].headsign}`; } return `${s.code ? `Poste ${s.code} · ` : ""}${s.name}`; }
  if (name === "route" && net.byId[p.routeId]) {
    const r = net.byId[p.routeId], d = r.dirs[p.dirIdx || 0], line = `${r.tram ? "Tranvía" : `Línea ${r.short}`} → ${d.headsign}`;
    if (p.board == null) return line;
    const a = d.stops[p.board], b = p.dest != null ? d.stops[p.dest] : null, lab = (id) => (code(id) ? `poste ${code(id)}` : net.stops[id].name);
    return `${line} · ${p.to?.label ? `a ${p.to.label}` : b ? `de ${lab(a)} a ${lab(b)}` : `desde ${lab(a)}`}`;
  }
  if (name === "plan") {
    if (!p.dest) return p.origin ? `Cómo llegar desde ${p.origin.label}` : "Cómo llegar";
    const how = p.sel === "bizi" ? " en Bizi" : p.via ? ` en ${p.via.split("-").map((x) => (net.byId?.[findRoute(net, x)?.id]?.tram ? "tranvía" : `línea ${x.toUpperCase()}`)).join(" + ")}` : "";
    return `Cómo llegar a ${p.dest.label}${how}`;
  }
  if (name === "place" && p.kind === "place") return `Cómo llegar a ${PLACES.find((x) => x.id === p.id)?.name || "destino"} en bus`;
  if (name === "place" && p.kind === "barrio") return `Bus en ${DISTRICTS.find((x) => slug(x.name) === p.id)?.name || "barrio"}`;
  if (name === "place") return "Destinos y barrios";
  if (name === "bizi") return p.station ? `Bizi ${p.station}` : p.point ? "Bizi cerca" : "Bizi en tiempo real";
  if (name === "find") return p.line ? `Línea ${p.line} cerca de ti` : "Paradas cerca de ti";
  if (name === "explore") return "Líneas de bus y tranvía";
  if (name === "info") return p.section && INFO_SECTIONS[p.section] ? `${INFO_SECTIONS[p.section]} · Información` : "Información";
  return "";
}
const pageTitle = (name, p) => withSuffix(pageState(name, p));

// Las vistas cambian app.params sobre la marcha (sentido, parada elegida…): esto actualiza la URL sin apilar.
export function syncUrl() {
  if (!app.view) return;
  history.replaceState({ ...(history.state || { n: 0 }), view: app.view.name, params: plain(app.params) }, "", toUrl(app.view.name, app.params));
  document.title = pageTitle(app.view.name, app.params); // el título sigue al estado (parada elegida, destino…)
  record(app.view.name, app.params);
}
const plain = (p) => { try { return structuredClone(p); } catch { return {}; } };

function record(name, p) {
  if (name === "poste") addRecent({ t: "poste", id: p.id });
  if (name === "route") addRecent({ t: "linea", routeId: p.routeId, dirIdx: p.dirIdx || 0, board: p.board ?? null });
}

// Parada dentro de un sentido -> texto de URL (número de poste si lo tiene; si no, id GTFS) y vuelta.
const stopRef = (net, id) => (net.stops[id].code ? String(net.stops[id].code) : `s${id}`);
function stopIdx(net, dir, ref) {
  if (ref == null || ref === "") return null;
  const i = dir.stops.findIndex((id) => (ref.startsWith("s") ? id === ref.slice(1) : String(net.stops[id].code) === ref));
  return i >= 0 ? i : null;
}

// URLs: slugs para las páginas que se indexan (poste, línea y sentido, Bizi, info) y ?parámetros para lo que
// elige cada usuario (trayecto, opción, dónde sube y baja, punto del mapa). Las de parámetros llevan canonical a
// la página base y no se indexan: así Google no ve combinaciones infinitas.
//   /poste/236/plaza-aragon-capitania          /parada/<id>/<nombre>   (tranvía, sin número de poste)
//   /linea/35/hacia-parque-goya?sube=236&baja=707&to=41.65623,-0.87730
//   /cerca?linea=35&en=41.64880,-0.88910       /bizi?en=41.64880,-0.88910     /lineas   /info/privacidad
//   /ir?from=41.64880,-0.88910&to=41.65600,-0.87900&modo=bus&linea=35,23&sube=1010&baja=101
//   /ir?from=…&to=…&modo=bizi&sube=178&baja=38  (nº de estación Bizi)
// Los puntos van como «lat,lon» con 5 decimales (≈ 1 m). Se siguen entendiendo las URLs antiguas
// (/sube-236/baja-707/destino-<geohash>, /ir/desde-…/hasta-…/opcion-N, /en-bus-35, /en-bizi/estaciones-…).
export const slug = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/n\.?\s*º/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "x";
const GH = "0123456789bcdefghjkmnpqrstuvwxyz";
export function geohash([lon, lat], len = 8) {
  let la = [-90, 90], lo = [-180, 180], h = "", bit = 0, ch = 0, even = true;
  while (h.length < len) {
    const r = even ? lo : la, v = even ? lon : lat, mid = (r[0] + r[1]) / 2;
    if (v >= mid) { ch = (ch << 1) | 1; r[0] = mid; } else { ch <<= 1; r[1] = mid; }
    even = !even;
    if (++bit === 5) { h += GH[ch]; bit = 0; ch = 0; }
  }
  return h;
}
export function ungeohash(h) {
  let la = [-90, 90], lo = [-180, 180], even = true;
  for (const c of String(h)) {
    const v = GH.indexOf(c);
    if (v < 0) return null;
    for (let b = 4; b >= 0; b--) { const r = even ? lo : la, mid = (r[0] + r[1]) / 2; if ((v >> b) & 1) r[0] = mid; else r[1] = mid; even = !even; }
  }
  return [+((lo[0] + lo[1]) / 2).toFixed(6), +((la[0] + la[1]) / 2).toFixed(6)];
}
// Sentido de una línea como texto: «hacia-parque-goya» (si los dos sentidos se llaman igual, «sentido-2»).
const dirSlug = (r, i) => { const s = slug(r.dirs[i].headsign); return r.dirs.some((d, j) => j !== i && slug(d.headsign) === s) ? `sentido-${i + 1}` : `hacia-${s}`; };
const seg = (parts, prefix) => parts.find((x) => x.startsWith(prefix + "-"))?.slice(prefix.length + 1) ?? null;

// Punto como «lat,lon» (5 decimales). Internamente los puntos son [lon, lat].
export const ll = (p) => `${p[1].toFixed(5)},${p[0].toFixed(5)}`;
const qs = (o) => { const u = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v != null && v !== "") u.set(k, v); const s = u.toString().replace(/%2C/g, ","); return s ? `?${s}` : ""; };
// Nombre de un punto: un destino popular o barrio si coincide (≤ 60 m), si no la parada más cercana.
export function labelFor(net, p) {
  for (const x of PLACES) if (Math.hypot((x.p[0] - p[0]) * 74, (x.p[1] - p[1]) * 111) * 1000 < 60) return x.name;
  for (const x of DISTRICTS) if (Math.hypot((x.p[0] - p[0]) * 74, (x.p[1] - p[1]) * 111) * 1000 < 60) return `Barrio ${x.name}`;
  return placeLabel(net, p);
}

export function toUrl(name, p = {}) {
  const net = app.net;
  if (name === "poste") {
    const st = net.stops[p.id];
    // Algunas paradas de tranvía comparten número con un poste de bus: /poste/ es siempre el del bus.
    return st?.code && net.byCode[st.code] === p.id ? `/poste/${st.code}/${slug(st.name)}` : `/parada/${encodeURIComponent(p.id)}/${slug(st?.name || "")}`;
  }
  if (name === "route") {
    const r = net.byId[p.routeId], dirIdx = p.dirIdx || 0, d = r.dirs[dirIdx];
    const has = p.board != null;
    return `/linea/${encodeURIComponent(r.short.toLowerCase())}/${dirSlug(r, dirIdx)}` + qs({
      sube: has ? stopRef(net, d.stops[p.board]) : null,
      baja: has && p.dest != null ? stopRef(net, d.stops[p.dest]) : null,
      to: has && p.to?.p ? ll(p.to.p) : null,
    });
  }
  if (name === "find") return "/cerca" + qs({ linea: p.line ? p.line.toLowerCase() : null, en: p.point ? ll(p.point) : null });
  if (name === "bizi") return p.station ? `/bizi/estacion/${p.station}${p.stationSlug ? `-${p.stationSlug}` : ""}` : "/bizi" + qs({ en: p.point ? ll(p.point) : null });
  if (name === "place") return p.kind === "barrio" ? `/barrio/${p.id}` : p.kind === "place" ? `/como-llegar/${p.id}` : "/como-llegar";
  if (name === "explore") return "/lineas";
  if (name === "plan") {
    const both = !!(p.origin?.p && p.dest?.p);
    const o = { from: p.origin?.p ? ll(p.origin.p) : null, to: p.dest?.p ? ll(p.dest.p) : null };
    // La opción elegida va por lo que es (líneas o estaciones), no por su posición en la lista, que cambia con la hora.
    if (both && p.sel === "bizi") Object.assign(o, { modo: "bizi", sube: p.bz?.[0], baja: p.bz?.[1] });
    else if (both && p.via) Object.assign(o, { modo: "bus", linea: p.via.replace(/-/g, ","), sube: p.sube, baja: p.baja });
    else if (both && p.sel != null) o.opcion = p.sel + 1;
    if (both && p.sel == null && p.ver && p.ver !== "bus") o.ver = p.ver; // pestaña de la lista: más rápida / bizi
    return "/ir" + qs(o);
  }
  if (name === "info") return p.section ? `/info/${p.section}` : "/info";
  return "/";
}

export function fromUrl(loc = location) {
  const net = app.net, parts = loc.pathname.split("/").filter(Boolean).map(decodeURIComponent), q = new URLSearchParams(loc.search);
  const [a, b] = parts, rest = parts.slice(2);
  // Punto: «lat,lon» (nuevo), «lon,lat» (antiguo) o geohash (antiguo). En Zaragoza lat ≈ 41,6 y lon ≈ -0,9.
  const pt = (v) => {
    if (!v) return null;
    if (/^[0-9b-hjkmnp-z]{5,12}$/.test(v)) return ungeohash(v);
    const x = v.split(",").map(Number);
    if (x.length !== 2 || !x.every(Number.isFinite)) return null;
    return Math.abs(x[0]) > Math.abs(x[1]) ? [x[1], x[0]] : x;
  };
  const place = (p) => (p ? { p, label: labelFor(net, p) } : null);
  if (a === "poste" && net.byCode[b]) return { name: "poste", params: { id: net.byCode[b] } };
  if (a === "parada" && net.byStop[b]) return { name: "poste", params: { id: b } };
  if (a === "linea" && b) {
    const r = findRoute(net, b);
    if (!r) return null;
    const ds = rest.find((x) => x.startsWith("hacia-") || x.startsWith("sentido-"));
    let dirIdx = ds ? r.dirs.findIndex((_, i) => dirSlug(r, i) === ds) : -1;
    if (dirIdx < 0) dirIdx = Math.min(+q.get("sentido") || 0, r.dirs.length - 1);
    const d = r.dirs[dirIdx];
    const board = stopIdx(net, d, q.get("sube") ?? seg(rest, "sube")), dest = stopIdx(net, d, q.get("baja") ?? seg(rest, "baja"));
    const to = place(pt(q.get("to") ?? seg(rest, "destino") ?? q.get("hasta")));
    return { name: "route", params: { routeId: r.id, dirIdx, board, dest: board != null && dest > board ? dest : null, to: board != null ? to : null } };
  }
  if (a === "cerca") {
    const all = parts.slice(1), line = q.get("linea") ?? seg(all, "linea");
    return { name: "find", params: { tab: "dist", line: line ? findRoute(net, line)?.short || null : null, point: pt(q.get("en") ?? seg(all, "en")) } };
  }
  if (a === "bizi" && b === "estacion" && parseInt(parts[2], 10) > 0) return { name: "bizi", params: { station: parseInt(parts[2], 10), stationSlug: parts[2].replace(/^[0-9]+-?/, "") || null } };
  if (a === "bizi") return { name: "bizi", params: { point: pt(q.get("en") ?? seg(parts.slice(1), "en")) } };
  if (a === "como-llegar") return { name: "place", params: b ? { kind: "place", id: b } : { kind: "index" } };
  if (a === "barrio" && b) return { name: "place", params: { kind: "barrio", id: b } };
  if (a === "lineas") return { name: "explore", params: {} };
  if (a === "ir") {
    const all = parts.slice(1);
    const o = pt(q.get("from") ?? seg(all, "desde")), d = pt(q.get("to") ?? seg(all, "hasta")), both = !!(o && d);
    // Formato nuevo (?modo=) o antiguo (/en-bus-35, /en-bizi/estaciones-178-38, /opcion-N).
    const oldEn = seg(all, "en"), modo = q.get("modo") ?? (oldEn === "bizi" ? "bizi" : oldEn?.startsWith("bus-") ? "bus" : null);
    const lineas = q.get("linea") ?? (oldEn?.startsWith("bus-") ? oldEn.slice(4) : null);
    const oldBz = (seg(all, "estaciones") || "").split("-").map(Number).filter((x) => x > 0);
    const bz = modo === "bizi" ? (q.get("sube") && q.get("baja") ? [+q.get("sube"), +q.get("baja")] : oldBz.length === 2 ? oldBz : null) : null;
    const n = +(q.get("opcion") ?? seg(all, "opcion"));
    const via = both && modo === "bus" && lineas ? lineas.toLowerCase().replace(/,/g, "-") : null;
    const sel = !both ? null : modo === "bizi" ? "bizi" : via ? 0 : n > 0 ? n - 1 : null;
    return { name: "plan", params: { origin: place(o), dest: place(d), sel, via, bz, sube: via ? q.get("sube") : null, baja: via ? q.get("baja") : null, ver: ["rapida", "bizi"].includes(q.get("ver")) ? q.get("ver") : null } };
  }
  if (a === "info") return { name: "info", params: { section: b || null } };
  return null;
}
export const findRoute = (net, short) => net.routes.find((r) => r.short.toLowerCase() === String(short).toLowerCase());

// Atrás/adelante del navegador (o del móvil).
addEventListener("popstate", (e) => {
  if (!app.net) return;
  const s = e.state, t = s?.view && app.views[s.view] ? { name: s.view, params: s.params || {} } : fromUrl() || { name: "menu", params: {} };
  enter(t.name, t.params, "none");
});

// Arranque: la URL manda (enlace compartido o pestaña recuperada); si no hay, menú.
// Contador anónimo: sin cookies ni identificadores; sólo «se abrió el poste 236» o «se cargó la app».
export function hit(t, k = null) {
  try { navigator.sendBeacon?.("/api/hit", new Blob([JSON.stringify({ t, k })], { type: "application/json" })); } catch {}
}
export function start() {
  hit("visita");
  const t = (history.state?.view && app.views[history.state.view] && { name: history.state.view, params: history.state.params || {} }) || fromUrl() || { name: "menu", params: {} };
  if (!history.state) history.replaceState({ view: t.name, params: plain(t.params), n: 0 }, "", location.href);
  enter(t.name, t.params, "replace");
  return t.name;
}

// ---------- Localizador (panel inferior deslizable) ----------
const SNAPS = { peek: 0.17, low: 0.4, half: 0.55, full: 0.92 };
let current = "half", lastOpen = "half";
export const snapNow = () => current;
export function snap(name) {
  current = name;
  if (name !== "peek") lastOpen = name;
  document.documentElement.style.setProperty("--sheet-visible", `${SNAPS[name] * 100}dvh`);
  $("sheet").dataset.snap = name;
  document.body.dataset.snap = name;
  padMap(SNAPS[name] * innerHeight);
}
// Zona visible del mapa (por encima del Localizador, o a su derecha en escritorio).
let sheetH = 0;
export function padMap(h = $("sheet").getBoundingClientRect().height) { sheetH = h; }
const visible = () => (innerWidth >= 900 ? { top: 30, bottom: 20, left: 450, right: 70 } : { top: 30, bottom: sheetH + 20, left: 20, right: 70 });
// Cámara centrada en la zona visible. No se usa map.setPadding para que fitBounds no sume márgenes.
export function fly(opts) {
  const v = visible();
  app.map.flyTo({ ...opts, offset: [(v.left - v.right) / 2, (v.top - v.bottom) / 2] });
}
// Encuadre: la zona visible (sin el panel) más un margen para que los marcadores A/B y sus nombres no queden en el borde.
const fitPad = () => { const v = visible(), m = innerWidth >= 900 ? 60 : 36; return { top: v.top + m, bottom: v.bottom + m, left: v.left + m, right: v.right + m }; };
export function fitTo(bounds, opts = {}) {
  if (bounds === app.net?.core) lockOverview();
  app.map.fitBounds(bounds, { pitch: 0, bearing: 0, maxZoom: 16.5, ...opts, padding: fitPad() });
}
// Zoom mínimo = el de la vista general (toda la ciudad, la que se ve al cargar): más lejos el mapa ya no aporta y se queda
// sin sitio para arrastrarlo. Se recalcula con el tamaño de la ventana y del panel.
export function lockOverview() {
  const cam = app.map?.cameraForBounds(app.net.core, { padding: fitPad() });
  if (cam && Number.isFinite(cam.zoom)) app.map.setMinZoom(Math.min(cam.zoom, 13));
}
// Encuadrar todos los puntos de una lista de coordenadas [lon, lat].
export function fitPoints(pts, opts = {}) {
  if (!pts.length) return;
  const lo = pts.map((p) => p[0]), la = pts.map((p) => p[1]);
  fitTo([[Math.min(...lo), Math.min(...la)], [Math.max(...lo), Math.max(...la)]], opts);
}
export function initSheet() {
  const sheet = $("sheet"), grip = $("grip-zone");
  let startY = 0, startH = 0, dragging = false;
  grip.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    dragging = true; startY = e.clientY; startH = sheet.getBoundingClientRect().height;
    sheet.classList.add("dragging"); grip.setPointerCapture(e.pointerId);
  });
  grip.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const h = Math.max(70, Math.min(innerHeight * 0.92, startH + (startY - e.clientY)));
    document.documentElement.style.setProperty("--sheet-visible", `${h}px`);
  });
  const end = (e) => {
    if (!dragging) return;
    dragging = false; sheet.classList.remove("dragging");
    const moved = startY - e.clientY, frac = sheet.getBoundingClientRect().height / innerHeight;
    if (Math.abs(moved) < 6) return toggleSheet(); // toque = plegar / desplegar
    snap(Object.entries(SNAPS).sort((a, b) => Math.abs(a[1] - frac) - Math.abs(b[1] - frac))[0][0]);
  };
  grip.addEventListener("pointerup", end);
  const g = grip.querySelector(".grip");
  g.setAttribute("role", "button"); g.tabIndex = 0; g.setAttribute("aria-label", "Plegar o desplegar el panel");
  g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleSheet(); } });
  grip.addEventListener("pointercancel", end);
  snap("half");
  addEventListener("resize", () => padMap());
}

// Plegado <-> la última altura abierta (o media, si venía de pantalla completa: así se ve el mapa).
export function toggleSheet() {
  if (innerWidth >= 900) return;
  snap(current === "peek" ? (lastOpen === "full" ? "half" : lastOpen) : "peek");
}

// ---------- Punto tocado en el mapa ----------
// Por defecto ofrece «Empezar aquí» (origen de un trayecto). Si ya estás mirando un poste o tu parada de una línea,
// la vista lo cambia por «Quiero ir aquí» (pickGo): el punto pasa a ser el destino desde ese poste.
// own: el punto es el propio poste que estás mirando (no un toque en el mapa): se ofrecen los dos botones normales,
// para usar ese poste como salida o como destino de un trayecto. Sin marcador, que el poste ya se ve resaltado.
export function setPick(p, label = null, { own = false } = {}) {
  app.pick = p ? { p, label, own } : null;
  setMarker(app.map, "pick", own ? null : p, { className: "pin" });
  // Dos botones: «Empezar aquí» (blanco, origen) e «Ir aquí» (amarillo, destino). Al tocar el mapa mirando un poste o
  // tu parada de una línea sólo tiene sentido el destino desde ahí: «Quiero ir aquí».
  const ctx = !!(p && !own && app.view?.pickGo && app.view.canPickGo?.() !== false);
  $("pick-bar").hidden = !p;
  $("start-here").hidden = ctx;
  $("go-here").textContent = ctx ? "Quiero ir aquí →" : "Ir aquí →";
}
export function usePick(as = "origin") {
  const k = app.pick; if (!k) return;
  if (!k.own && app.view?.pickGo && app.view.canPickGo?.() !== false) { setPick(null); return app.view.pickGo(k); }
  const pt = { p: k.p, label: k.label && k.label !== "Punto elegido" ? k.label : placeLabel(app.net, k.p) };
  if (as === "origin") return go("plan", { origin: pt });
  // Ir aquí: desde tu ubicación si la tenemos (resultados directos); si no, el plan pide el origen.
  const me = myPos();
  go("plan", me ? { origin: { p: me, label: "Mi ubicación" }, dest: pt } : { dest: pt });
}
// Nombre legible de un punto: la parada más cercana.
export function placeLabel(net, p) {
  let best = null, bd = 400;
  for (const id in net.byStop) { const d = Math.hypot((net.stops[id].p[0] - p[0]) * 74, (net.stops[id].p[1] - p[1]) * 111) * 1000; if (d < bd) { bd = d; best = id; } }
  return best ? `Cerca de ${net.stops[best].name}` : "Punto en el mapa";
}

// ---------- GPS ----------
export async function locate() {
  const fix = await startGps();
  if (!fix) toast(trip.gpsError ? `${trip.gpsError}. Puedes tocar el mapa para elegir un punto.` : "Sin ubicación");
  return fix;
}
export const myPos = () => trip.gps?.p || null;

// ---------- Utilidades de UI ----------
export function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), 3000);
}

// Botones con enfriamiento (para no saturar a Avanza): data-cool="10" segundos.
export function cooled(btn, fn) {
  btn.addEventListener("click", () => {
    if ((app.cool[btn.dataset.coolKey || btn.id] || 0) > Date.now()) return;
    app.cool[btn.dataset.coolKey || btn.id] = Date.now() + +btn.dataset.cool * 1000;
    paintCooldowns();
    fn();
  });
}
export function paintCooldowns() {
  for (const btn of document.querySelectorAll("[data-cool]")) {
    const until = app.cool[btn.dataset.coolKey || btn.id] || 0, left = Math.ceil((until - Date.now()) / 1000);
    btn.disabled = left > 0;
    btn.style.setProperty("--p", left > 0 ? left / +btn.dataset.cool : 0);
    btn.dataset.left = left > 0 ? `${left}s` : "";
  }
}

export const badge = (r, cls = "") => `<span class="lb ${cls}" style="--c:${r.color};--t:${r.text}">${esc(r.short)}</span>`;
export const posteLabel = (net, id) => (net.stops[id].tram ? "Parada de tranvía" : `Poste ${net.stops[id].code ?? "—"}`);

// Versión corta para la cabecera de línea: «● 07:00–01:30» (verde si está en servicio).
export function serviceMini(route) {
  const s = serviceInfo(route, dayType(), secOfDay());
  if (!s.today) return `<span class="svc off">○ ${s.text}</span>`;
  const range = `${fmtClock(s.first)}–${fmtClock(s.last)}`;
  if (s.active) return `<span class="svc on" title="En servicio · salidas ${range}">● ${range}</span>`;
  if (s.next != null) return `<span class="svc off">○ empieza ${fmtClock(s.next)}</span>`;
  return `<span class="svc off">○ terminó por hoy</span>`;
}
export function serviceChip(route) {
  const s = serviceInfo(route, dayType(), secOfDay());
  if (!s.today) return `<span class="svc off">○ ${s.text}</span>`;
  // Rango = salidas oficiales desde cabecera (primera y última salida), no llegadas.
  const range = `salidas ${fmtClock(s.first)}–${fmtClock(s.last)}`;
  if (s.active) return `<span class="svc on">● En servicio · ${range}</span>`;
  if (s.next != null) return `<span class="svc off">○ Primera salida ${fmtClock(s.next)} · ${range}</span>`;
  return `<span class="svc off">○ Terminó por hoy · última salida ${fmtClock(s.last)}</span>`;
}

// Cabecera del Localizador (va dentro del panel): ← título ☰
export function topbar(html) { $("topbar").innerHTML = html; }
export const simpleTop = (title, sub = "") => topbar(`<button class="icon-btn" data-nav="back" aria-label="Volver">${ic("back")}</button>
  <div class="top-title"><span class="label">${esc(sub)}</span><strong>${esc(title)}</strong></div>
  <button class="icon-btn close-btn" data-nav="home" aria-label="Cerrar y volver al inicio">${ic("close")}</button>`);

export async function arrivals(code) {
  try { return await (await fetch(`/api/arrivals?poste=${code}`)).json(); } catch { return { ok: false, rows: [] }; }
}
