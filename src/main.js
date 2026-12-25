// ZGZ Movilidad Hecha Fácil — arranque, bienvenida y eventos globales.
// Al cargar (F5 incluido) se abre la pantalla de la URL (/poste/262, /linea/35…) o el inicio; la bienvenida sólo la
// primera vez y nunca al entrar por un enlace directo.
import { loadNetwork } from "./network.js";
import { createMap, setMarker, setMapTheme } from "./map.js";
import { app, $, go, back, home, start, fly, fitTo, initSheet, setPick, usePick, pref, toast, paintCooldowns, locate, myPos, lockOverview } from "./app.js";
import { trip, startGps, unlock, endRide } from "./trip.js";
import { haversine } from "./geo.js";
import { wait, remaining, fmtCount, resumeWait } from "./wait.js";
import { onBiziClick } from "./bizi.js";
import { loadAlterations } from "./alterations.js";
import { ic } from "./icons.js";
import { logoSvg, LOGO } from "./logo.js";
import "@fontsource/inter-tight/latin-500.css";
import "@fontsource/inter-tight/latin-700.css";
import "@fontsource/inter-tight/latin-900.css";
import "@fontsource/jetbrains-mono/latin-500.css";
import "@fontsource/jetbrains-mono/latin-700.css";
import menu from "./views/menu.js";
import find from "./views/find.js";
import poste from "./views/poste.js";
import { explore } from "./views/explore.js";
import route from "./views/route.js";
import plan from "./views/plan.js";
import bizi from "./views/bizi.js";
import info from "./views/info.js";
import place from "./views/place.js";

app.views = { menu, find, poste, explore, route, plan, bizi, info, place };

const deepLink = location.pathname !== "/";
if (!pref.get("pw-welcomed") && !deepLink) document.body.dataset.view = "welcome";

// La bienvenida responde aunque el mapa siga cargando: las acciones esperan a `ready`.
let markReady;
const ready = new Promise((ok) => (markReady = ok));
// El logo nuevo hace de infografía: se dibuja, se rehace con un «estás aquí» en sus transbordos y sale disparado.
{
  const pings = `<circle class="wl-ping" cx="${LOGO.right}" cy="${LOGO.top}" r="6.5"/><circle class="wl-ping" cx="${LOGO.left}" cy="${LOGO.bottom}" r="6.5"/>`;
  // Flechas de sentido, como en las líneas del mapa: chevrones blancos que avanzan por cada línea del logo.
  const L = LOGO, lines = [
    [`M${L.left} ${L.top} H${L.right} L${L.left} ${L.bottom} H${L.right}`, 3, 3.6],     // la Z roja
    [`M${L.left - L.greenOut} ${L.bottom + L.greenOut} L${L.right + L.greenOut} ${L.top - L.greenOut}`, 2, 2.4], // verde
    [`M${L.right} ${L.top} H${L.blueTo}`, 1, 1.2],                                       // azul, hacia fuera
    [`M${L.pinkFrom} ${L.bottom} H${L.left}`, 1, 1.2],                                   // rosa, hacia el transbordo
  ];
  const arrows = lines.flatMap(([d, n, dur]) => Array.from({ length: n }, (_, i) => `<path d="M-2.2 -3.2 L1.5 0 L-2.2 3.2" fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
      <animateMotion path="${d}" dur="${dur}s" begin="${(-dur * i) / n}s" repeatCount="indefinite" rotate="auto"/>
      <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;.12;.88;1" dur="${dur}s" begin="${(-dur * i) / n}s" repeatCount="indefinite"/></path>`)).join("");
  $("wl-logo").innerHTML = logoSvg({ size: 150 }).replace("<path", `${pings}<path`).replace('<circle class="lg-st"', `<g class="wl-arrows">${arrows}</g><circle class="lg-st"`);
}
const wlStage = (k) => { $("welcome").dataset.stage = k; };
const wlOut = () => new Promise((ok) => { wlStage("out"); setTimeout(ok, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 750); });
// Infografía del paso social: muestras de «he cogido el bus» del de las 6:35 cayendo en una línea de tiempo
// (6:30–6:45) hasta formar su franja real, frente a la hora fija del horario oficial.
{
  const X = (m) => 20 + (m - 30) * 16, BASE = 62, seen = {};
  const samples = [37.2, 36.1, 38.4, 35.6, 37.8, 39.1, 36.7, 38.0, 37.4, 35.2, 38.9, 36.4, 39.6, 37.0, 38.6, 41.3, 34.4, 37.6];
  // Cada muestra cae en su minuto y se apila (histograma): la columna alta es cuando pasa de verdad.
  const dots = samples.map((m, i) => { const b = Math.floor(m); seen[b] = (seen[b] || 0) + 1; return `<circle class="wl-dot" style="--i:${i}" cx="${X(b + 0.5)}" cy="${BASE - 5 - (seen[b] - 1) * 8.5}" r="3.6"/>`; }).join("");
  const ticks = [30, 35, 40, 45].map((m) => `<line x1="${X(m)}" x2="${X(m)}" y1="${BASE + 2}" y2="${BASE + 7}"/><text x="${X(m)}" y="${BASE + 19}">6:${m}</text>`).join("");
  $("wl-chart").innerHTML = `<svg viewBox="0 0 280 100" width="280" height="100">
    <rect class="wl-band" x="${X(35)}" y="8" width="${X(40) - X(35)}" height="${BASE - 4}" rx="4"/>
    <text class="wl-band-t" x="${(X(35) + X(40)) / 2}" y="5">pasa entre 6:35 y 6:40</text>
    <line class="wl-off" x1="${X(32)}" x2="${X(32)}" y1="14" y2="${BASE}"/><text class="wl-off-t" x="${X(32) - 4}" y="22">horario</text>
    <line class="wl-axis" x1="${X(30)}" x2="${X(45)}" y1="${BASE}" y2="${BASE}"/>${ticks}${dots}</svg>`;
}
const wlStep = (k) => { for (const el of $("welcome").querySelectorAll(".welcome-step")) el.hidden = el.dataset.step !== k; wlStage(k); };
$("start-btn").onclick = () => wlStep("social");
const socialChoice = (on) => { app.social = on; pref.set("pw-social", on ? "1" : "0"); paintSocial(); wlStep("open"); };
$("open-next").onclick = () => wlStep("colabora");
$("colabora-next").onclick = () => wlStep("2");
for (const el of $("welcome").querySelectorAll("[data-ic]")) el.innerHTML = ic(el.dataset.ic, el.classList.contains("ic-tile") ? 22 : 16);
// Atajo al buzón: termina la bienvenida (sin preguntar la ubicación) y abre Información › Sugerencias.
$("colabora-buzon").onclick = async () => { pref.set("pw-welcomed", "1"); await Promise.all([ready, wlOut()]); go("info", { section: "sugerencias" }); };
// Enlace a la política de privacidad: termina la bienvenida (sin activar nada) y abre Información › Privacidad.
$("wl-privacy").onclick = async (e) => { e.preventDefault(); pref.set("pw-welcomed", "1"); await Promise.all([ready, wlOut()]); go("info", { section: "privacidad" }); };
$("social-yes").onclick = () => socialChoice(true);
$("social-no").onclick = () => socialChoice(false);
// «Cómo funciona» (menú del mapa): vuelve a lanzar la bienvenida desde el principio, con sus animaciones.
function replayWelcome() {
  for (const id of ["wl-logo", "wl-chart"]) $(id).innerHTML = $(id).innerHTML; // reinicia las animaciones
  wlStep("1");
  document.body.dataset.view = "welcome";
}
$("gps-yes").onclick = async () => { pref.set("pw-welcomed", "1"); pref.set("pw-gps", "1"); await Promise.all([ready, wlOut()]); home(); const fix = await locate(); if (fix) fly({ center: fix.p, zoom: 15 }); };
$("gps-no").onclick = async () => { pref.set("pw-welcomed", "1"); pref.set("pw-gps", "0"); await Promise.all([ready, wlOut()]); home(); };

// Mensajes del cargador mientras llegan la red y el mapa (en móvil con poca cobertura puede tardar).
const bootMsg = (t) => { const el = document.getElementById("boot-msg"); if (el) el.textContent = t; };
const slow = setTimeout(() => bootMsg("La conexión va lenta, ya casi está…"), 9000);
// Sin WebGL (navegadores antiguos, equipos sin aceleración y el robot de Google) el mapa no puede arrancar. En vez de
// dejar el cargador puesto para siempre, se enseña el resumen en HTML que ya trae cada página (server/seo.mjs).
const hasWebGL = () => { try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; } };
if (!hasWebGL()) {
  clearTimeout(slow);
  const brand = Object.assign(document.createElement("a"), { className: "static-brand", href: "/", textContent: "Desplázate Zaragoza" });
  const note = Object.assign(document.createElement("p"), { className: "static-note", textContent: "El mapa y los tiempos en directo necesitan WebGL, que este navegador no tiene activado." });
  document.body.replaceChildren(brand, ...document.querySelectorAll(".seo-summary"), note);
  document.body.removeAttribute("data-view");
  document.body.classList.add("static");
  await new Promise(() => {}); // aquí termina: el resto de la app necesita el mapa
}
const net = await loadNetwork();
bootMsg("Preparando el mapa…");
const map = await createMap("map", net.bounds);
clearTimeout(slow);
Object.assign(app, { net, map });
initSheet();
lockOverview();
addEventListener("resize", () => lockOverview());
// El cargador no se corta a medias: espera a que el logo esté dibujado entero (al menos una vez), lo congela así
// con la firma «by kourtin.» y entonces se funde. Ciclo de 2,4 s; todo está dibujado entre ~1,36 y ~1,68 s.
(async () => {
  const anims = document.getElementById("boot")?.getAnimations?.({ subtree: true }) || [];
  const t = +(anims[0]?.currentTime ?? 0), CYCLE = 2400, FULL = 1500;
  const wait = anims.length ? (t < FULL ? FULL - t : (FULL - (t % CYCLE) + CYCLE) % CYCLE) : 0;
  await new Promise((r) => setTimeout(r, wait));
  for (const a of anims) a.pause();
  document.getElementById("boot")?.classList.add("signed");
  await new Promise((r) => setTimeout(r, anims.length ? 650 : 0));
  document.body.classList.add("booted");
  if ($("welcome").dataset.stage === "0") wlStage("1"); // la bienvenida empieza a dibujarse cuando el cargador ya se ha ido
})();

// ---------- Eventos globales ----------
$("topbar").addEventListener("click", (e) => {
  const n = e.target.closest("[data-nav]");
  if (n) n.dataset.nav === "info" ? go("info", {}) : (n.dataset.nav === "home" ? home : back)();
});
$("brand-home").onclick = (e) => { e.preventDefault(); if (app.view?.name !== "menu") home(); };
$("start-here").onclick = () => usePick("origin");
$("go-here").onclick = () => usePick("dest");
// Tema claro / oscuro (interfaz y mapa). Se recuerda en este navegador.
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]').content = t === "light" ? "#f4f4f2" : "#000000";
  $("theme-btn").querySelector(".tm-ic").innerHTML = ic(t === "light" ? "moon" : "sun");
  $("theme-btn").querySelector(".tm-l").textContent = t === "light" ? "Tema oscuro" : "Tema claro";
    setMapTheme(map, t);
}
applyTheme(pref.get("pw-theme", "dark"));
$("theme-btn").onclick = () => { const t = document.documentElement.dataset.theme === "light" ? "dark" : "light"; pref.set("pw-theme", t); applyTheme(t); };

// Funciones sociales («Estoy en la parada», «He cogido el bus», señales de otros usuarios).
function paintSocial() { $("social-btn").setAttribute("aria-checked", String(app.social)); $("social-btn").classList.toggle("on", app.social); $("social-btn").querySelector(".tm-state").textContent = app.social ? "Sí" : "No"; }
paintSocial();
$("social-btn").onclick = () => {
  app.social = !app.social;
  pref.set("pw-social", app.social ? "1" : "0");
  paintSocial();
  toast(app.social ? "Funciones sociales activadas" : "Funciones sociales ocultas");
  app.view?.redraw?.();
};
$("gps-btn").querySelector(".tm-ic").innerHTML = ic("locate");
$("recenter-btn").querySelector(".tm-ic").innerHTML = ic("recenter");
$("tour-btn").querySelector(".tm-ic").innerHTML = ic("info");
$("tour-btn").onclick = () => replayWelcome();
// Herramientas del mapa: llave inglesa arriba a la derecha que despliega tema, ubicación, vista inicial y social.
$("tools-btn").innerHTML = ic("wrench");
const toolsOpen = (on) => { $("tools-menu").hidden = !on; $("tools-btn").setAttribute("aria-expanded", String(on)); $("tools-btn").classList.toggle("on", on); };
$("tools-btn").onclick = (e) => { e.stopPropagation(); toolsOpen($("tools-menu").hidden); };
$("tools-menu").addEventListener("click", (e) => { if (e.target.closest(".tm-item") && e.target.closest("#social-btn, #theme-btn") == null) toolsOpen(false); });
document.addEventListener("click", (e) => { if (!e.target.closest(".map-tools")) toolsOpen(false); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") toolsOpen(false); });
// El logo de la cabecera se deshace y vuelve a formarse cruzando líneas, a ratos y al azar (entre 7 y 20 s).
(function logoLife() {
  setTimeout(() => {
    const svgs = [...document.querySelectorAll("#brand-home svg, .sheet-head .brand-mark svg")].filter((el) => el.getBoundingClientRect().width && getComputedStyle(el.closest("a,div")).visibility !== "hidden");
    const el = svgs[Math.floor(Math.random() * svgs.length)];
    if (el && !document.hidden) { el.classList.remove("lg-play"); void el.getBoundingClientRect(); el.classList.add("lg-play"); setTimeout(() => el.classList.remove("lg-play"), 2200); }
    logoLife();
  }, 7000 + Math.random() * 13000);
})();
// Volver a la vista inicial de la pantalla (si se ha movido o girado el mapa sin querer): lo que la vista considere su
// encuadre (su línea, su poste, el trayecto…) o, si no tiene, toda Zaragoza. Sin inclinación ni giro.
$("recenter-btn").onclick = () => {
  app.map.easeTo({ pitch: 0, bearing: 0, duration: 300 });
  if (app.view?.center) app.view.center(); else fitTo(app.net.core, { maxZoom: 13, duration: 900 });
};
$("gps-btn").onclick = async () => { const fix = await locate(); if (fix) { fly({ center: fix.p, zoom: 16 }); setPick(fix.p, "Mi ubicación"); } };

// Toque tolerante: con el dedo no se acierta al píxel, así que se busca en un recuadro alrededor (más grande en
// pantallas táctiles) y se queda la marca más cercana al punto tocado; a igual distancia, postes/paradas primero.
const coarse = matchMedia("(pointer: coarse)").matches;
function featureAt(e) {
  const layers = ["stops", "postes", ...["places", "bizi"].filter((id) => map.getLayoutProperty(id, "visibility") === "visible")];
  const r = coarse || e.originalEvent?.pointerType === "touch" ? 24 : 8, { x, y } = e.point;
  let best = null, bestD = Infinity;
  for (const f of map.queryRenderedFeatures([[x - r, y - r], [x + r, y + r]], { layers })) {
    if (f.geometry.type !== "Point") continue;
    const q = map.project(f.geometry.coordinates);
    const d = Math.hypot(q.x - x, q.y - y) - (f.layer.id === "postes" || f.layer.id === "stops" ? 4 : 0);
    if (d < bestD) { bestD = d; best = f; }
  }
  return best;
}
map.on("click", (e) => {
  const f = featureAt(e);
  if (f && app.view?.onFeature?.(f)) return;
  if (f?.layer.id === "bizi" && onBiziClick(f)) return;
  // Poste tocado en una pantalla que no lo gestiona (p. ej. el inicio con tus favoritos): abrir su ficha.
  if (f?.layer.id === "postes" && app.view?.name !== "poste" && net.stops[f.properties.id]) { go("poste", { id: f.properties.id }); return; }
  const p = [e.lngLat.lng, e.lngLat.lat];
  if (app.view?.onMapClick?.(p)) return;
  setPick(p, "Punto elegido"); // aparece "Empezar aquí"
});
for (const l of ["stops", "postes", "bizi", "places"]) {
  map.on("mouseenter", l, () => (map.getCanvas().style.cursor = "pointer"));
  map.on("mouseleave", l, () => (map.getCanvas().style.cursor = ""));
}

$("extra-dlg").addEventListener("close", async () => {
  if ($("extra-dlg").returnValue !== "ok") return;
  const fix = await unlock();
  toast(fix ? "Funciones extra activadas" : `${trip.gpsError || "Sin ubicación"}: no se pueden activar`);
  app.view?.frame?.();
});

// GPS: marcador propio (tocarlo = "Empezar aquí") y fin automático del viaje al llegar a la bajada.
trip.onChange = () => {
  if (trip.gps) setMarker(map, "me", trip.gps.p, { className: "me", onClick: () => setPick(trip.gps.p, "Mi ubicación") });
  const rd = trip.ride;
  if (rd?.dest != null && trip.gps) {
    const d = net.byId[rd.route].dirs.find((x) => x.dir === rd.dir), s = net.stops[d.stops[rd.dest]];
    if (haversine(trip.gps.p, s.p) < 50) endRide().then((res) => toast(`Has llegado a ${s.name}${res?.status === "confirmed" ? " · viaje verificado ✓" : ""}`));
  }
  app.view?.frame?.();
};

// ---------- «Estoy esperando» ----------
// Barra fija con la cuenta atrás; tocarla vuelve a la línea. En la propia línea se ve en la tarjeta, no aquí.
function paintWaitBar() {
  const w = wait.cur, bar = $("wait-bar");
  const here = app.view?.name === "route" && app.params?.routeId === w?.routeId && app.params?.dirIdx === w?.dirIdx && app.params?.board === w?.board;
  bar.hidden = !w || here || document.body.dataset.view === "welcome";
  if (bar.hidden) return;
  const r = net.byId[w.routeId], s = remaining();
  bar.innerHTML = `<span class="lb" style="--c:${r.color};--t:${r.text}">${r.short}</span>
    <span class="wb-main"><b>${w.stopName.replace(/[<&]/g, "")}</b><small>esperando · aviso a ${w.alertMin}'${w.push === "on" ? " 🔔" : ""}</small></span>
    <span class="wb-count ${s != null && s <= w.alertMin * 60 ? "soon" : ""}">${fmtCount(s)}</span>`;
}
$("wait-bar").onclick = () => { const w = wait.cur; if (w) go("route", { routeId: w.routeId, dirIdx: w.dirIdx, board: w.board }); };
wait.onChange = () => { paintWaitBar(); app.view?.frame?.(); };
wait.onAlert = (msg) => toast(msg);

// Service worker: notificaciones y apertura rápida. Al tocar una notificación se abre la pantalla de la línea.
if ("serviceWorker" in navigator && isSecureContext) {
  navigator.serviceWorker.register("/sw.js").catch((e) => console.warn("sw", e));
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (e.data?.type === "open" && e.data.url && e.data.url !== location.pathname + location.search) {
      history.pushState(null, "", e.data.url);
      dispatchEvent(new PopStateEvent("popstate", { state: null }));
    }
  });
}

// ---------- Arranque ----------
markReady();
// Desvíos en vigor para planificar (paradas suprimidas y provisionales). Si llegan con una línea ya abierta hacia
// un destino, se recalcula dónde bajas.
loadAlterations(app.net).then((fresh) => {
  const v = app.view;
  if (fresh && v?.name === "route" && v.to && v.board != null) { v.computeTo(); v.redraw(); }
});
if (pref.get("pw-welcomed") || deepLink) {
  start();
  if (pref.get("pw-gps") === "1" || trip.unlocked) startGps();
}
resumeWait();
setInterval(() => { paintCooldowns(); paintWaitBar(); app.view?.frame?.(); }, 1000);
