// Vista de línea (Localizador modo metro): explorar la línea con sus dos sentidos y seguirla en directo en la misma
// pantalla. Sin parada elegida se ve la línea entera con sus buses; al tocar una parada se calcula cuándo llega,
// subida/bajada, tiempo de trayecto, otras líneas del poste y funciones sociales.
import { app, $, esc, go, fly, fitTo, snap, topbar, badge, posteLabel, cooled, toast, serviceChip, serviceMini, syncUrl, placeLabel } from "../app.js";
import { plan } from "../planner.js";
import { nearestStop, dirLabel, dayType, secOfDay, connections, stopDone, feedLabel } from "../network.js";
import { setLine, setAlt, setStops, setTrip, setBuses, animateArrows, showPopup, setMarker, setData, fc, line } from "../map.js";
import { liveEstimate, busesFromScan, scheduledBuses, scheduledPasses, alongFromT, stopIndexFromT, stopIndexFromAlong, tFromAlong, fmtEta, fmtClock, CALIB_BACK } from "../prediction.js";
import { renderStops, renderPunct } from "../diagram.js";
import { fetchLive, fetchObserved, fetchHabits, passesAt, tentative, mergeHabits, liveSignals } from "../crowd.js";
import { trip, startGps, checkIn, board, endRide, cancelCheckin } from "../trip.js";
import { haversine } from "../geo.js";
import { stopInfo, legPath, isProv } from "../alterations.js";
import { connChips } from "./explore.js";
import { PLACES, DISTRICTS } from "../places.js";
import { ic } from "../icons.js";
import { lineTimes } from "./find.js";
import { isFav, toggleFav } from "../saved.js";
import { wait, isWaiting, startWait, stopWait, setAlert, boarded, retryPush, lastBoarded, undoBoarded, canUndo, finishBoarded, setBoardedDest } from "../wait.js";

const ALERTS = [1, 2, 3, 5, 8, 10];

const POLL_EVERY = 20000, SCAN_FRESH = 180000;
const vehicle = (r) => (r.tram ? "tranvía" : "bus");
const walkSec = (m) => (m * 1.3) / 1.2;
// Pie: cada frase es un bloque que no se parte; si no cabe, salta entera a la línea siguiente.
const setFoot = (...parts) => {
  const el = $("foot");
  if (el) el.innerHTML = parts.map((p) => p.split(/(?<=:) (?=usamos)/).map((x) => `<span class="ft">${esc(x)}</span>`).join(" ")).join(" · ");
};
const walkMin = (m) => Math.max(1, Math.round(walkSec(m) / 60));

export default {
  name: "route",
  snap: "half",
  // keepView: no mover la cámara (al saltar a otra línea desde una correspondencia).
  enter({ routeId, dirIdx = 0, board: b = null, dest = null, to = null, keepView = false }) {
    this.to = to; // destino final («Quiero ir aquí»): { p, label }
    this.route = app.net.byId[routeId];
    this.dirIdx = dirIdx;
    this.open = null;
    this.dest = dest;
    this.board = b;
    this.snap = keepView ? null : b == null ? "low" : "half";
    this.renderShell();
    this.change(keepView ? "keep" : b == null ? "line" : "board");
    // Vuelta atrás a la exploración: la lista donde se dejó.
    if (b == null && app.params.listScroll) { const y = app.params.listScroll; requestAnimationFrame(() => ($("sheet-body").scrollTop = y)); }
  },
  dir() { return this.route.dirs[this.dirIdx]; },
  geom() { return app.flat ? this.dir().flat : this.dir().real; },

  renderShell() {
    const r = this.route;
    $("sheet-body").innerHTML = `<div class="rv">
      ${r.dirs.length > 1 ? `<div class="dir-block"><div class="label seg-title">Dirección</div>
      <div class="dir-seg">${r.dirs.map((d, i) => { const l = dirLabel(app.net, r, d); return `<button data-dir="${i}"><small>${esc(l.from)}</small><b>→ ${esc(l.to)}</b></button>`; }).join("")}</div></div>` : ""}
      <div id="alerts" class="alerts-box" hidden></div>
      <div id="api-banner" class="banner" hidden>Avanza no responde. Mostramos la previsión por hábito (lo observado otros días) y el horario.</div>
      <p id="pick-hint" class="pick-hint">Toca una parada en el recorrido o en el mapa para ver cuándo llega el ${vehicle(r)} y marcar dónde subes.</p>
      <div class="stop-part">
      <div id="eta-card">
        <button class="jr-row jr-tap" data-locate="board" aria-label="Ver en el mapa dónde subes"><span class="tag" id="eta-label">DÓNDE SUBES</span>
          <span class="jr-main"><b id="stop-name">—</b><span id="stop-meta" class="meta"></span></span></button>
        <div class="eta-big"><button class="fav-star" id="line-fav" aria-pressed="false" aria-label="Guardar en favoritos">${ic("star")}</button>
          <span id="eta-value">—</span><span id="eta-sub" class="meta"></span></div>
      </div>
      <div id="trip-sum" class="trip-sum" hidden></div>
      <div id="to-search" class="to-search" hidden>
        <div class="search"><span class="search-ico" aria-hidden="true">${ic("search", 20)}</span>
          <input id="to-q" type="search" enterkeyhint="search" autocomplete="off" spellcheck="false" placeholder="¿A dónde vas? Calle, lugar o parada" aria-label="Buscar a dónde vas"></div>
        <div id="to-res"></div></div>
      <div id="wait-box" class="wait-box"></div>
      <div id="to-box" class="to-box" hidden></div>
      <div class="others"><div class="block-title">Otras líneas en este poste</div><div id="others" class="poste-card flat"></div></div>
      <p id="signal-note" class="note" hidden></p>
      </div>
      <div class="actions-row">
        <button id="refresh-btn" class="pill cool stop-only" data-cool="10" ${r.live ? "" : "hidden"} aria-label="Actualizar tiempos del poste">${ic("refresh", 16)} Poste</button>
        <button id="scan-btn" class="pill cool" data-cool="30" ${r.live ? "" : "hidden"} aria-label="Actualizar dónde van los buses de la línea">${ic("refresh", 16)} Línea</button>
        <span id="scan-meta" class="meta"></span>
      </div>
      <div id="extra" class="extra"></div>
      <div class="block">
        <div class="block-title">Recorrido <span class="meta">· toca una parada para subir o bajar · círculos de color = correspondencias</span></div>
        <div id="stops"></div>
      </div>
      <div class="block stop-part stats-part">
        <div class="block-title">¿Acierta Avanza en tu parada?</div>
        <div id="stats-verdict" class="stats-verdict"></div>
        <div id="punct-chart"></div>
        <p id="punct-note" class="meta"></p>
      </div>
      <p class="foot meta" id="foot"></p></div>`;
    cooled($("refresh-btn"), () => { this.poll(); toast("Actualizando poste…"); });
    cooled($("scan-btn"), () => this.scan());
    $("stops").onclick = (e) => this.onStopsClick(e);
    $("sheet-body").querySelector(".dir-seg")?.addEventListener("click", (e) => { const b = e.target.closest("[data-dir]"); if (b) this.switchDir(+b.dataset.dir); });
    $("others").onclick = (e) => { const row = e.target.closest(".lt-row"); if (row) go("route", { routeId: row.dataset.route, dirIdx: +row.dataset.dir, board: +row.dataset.idx, keepView: true }); };
    $("extra").onclick = (e) => this.onExtraClick(e);
    $("wait-box").onclick = (e) => this.onWaitClick(e);
    $("to-box").onclick = (e) => this.onToClick(e);
    this.bindToSearch();
    $("wait-box").onchange = (e) => { if (e.target.id === "wait-alert") setAlert(+e.target.value); };
    $("line-fav").onclick = () => { toggleFav(this.favItem()); this.paintFav(); };
    // Tocar «Dónde subes» / «Dónde bajas» lleva el mapa a esa parada.
    $("sheet-body").querySelector(".stop-part").addEventListener("click", (e) => {
      const t = e.target.closest("[data-locate]"); if (!t) return;
      const i = t.dataset.locate === "board" ? this.board : this.dest; if (i == null) return;
      fly({ center: app.net.stops[this.dir().stops[i]].p, zoom: 16.5, pitch: 0, bearing: 0, duration: 900 });
    });
    this.loadAlerts();
  },
  // Alteraciones del servicio publicadas por Avanza para esta línea (cortes, desvíos, paradas suprimidas). Si el aviso
  // está interpretado (incidencias/interpretacion.json), se muestra el resumen de esta línea y de este sentido, y las
  // paradas suprimidas se tachan en el recorrido; el texto original queda plegado.
  async loadAlerts() {
    const r = this.route; this.alerts = null;
    if (r.tram || !$("alerts")) return;
    try {
      const res = await (await fetch(`/api/alerts?linea=${encodeURIComponent(r.short)}`)).json();
      if (app.view !== this || this.route !== r) return;
      this.alerts = res.items || [];
      this.paintAlerts(); this.paintAlt(); this.frame();
    } catch {}
  },
  // Paradas sin servicio ahora mismo en el sentido elegido (índices del recorrido).
  cutStops() {
    const d = this.dir(), now = Date.now(), ids = new Set();
    for (const x of this.alerts || []) { const g = x.digest; if (g && !(g.from > now)) for (const id of g.suppressed?.[d.headsign] || []) ids.add(String(id)); }
    return d.stops.map((id) => ids.has(id));
  },
  // En el mapa: tramo suprimido en gris y desvío en un tono hermano del color de la línea (sólo desvíos en vigor).
  paintAlt() {
    const d = this.dir(), now = Date.now(), alts = [], provs = [];
    for (const x of this.alerts || []) {
      const g = x.digest;
      if (!g || g.from > now) continue;
      // Paradas provisionales situadas: { name, p: [lon, lat] } o { name, stop: id de una parada que ya existe }.
      for (const s of g.provisional?.[d.headsign] || []) {
        const p = s?.p || app.net.stops[String(s?.stop)]?.p;
        if (p) provs.push({ p, name: s.name });
      }
      // Un desvío o varios (las circulares pueden desviarse al salir y al volver al centro).
      for (const v of [].concat(g.detour?.[d.headsign] || [])) {
        const i = v.from == null ? 0 : d.stops.indexOf(String(v.from)), k = v.to == null ? d.stops.length - 1 : d.stops.indexOf(String(v.to));
        if (i < 0 || k <= i) continue;
        alts.push({ along0: d.along[i], along1: d.along[k], path: v.path });
      }
    }
    setAlt(app.map, this.route, this.geom(), alts, { light: document.documentElement.dataset.theme === "light", real: !app.flat, provs });
  },
  paintAlerts() {
    const box = $("alerts"), items = this.alerts;
    if (!box) return;
    if (!items?.length) { box.hidden = true; return; }
    const d = this.dir(), h = d.headsign, now = Date.now(), net = app.net;
    const day = (t) => new Date(t).toLocaleDateString("es-ES", { day: "numeric", month: "short" });
    const wday = (t) => new Date(t).toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
    const myStop = this.board != null ? d.stops[this.board] : null;
    let mineCut = false, live = 0, next = null;
    const html = items.map((x) => {
      const g = x.digest, full = `<p>${esc(x.text)}</p><a href="${esc(x.url)}" target="_blank" rel="noopener">Ver el aviso y el plano en Avanza ↗</a>`;
      if (!g) return `<div class="al-item"><b>${esc(x.title)}</b><span class="meta">Publicado el ${day(x.date)}${x.until ? ` · hasta el ${day(x.until)}` : ""}</span>${full}</div>`;
      const soon = g.from > now, end = g.until || x.until;
      if (!soon && g.suppressed) live++;
      if (soon && g.suppressed && (next == null || g.from < next)) next = g.from;
      const cut = (g.suppressed?.[h] || []).map(String), prov = g.provisional?.[h] || [];
      if (!soon && myStop && cut.includes(myStop)) mineCut = true;
      const when = soon ? `A partir del ${wday(g.from)}` : g.from ? `Desde el ${day(g.from)}` : `Publicado el ${day(x.date)}`;
      return `<div class="al-item${soon ? " soon" : " now"}"><b>${esc(g.summary)}</b>
        <span class="meta">${when}${end ? ` · hasta el ${day(end)}` : " · hasta nuevo aviso"}</span>
        ${g.dirs?.[h] ? `<p class="al-dir"><span class="label">Hacia ${esc(h)}</span>${esc(g.dirs[h])}</p>` : ""}
        ${cut.length ? `<p class="al-stops"><span class="label">${soon ? "Se quedarán sin servicio" : "Sin servicio"}</span>${cut.map((id) => esc(net.stops[id]?.name || id)).join(" · ")}</p>` : ""}
        ${prov.length ? `<p class="al-stops"><span class="label">Paradas provisionales</span>${prov.map((s) => esc(typeof s === "string" ? s : s.name || "")).filter(Boolean).join(" · ")}</p>` : ""}
        <details class="al-full"><summary>Aviso original de Avanza</summary>${full}</details></div>`;
    }).join("");
    const head = mineCut ? "Tu parada no tiene servicio por un desvío" : live ? (items.length === 1 ? "Desvío en vigor" : `${items.length} avisos · desvío en vigor`)
      : next ? `Desvío a partir del ${day(next)}${items.length > 1 ? ` · ${items.length} avisos` : ""}` : items.length === 1 ? "Alteración del servicio" : `${items.length} alteraciones del servicio`;
    const wasOpen = box.querySelector("details.alerts")?.open;
    box.innerHTML = `<details class="alerts${mineCut ? " mine" : ""}"${wasOpen || mineCut ? " open" : ""}><summary><span class="al-ico" aria-hidden="true">${ic("alert", 20)}</span><b>${head}</b><span class="meta">según Avanza</span></summary>${html}</details>`;
    box.hidden = false;
  },

  // Cabecera: siempre a la vista el nombre de la línea y el sentido elegido.
  renderTop() {
    const r = this.route;
    topbar(`<button class="icon-btn" data-nav="back" aria-label="Volver">${ic("back")}</button>
      <div class="route-id">${badge(r, "lg")}
        <div class="route-dir"><span class="label">${r.tram ? "Tranvía" : "Línea " + esc(r.short)} · ${serviceMini(r)}</span>
          <span class="dir-text"><span class="dir-arrow">→</span> <b>${esc(this.dir().headsign)}</b></span></div></div>
      <button class="icon-btn close-btn" data-nav="home" aria-label="Cerrar y volver al inicio">${ic("close")}</button>`);
    for (const b of document.querySelectorAll(".dir-seg button")) { b.classList.toggle("on", +b.dataset.dir === this.dirIdx); b.disabled = !!trip.ride; }
  },
  // Cambio de sentido sin mover la cámara: la parada elegida pasa a la más cercana del otro sentido.
  switchDir(i) {
    if (i === this.dirIdx || trip.ride) return;
    const p = this.board != null ? app.net.stops[this.dir().stops[this.board]].p : null;
    this.dirIdx = i;
    this.board = p ? nearestStop(app.net, this.dir(), p).i : null;
    this.dest = null; this.open = null;
    this.change("keep");
  },

  change(mode) {
    const r = this.route, d = this.dir();
    if (trip.ride && trip.ride.route === r.id && trip.ride.dir === d.dir) { this.board = trip.ride.board; this.dest = trip.ride.dest; }
    else this.computeTo();
    Object.assign(app.params, { routeId: r.id, dirIdx: this.dirIdx, board: this.board, dest: this.dest, to: this.to });
    syncUrl();
    this.poll_ = null; this.scan_ = null; this.habits = []; this.live = { reports: [], trackers: [] };
    this.renderTop();
    this.paintAlerts();
    this.redraw();
    if (mode === "board") { if (this.to) this.fitTo(); else this.center(); }
    if (mode === "line") this.fitLine();
    this.load(true);
  },
  redraw() {
    const r = this.route, d = this.dir(), g = this.geom();
    setLine(app.map, r, r.dirs.map((x) => (app.flat ? x.flat : x.real)), this.dirIdx);
    this.paintAlt();
    const type = dayType(), now = secOfDay();
    setStops(app.map, app.net, d, g, { board: this.board, dest: this.dest, xfer: (id) => connections(app.net, id, r.id).length > 0, off: (j) => stopDone(d, type, j, now) });
    setTrip(app.map, d, g, this.board, this.dest);
    animateArrows(app.map, r, d, g);
    this.drawTo();
    const has = this.board != null;
    $("sheet-body").classList.toggle("no-stop", !has);
    if (has) {
      const s = app.net.stops[d.stops[this.board]];
      $("stop-name").textContent = s.name;
      $("stop-meta").textContent = `${posteLabel(app.net, d.stops[this.board])} · parada ${this.board + 1} de ${d.stops.length}`;
      this.paintFav();
    }
    this.frame();
  },
  // Favorito = esta línea, en este sentido, en tu parada (en el inicio se ve su próximo bus).
  favItem() { return { t: "linea", routeId: this.route.id, dirIdx: this.dirIdx, board: this.board }; },
  paintFav() {
    const on = isFav(this.favItem()), b = $("line-fav");
    b.classList.toggle("on", on); b.setAttribute("aria-pressed", on);
    b.innerHTML = ic("star");
    b.setAttribute("aria-label", on ? "Quitar de favoritos" : "Guardar en favoritos");
  },
  center() {
    if (this.board == null) return this.fitLine();
    const p = app.net.stops[this.dir().stops[this.board]].p;
    fly({ center: p, zoom: 15, pitch: app.flat ? 0 : 55, bearing: app.flat ? 0 : -18, duration: 1000 });
  },
  fitLine() {
    const c = this.geom().coords, lons = c.map((p) => p[0]), lats = c.map((p) => p[1]);
    if (innerWidth < 900) snap("low");
    fitTo([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { duration: 900 });
  },

  setBoard(i) {
    if (trip.ride) return toast("Tienes un viaje en curso");
    if (i != null && this.cutStops()[i]) return toast("Esta parada no tiene servicio por un desvío");
    // Desde la exploración de la línea: nueva entrada en el historial (atrás vuelve a la lista donde estaba)
    // y el panel sube arriba para ver el poste y completar el viaje.
    const fromExplore = this.board == null;
    if (fromExplore) {
      app.params.listScroll = $("sheet-body").scrollTop; syncUrl();
      history.pushState({ ...history.state, n: (history.state?.n || 0) + 1 }, "", location.href);
      delete app.params.listScroll;
    }
    this.board = i;
    if (this.dest != null && this.dest <= i) this.dest = null;
    this.open = null;
    this.computeTo();
    Object.assign(app.params, { board: this.board, dest: this.dest });
    syncUrl();
    this.redraw();
    this.poll_ = null; this.habits = [];
    this.load(false);
    if (fromExplore) { $("sheet-body").scrollTo({ top: 0, behavior: "smooth" }); if (innerWidth < 900) snap("half"); this.center(); }
  },
  // ¿Vas ya en este bus desde la parada elegida? («He subido» aquí, o viaje verificado con GPS en esta línea y sentido.)
  rideHere() { const d = this.dir(); return !!trip.ride && trip.ride.route === this.route.id && trip.ride.dir === d.dir; },
  onBoardHere() {
    const lb = lastBoarded(), d = this.dir();
    return this.board != null && (this.rideHere() || (!!lb && lb.routeId === this.route.id && lb.dir === d.dir && lb.stopId === d.stops[this.board]));
  },
  setDest(i) {
    if (i != null && this.cutStops()[i]) return toast("Esta parada no tiene servicio por un desvío");
    this.dest = i; this.open = null; this.destProv = null;
    setBoardedDest(i != null ? this.dir().stops[i] : null);
    if (this.rideHere()) trip.ride.dest = i;
    app.params.dest = i;
    syncUrl();
    this.redraw();
  },

  async load(withScan) {
    const r = this.route, d = this.dir(), code = this.board != null ? app.net.stops[d.stops[this.board]].code : null;
    const [live, habits, obs] = await Promise.all([fetchLive(r, d), r.live && code ? fetchHabits(r, [code], dayType()) : {},
      r.live && code ? fetchObserved(r, code, dayType()) : null]);
    if (!this.alive(r, d)) return;
    this.live = live; this.habits = habits[code] || []; this.obs = obs;
    await this.poll();
    if (withScan && r.live) this.scan();
  },
  alive(r, d) { return app.view === this && this.route === r && this.dir() === d; },

  async poll() {
    clearTimeout(this.timer);
    const r = this.route, d = this.dir(), u = this.board;
    if (r.live && u != null) {
      const c = Math.max(0, u - CALIB_BACK);
      const get = (i) => fetch(`/api/arrivals?poste=${app.net.stops[d.stops[i]].code}`).then((x) => x.json());
      try {
        const [U, C] = await Promise.all([get(u), c < u ? get(c) : Promise.resolve(null)]);
        this.health = U.health || this.health;
        this.pollOk = !!U.ok;
        // Momento de los datos con el reloj de este dispositivo (los del servidor pueden venir de su caché, y su reloj
        // no tiene por qué coincidir con el del móvil).
        if (this.alive(r, d) && u === this.board) this.poll_ = { U, C, c, at: Date.now() - Math.max(U.age || 0, C?.age || 0) };
        // Primera predicción vista en esta parada (para comparar luego con la subida real).
        const m0 = U.ok ? U.rows.filter((x) => x.line === r.short.toUpperCase() && x.min != null).map((x) => x.min).sort((a, b) => a - b)[0] : undefined;
        if (m0 != null && this.firstSeen?.u !== u) this.firstSeen = { u, min: m0, at: Date.now() };
      } catch { this.health = { up: false }; this.pollOk = false; }
    }
    if (app.social) fetchLive(r, d).then((l) => { if (this.alive(r, d)) this.live = l; });
    this.frame();
    // Si Avanza no responde, reintenta a los 5 s (hasta 3 veces): suele ser un fallo puntual.
    this.fails = r.live && u != null && !this.pollOk ? (this.fails || 0) + 1 : 0;
    if (app.view === this) this.timer = setTimeout(() => this.poll(), this.fails && this.fails <= 3 ? 5000 : POLL_EVERY);
  },
  async scan() {
    const r = this.route, d = this.dir();
    $("scan-meta").textContent = "revisando…";
    try {
      const res = await (await fetch(`/api/scan?linea=${encodeURIComponent(r.short)}&postes=${d.stops.map((id) => app.net.stops[id].code).join(",")}`)).json();
      if (!this.alive(r, d)) return;
      // Un fallo de la revisión no marca Avanza como caída: eso lo decide la consulta a tu poste (poll), que va aparte.
      if (!res.ok) toast("No se pudo revisar la línea ahora mismo");
      this.scan_ = res.ok ? { ...res, at: Date.now() - (res.age || 0) } : null;
    } catch { /* sin revisión: quedan la consulta al poste y el horario */ }
    this.frame();
  },

  frame() {
    if (app.view !== this || !$("stops")) return;
    const r = this.route, d = this.dir(), u = this.board, now = Date.now(), nowSec = secOfDay(), type = dayType(), net = app.net;
    const apiDown = r.live && this.health && !this.health.up;

    const has = u != null;
    const pollBuses = has && this.poll_?.U?.ok ? liveEstimate(r, d, u, this.poll_.U.rows, this.poll_.c, this.poll_.C?.rows, this.poll_.at, now) : [];
    const scanBuses = this.scan_ && now - this.scan_.at < SCAN_FRESH ? busesFromScan(net, r, d, this.scan_, now) : [];
    // La revisión de línea sitúa todos los buses, pero se hace una vez; la consulta a tu poste se repite cada 20 s.
    // Los buses que vienen a tu parada salen siempre de la consulta más reciente (si no, el de la revisión avanzaba
    // a ritmo de horario durante 3 min y se quedaba atrás hasta refrescar). De la revisión quedan los que ya pasaron
    // tu parada y los que vienen más lejos que los que da tu poste.
    let live = scanBuses.length ? scanBuses : pollBuses;
    if (scanBuses.length && pollBuses.length && this.poll_.at >= this.scan_.at) {
      const far = Math.min(...pollBuses.map((b) => b.T)) - 60;
      live = [...scanBuses.filter((b) => b.T > d.offsets[u] || b.T < far), ...pollBuses].sort((a, b) => b.T - a.T);
    }
    const users = app.social ? this.live.trackers.filter((t) => !trip.ride || t.along !== trip.ride.along).map((t) => ({ T: tFromAlong(d, t.along), along: t.along, kind: "user" })) : [];
    const ghosts = live.length || users.length ? [] : scheduledBuses(d, type, nowSec).map((b) => ({ ...b, kind: "schedule" }));
    // ¿Has pulsado «He subido» en esta parada? Entonces vas en el bus: posición estimada con los tiempos entre paradas.
    const lb = has ? lastBoarded() : null, onBoard = !!lb && lb.routeId === r.id && lb.dir === d.dir && lb.stopId === d.stops[u];
    if (onBoard && this.dest == null && lb.destStopId) { const j = d.stops.indexOf(lb.destStopId); if (j > u) this.dest = j; }
    const posT = onBoard ? Math.min(d.offsets[d.offsets.length - 1], d.offsets[u] + (now - lb.at) / 1000) : null;
    const me = trip.ride && trip.ride.route === r.id && trip.ride.dir === d.dir && trip.ride.along != null ? [{ along: trip.ride.along, kind: "me", label: "TÚ" }]
      : onBoard ? [{ along: alongFromT(d, posT), T: posT, kind: "me", label: "TÚ" }] : [];
    const etaU = (b) => (d.offsets[u] - b.T) * (b.f || 1);
    // Tiempo en tu parada = el bus más cercano que aún no ha pasado, juntando las dos fuentes: lo que marca Avanza en tu
    // poste (consulta cada 20 s) y la revisión de la línea entera. El número grande, la etiqueta del bus en el mapa y el
    // tiempo de tu parada en el recorrido son siempre el mismo valor.
    const pollNext = pollBuses[0];
    const scanU = has ? scanBuses.filter((b) => b.T <= d.offsets[u]).map(etaU) : [];
    const liveNext = Math.min(pollNext ? pollNext.eta : Infinity, ...scanU, ...(pollNext || scanU.length ? [] : live.filter((b) => b.T <= d.offsets[u]).map(etaU)));
    const nextFromScan = scanU.length && (!pollNext || Math.min(...scanU) < pollNext.eta);
    const all = [...live.map((b) => ({ ...b, kind: "live" })), ...users, ...ghosts].map((b) => ({ ...b, along: b.along ?? alongFromT(d, b.T) }));
    if (has) {
      const cands = all.filter((b) => b.kind === "live" && b.T <= d.offsets[u]);
      for (const b of cands) { const e = etaU(b); b.label = e < 45 ? "YA" : `${Math.round(e / 60)}'`; }
      // El bus más cercano a tu parada lleva exactamente el tiempo de la tarjeta.
      const near = cands.sort((a, b) => b.T - a.T)[0];
      if (near && liveNext !== Infinity) near.label = liveNext < 45 ? "YA" : `${Math.round(liveNext / 60)}'`;
      if (near) near.next = true; // el siguiente bus a tu parada: con pulso en el mapa
    }
    setBuses(app.map, this.geom(), [...all, ...me]);

    const etas = d.stops.map((_, j) => {
      if (has && j === u && liveNext !== Infinity) return `${Math.max(0, Math.round(liveNext / 60))}'`;
      const e = live.filter((b) => b.T <= d.offsets[j]).map((b) => (d.offsets[j] - b.T) * (b.f || 1));
      return e.length ? `${Math.max(0, Math.round(Math.min(...e) / 60))}'` : "";
    });
    renderStops($("stops"), net, r, d, {
      board: u, dest: this.dest, etas, open: this.open, locked: !!trip.ride || onBoard, off: d.stops.map((_, j) => stopDone(d, type, j, nowSec)), cut: this.cutStops(),
      conns: d.stops.map((id) => connChips(id, r.id)),
      buses: [...all, ...me].map((b) => ({ idx: b.T != null ? stopIndexFromT(d, b.T) : stopIndexFromAlong(d, b.along), kind: b.kind, label: b.kind === "me" ? "TÚ" : "" })),
    });
    $("scan-meta").textContent = this.scan_ ? `revisada hace ${Math.round((now - this.scan_.at) / 1000)} s · ${scanBuses.length} ${vehicle(r)}${scanBuses.length === 1 ? "" : "es"}` : "";
    $("api-banner").hidden = !apiDown;
    if (!has) {
      setFoot(feedLabel(net, r), `${r.live ? "buses según la última revisión de la línea" : "Tranvía: sólo horario"}`);
      return this.renderExtra();
    }

    // Otras líneas que paran en este mismo poste, con sus tiempos (Avanza devuelve todas las líneas del poste).
    const others = lineTimes(net, d.stops[u], this.poll_?.U?.rows).filter((x) => x.route.id !== r.id);
    $("others").parentElement.hidden = !others.length;
    $("others").innerHTML = others.map((x) => x.html).join("");

    const passes = app.social ? passesAt(this.live.reports, d, u) : [];
    const habit = mergeHabits(this.habits, tentative(passes, type));
    const signals = app.social ? liveSignals(passes, u, now) : [];

    // Tarjeta principal
    const schedNext = scheduledPasses(d, type, u, nowSec, 3 * 3600)[0];
    const habitNext = habit.find((h) => h.sec >= nowSec - 60);
    let wait = null, sub;
    $("eta-label").textContent = onBoard ? "SUBISTE EN" : "DÓNDE SUBES";
    if (onBoard) {
      const left = this.dest != null ? Math.max(0, d.offsets[this.dest] - posT) : null;
      $("eta-value").textContent = left != null ? (left < 45 ? "llegando" : fmtEta(left)) : "en ruta";
      sub = left != null ? `vas en el ${vehicle(r)} · hasta ${net.stops[d.stops[this.dest]].name}` : `vas en el ${vehicle(r)} · marca dónde bajas`;
    } else if (liveNext !== Infinity) {
      wait = liveNext;
      $("eta-value").textContent = fmtEta(liveNext);
      sub = `próximo: ${liveNext < 45 ? "llegando" : Math.max(1, Math.round(liveNext / 60)) + " min"}`;
      // Lo observado otros días para lo que anuncia Avanza ahora en este poste («dice 10, suele ser ~7»).
      const adj = this.poll_?.U?.rows?.find((x) => x.line === r.short.toUpperCase() && x.min === pollNext?.raw)?.adj;
      if (!nextFromScan && adj && Math.abs(adj.real - pollNext.raw) >= 2) sub += ` (suele ser ~${adj.real} min)`;
    } else if (apiDown && habitNext) {
      wait = habitNext.sec - nowSec;
      $("eta-value").textContent = fmtEta(wait);
      sub = `previsión por hábito · suele pasar ${fmtClock(habitNext.sec)}`;
    } else if (schedNext !== undefined) {
      wait = schedNext - nowSec;
      $("eta-value").textContent = fmtEta(wait);
      sub = `${r.live ? (apiDown ? "Avanza caída" : "sin bus en vivo") : "tranvía · sin dato en vivo"} · horario ${fmtClock(schedNext)}`;
    } else { $("eta-value").textContent = "—"; sub = serviceChip(r).replace(/<[^>]+>/g, ""); }
    $("eta-sub").textContent = sub;
    this.renderWait();

    // Tiempo estimado de trayecto (subida -> bajada)
    const ts = $("trip-sum");
    ts.hidden = false;
    // Sin destino: buscador «¿A dónde vas?» (caja aparte del resumen, que se repinta, para no perder lo escrito).
    $("to-search").hidden = this.dest != null || !!this.to || !this.canPickGo();
    const pv = this.dest == null && this.destProv && this.toPlan?.mine ? this.toPlan.mine : null;
    if (pv) { // bajas en una parada provisional del desvío: tiempos del planificador (ya cuentan el rodeo)
      const l = pv.legs[0], walkEnd = walkSec(pv.endWalk ?? 0), arrive = wait != null ? nowSec + wait + l.ride + walkEnd : null;
      ts.innerHTML = `<div class="jr-row"><span class="jr-main"><span class="tag">DÓNDE BAJAS</span><b>${esc(this.destProv.name)}</b>
          <span class="meta">Parada provisional del desvío · ${l.n} parada${l.n > 1 ? "s" : ""} · ≈ ${Math.max(1, Math.round(l.ride / 60))} min en ${vehicle(r)}${walkEnd ? ` + ${walkMin(pv.endWalk)} a pie` : ""}</span></span>
        <span class="jr-arr"><b>${arrive != null ? `~${fmtClock(arrive)}` : "—"}</b><small>${walkEnd ? "en tu destino" : "llegada"}</small></span></div>`;
    } else if (this.dest == null) ts.innerHTML = `<p class="jr-hint">¿Dónde bajas? Escribe a dónde vas, toca una parada del recorrido o un punto del mapa y «Quiero ir aquí».</p>`;
    else {
      const f = pollNext?.calibrated && !pollNext.atHead ? pollNext.f : 1;
      const ride = (d.offsets[this.dest] - d.offsets[u]) * f, stops = this.dest - u, destId = d.stops[this.dest];
      const t = this.toPlan, walkEnd = t && !t.second && t.endWalk != null ? walkSec(t.endWalk) : 0;
      const arrive = onBoard ? nowSec + Math.max(0, d.offsets[this.dest] - posT) + walkEnd : wait != null ? nowSec + wait + ride + walkEnd : null;
      ts.innerHTML = `<div class="jr-row jr-tap" data-locate="dest" role="button" tabindex="0" aria-label="Ver en el mapa dónde bajas">
        <span class="jr-main"><span class="tag">DÓNDE BAJAS</span><b>${esc(net.stops[destId].name)}</b>
          <span class="meta">${posteLabel(net, destId)} · ${stops} parada${stops > 1 ? "s" : ""} · ≈ ${Math.max(1, Math.round(ride / 60))} min en ${vehicle(r)}${walkEnd ? ` + ${walkMin(t.endWalk)} a pie` : ""}${f !== 1 ? ` · ritmo ×${f.toFixed(2)}` : ""}</span></span>
        <span class="jr-arr"><b>${arrive != null ? `~${fmtClock(arrive)}` : "—"}</b><small>${walkEnd ? "en tu destino" : "llegada"}</small></span></div>`;
    }

    const sig = signals[0];
    $("signal-note").hidden = !sig;
    if (sig) {
      const diff = liveNext !== Infinity ? Math.round((now + liveNext * 1000 - sig.at) / 60000) : 0;
      $("signal-note").innerHTML = `<b>Señal de usuario:</b> alguien subió en ${esc(net.stops[d.stops[sig.k]].name)} → aquí hacia las ${fmtClock(secOfDay(new Date(sig.at)))}` +
        (diff ? ` · ${Math.abs(diff)} min ${diff > 0 ? "antes" : "después"} de lo que marca Avanza` : "");
    }

    this.renderStats(nowSec, type, pollNext && !nextFromScan ? pollNext.raw : null);
    // Ya en el bus, «próxima hora en tu parada» no aporta nada (nada viene hacia ella): se oculta.
    document.querySelector(".stats-part").style.display = onBoard ? "none" : "";
    setFoot(feedLabel(net, r), `${this.poll_?.U?.ok ? `poste actualizado hace ${Math.round((now - this.poll_.at) / 1000)} s` : r.live ? "sin datos de Avanza" : "Tranvía: sólo horario"}`);
    this.renderExtra();
  },

  // ---------- Tu parada en datos: cuándo pasa de verdad y si fiarse de Avanza ----------
  // Arriba, la conclusión en frases (lo que sirve para decidir); debajo, las nubes de puntos que la sostienen.
  renderStats(nowSec, type, cur) {
    const o = this.obs, r = this.route, days = { L: "laborables", S: "sábados", D: "domingos" }[type];
    // Se repinta cada 30 s o si cambia lo que anuncia Avanza (el resto del panel se refresca cada segundo).
    const key = [this.board, Math.floor(nowSec / 30), cur, o?.passes.length, o?.punct.poste.length];
    if (String(this.statsKey) === String(key)) return; this.statsKey = key;
    if (!r.live || !o) { $("stats-verdict").innerHTML = ""; $("punct-chart").innerHTML = ""; $("punct-note").textContent = r.live ? "" : "El tranvía no da tiempos en vivo: no hay puntualidad que medir."; return; }
    const dayIdx = [...new Set(o.passes.map((p) => p[1]))].sort();
    const seen = o.passes.map(([sec, dd]) => ({ sec, k: dayIdx.indexOf(dd) }));
    this.seen_ = seen;
    // Pasos de otros días en la próxima hora, agrupados (±3 min): «pasó hacia 13:22 (3 días)».
    const win = seen.filter((p) => p.sec >= nowSec - 120 && p.sec <= nowSec + 3600).sort((a, b) => a.sec - b.sec), groups = [];
    for (const p of win) { const g = groups[groups.length - 1]; if (g && p.sec - g[g.length - 1].sec <= 180) g.push(p); else groups.push([p]); }
    const top = groups.map((g) => ({ sec: g[Math.floor(g.length / 2)].sec, n: new Set(g.map((p) => p.k)).size })).sort((a, b) => b.n - a.n || a.sec - b.sec).slice(0, 3).sort((a, b) => a.sec - b.sec);
    const real = !dayIdx.length ? `Aún no hemos visto pasar el ${vehicle(r)} por aquí ningún día de ${days}.`
      : top.length ? `Otros ${days} pasó hacia ${top.map((t) => `<b>${fmtClock(t.sec)}</b>${t.n > 1 ? ` (${t.n} días)` : ""}`).join(", ")}.`
      : `En esta hora no lo hemos visto pasar otros ${days} (${dayIdx.length} día${dayIdx.length > 1 ? "s" : ""} con datos).`;
    // Puntualidad: del propio poste si hay bastantes casos; si no, de toda la línea.
    const own = o.punct.poste.length >= 12, pts = own ? o.punct.poste : o.punct.line;
    let trust = "";
    if (pts.length >= 8) {
      const q = (a, f) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(f * s.length))]; };
      const errs = pts.map((p) => p[1]), hit = Math.round((100 * errs.filter((e) => Math.abs(e) <= 1).length) / errs.length), med = q(errs, 0.5);
      trust = `Avanza ${own ? "aquí" : `en la ${esc(r.short)}`} acierta (±1 min) el <b>${hit} %</b>${Math.abs(med) >= 1 ? `; de normal el ${vehicle(r)} llega <b>${Math.abs(Math.round(med))} min ${med > 0 ? "más tarde" : "antes"}</b> de lo anunciado` : ""}.`;
      const near = cur != null ? pts.filter((p) => Math.abs(p[0] - cur) <= Math.max(1, cur * 0.2)) : [];
      if (near.length >= 5) {
        const t = near.map((p) => p[0] + p[1]), a = Math.max(0, Math.round(q(t, 0.25))), b = Math.max(a, Math.round(q(t, 0.75)));
        trust += ` Ahora dice <b>${cur} min</b>: cuenta con <b>${a === b ? a : `${a}–${b}`} min</b>.`;
      }
    } else trust = `Aún hay pocos datos para saber si Avanza acierta aquí.`;
    $("stats-verdict").innerHTML = `<p>${real}</p><p>${trust}</p>`;
    renderPunct($("punct-chart"), pts, cur);
    $("punct-note").textContent = pts.length
      ? `${pts.length} avisos de Avanza comparados con cuándo pasó el ${vehicle(r)}${own ? " en este poste" : ` en toda la línea ${r.short} (aquí aún hay pocos)`}. Verde: acertó (±1 min).`
      : "";
  },

  onStopsClick(e) {
    const j = e.target.closest("[data-jump]");
    if (j) { const [rid, di, idx] = j.dataset.jump.split("|"); return go("route", { routeId: rid, dirIdx: +di, board: +idx, keepView: true }); }
    const act = e.target.closest("[data-act]");
    if (act) {
      const i = +act.dataset.i;
      if (act.dataset.act === "board") this.setBoard(i);
      if (act.dataset.act === "dest") this.setDest(i);
      if (act.dataset.act === "nodest") this.setDest(null);
      return;
    }
    const row = e.target.closest(".row"); if (!row) return;
    const i = +row.dataset.i;
    // En el bus: tocar una parada por delante la marca como bajada (otra vez, la quita). Subir en otra no tiene sentido.
    if (this.onBoardHere()) { if (i > this.board) this.setDest(i === this.dest ? null : i); }
    else if (trip.ride) return;
    else if (this.board == null) this.setBoard(i); // la primera parada tocada es la subida
    else { this.open = this.open === i ? null : i; this.frame(); }
  },
  // Subo / Bajo aquí también desde el mapa
  onFeature(f) {
    if (f.layer.id !== "stops") return false;
    const i = f.properties.i, d = this.dir(), s = app.net.stops[d.stops[i]];
    if (this.onBoardHere()) { if (i > this.board) this.setDest(i); return true; }
    if (trip.ride) return true;
    if (this.board == null) { this.setBoard(i); return true; }
    showPopup(app.map, s.p, `<b>${esc(s.name)}</b><span>${posteLabel(app.net, d.stops[i])}</span>
      <div class="pop-actions"><button data-pop="board">Subo aquí</button>${i > this.board ? `<button data-pop="dest" class="red">Bajo aquí</button>` : ""}</div>`,
      (a) => (a === "board" ? this.setBoard(i) : this.setDest(i)));
    return true;
  },

  // ---------- «Quiero ir aquí»: destino final desde tu parada ----------
  // Con un destino, la línea propone dónde bajarte (y el transbordo si hace falta), dibuja el tramo a pie y sugiere
  // alternativas desde tu poste (otras líneas que te dejan antes, con o sin transbordo).
  // También yendo ya en el bus: el destino fija dónde bajas.
  canPickGo() { return this.board != null && (!trip.ride || this.rideHere()); },
  pickGo(k) {
    this.to = { p: k.p, label: placeLabel(app.net, k.p) };
    this.dest = null;
    this.computeTo();
    if (this.onBoardHere()) { setBoardedDest(this.dest != null ? this.dir().stops[this.dest] : null); if (this.rideHere()) trip.ride.dest = this.dest; }
    Object.assign(app.params, { dest: this.dest, to: this.to });
    syncUrl();
    this.redraw();
    this.fitTo();
  },
  computeTo() {
    this.toPlan = null;
    if (!this.to || this.board == null) return;
    const net = app.net, r = this.route, d = this.dir(), from = net.stops[d.stops[this.board]].p;
    const opts = plan(net, from, this.to.p).options;
    const mine = opts.find((o) => { const l = o.legs[0]; return l.route === r && l.dirIdx === this.dirIdx && (l.toIdx == null || l.toIdx > this.board); }) || null;
    let dest = null, endWalk = null;
    this.destProv = null; // bajada en una parada provisional del desvío (no está en el recorrido de siempre)
    if (mine) { const l = mine.legs[0]; dest = l.toIdx; endWalk = mine.endWalk; if (dest == null) this.destProv = stopInfo(net, l.toId); }
    else { // el planificador prefiere otras líneas: aun así, la parada de esta línea más cercana al destino (con servicio)
      let bd = Infinity; const cut = this.cutStops();
      for (let j = this.board + 1; j < d.stops.length; j++) { if (cut[j]) continue; const x = haversine(net.stops[d.stops[j]].p, this.to.p); if (x < bd) { bd = x; dest = j; } }
      if (bd > 900) dest = null; else endWalk = bd;
    }
    this.dest = dest;
    this.toPlan = { opts, mine, second: mine?.legs[1] || null, endWalk, direct: haversine(from, this.to.p) };
  },
  fitTo() {
    const net = app.net, d = this.dir(), pts = [net.stops[d.stops[this.board]].p, this.to.p];
    if (this.dest != null) pts.push(net.stops[d.stops[this.dest]].p);
    const lons = pts.map((p) => p[0]), lats = pts.map((p) => p[1]);
    fitTo([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { duration: 900, maxZoom: 16 });
  },
  drawTo() {
    const net = app.net, t = this.toPlan, d = this.dir(), box = $("to-box");
    setMarker(app.map, "B", this.to?.p || null, { className: "pin-ab b", text: "B" });
    box.hidden = !this.to || this.board == null;
    if (box.hidden || !t) { setData(app.map, "plan"); return; }
    // Mapa: (transbordo) + tramo a pie hasta el destino.
    const feats = [];
    let last = this.dest != null ? net.stops[d.stops[this.dest]].p : this.destProv?.p || null;
    if (t.second) {
      const l = t.second, d2 = l.route.dirs[l.dirIdx];
      feats.push(line([last, stopInfo(net, l.fromId).p], { kind: "walk" }));
      feats.push(line(legPath(l.seq, l.from, l.to, d2.real), { kind: "ride", color: l.route.color }));
      last = stopInfo(net, l.toId).p;
    }
    if (last) feats.push(line([last, this.to.p], { kind: "walk" }));
    setData(app.map, "plan", fc(feats));
    // Panel: cómo llegas con esta línea y alternativas desde tu poste.
    const r = this.route, boardId = d.stops[this.board];
    const destName = this.dest != null ? esc(net.stops[d.stops[this.dest]].name) : this.destProv ? `${esc(this.destProv.name)}</b> (parada provisional del desvío)<b>` : "";
    let how;
    if (t.second) {
      const l = t.second;
      how = `Bajas en <b>${destName}</b>, coges la ${badge(l.route, "xs")} hasta <b>${esc(stopInfo(net, l.toId).name)}</b> y andas ${walkMin(t.endWalk)} min · ≈ ${Math.round(t.mine.total / 60)} min en total`;
    } else if (this.dest != null || this.destProv) how = `Bajas en <b>${destName}</b> y andas ${walkMin(t.endWalk)} min (${Math.round(t.endWalk / 10) * 10} m)`;
    else how = `La ${esc(r.short)} no te acerca a ese punto desde aquí${this.onBoardHere() ? "" : ": mira las alternativas"}.`;
    const alts = this.onBoardHere() ? [] : t.opts.filter((o) => o !== t.mine).slice(0, 3);
    const best = t.mine?.total ?? t.opts[0]?.total ?? Infinity, walkBetter = walkSec(t.direct) <= best;
    const altRow = (o) => {
      const i = t.opts.indexOf(o), l0 = o.legs[0], off = l0.fromStop !== boardId;
      return `<button class="alt-row" data-alt="${i}"><span class="alt-legs">${o.legs.map((l, k) => `${k ? "<small>⇄</small>" : ""}${badge(l.route, "xs")}`).join("")}</span>
        <span class="alt-main"><b>≈ ${Math.round(o.total / 60)} min · llegas ~${fmtClock(o.arrive)}</b>
        <small>${o.legs.length > 1 ? "1 transbordo" : "directo"}${off ? ` · desde ${esc(stopInfo(net, l0.fromStop).name)} (${Math.round(l0.walk)} m)` : " · desde tu poste"}</small></span><span aria-hidden="true">›</span></button>`;
    };
    box.innerHTML = `<div class="to-head"><span class="od-dot dest">B</span><span class="to-main"><small>Vas a</small><b>${esc(this.to.label)}</b></span>
        <button class="link-btn" data-to="clear">Quitar</button></div>
      <p class="to-how">${walkBetter ? `<b>Te compensa ir andando: ≈ ${walkMin(t.direct)} min</b> (${Math.round(t.direct * 1.3 / 10) * 10} m). ` : ""}${how}${!walkBetter && t.direct < 1200 ? ` · o andando ≈ ${walkMin(t.direct)} min` : ""}</p>
      ${alts.length ? `<div class="block-title">Alternativas desde aquí</div>${alts.map(altRow).join("")}` : ""}`;
  },
  // Buscador de destino: paradas de esta línea por delante de la tuya, lugares populares, barrios y calles (OSM).
  bindToSearch() {
    const input = $("to-q"), box = $("to-res"); let t;
    const norm = (x) => String(x).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const paint = (items) => { this.toItems = items; box.innerHTML = items.map((x, i) => `<button class="res-item" data-ti="${i}"><b>${esc(x.title)}</b><span class="meta">${esc(x.sub)}</span></button>`).join(""); };
    input.oninput = () => {
      clearTimeout(t);
      const q = input.value.trim(), n = norm(q);
      if (q.length < 2) { box.innerHTML = ""; return; }
      const net = app.net, d = this.dir(), local = [];
      for (let j = (this.board ?? 0) + 1; j < d.stops.length && local.length < 3; j++) {
        const s = net.stops[d.stops[j]];
        if (norm(s.name).includes(n) || String(s.code) === q) local.push({ title: s.name, sub: `${posteLabel(net, d.stops[j])} · en esta línea, ${j - this.board} parada${j - this.board > 1 ? "s" : ""}`, stop: j });
      }
      for (const pl of [...PLACES, ...DISTRICTS]) if (local.length < 6 && norm(pl.name).includes(n)) local.push({ title: pl.name, sub: pl.icon ? "Destino popular" : "Barrio", p: pl.p });
      paint(local);
      if (q.length < 3) return;
      t = setTimeout(async () => {
        try {
          const geo = (await (await fetch(`/api/geocode?q=${encodeURIComponent(q)}`)).json()).slice(0, 5);
          if (input.value.trim() === q) paint([...local, ...geo.map((g) => ({ title: g.title, sub: g.sub || "Calle o lugar", p: g.p }))]);
        } catch {}
      }, 350);
    };
    input.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); box.querySelector("[data-ti]")?.click(); } };
    box.onclick = (e) => {
      const b = e.target.closest("[data-ti]"); if (!b) return;
      const x = this.toItems[+b.dataset.ti];
      input.value = ""; box.innerHTML = ""; input.blur();
      if (x.stop != null) return this.setDest(x.stop);
      this.pickGo({ p: x.p });
      if (this.to) { this.to.label = x.title; Object.assign(app.params, { to: this.to }); syncUrl(); this.redraw(); }
    };
  },
  onToClick(e) {
    if (e.target.closest("[data-to=clear]")) {
      this.to = null; this.toPlan = null;
      Object.assign(app.params, { to: null });
      syncUrl(); this.redraw(); return;
    }
    const a = e.target.closest("[data-alt]");
    if (!a) return;
    const o = this.toPlan.opts[+a.dataset.alt], l = o.legs[0];
    go("route", { routeId: l.route.id, dirIdx: l.dirIdx, board: l.fromIdx, dest: l.toIdx, to: this.to });
  },

  // ---------- «Estoy esperando» y «He subido» ----------
  // Sólo se repinta al cambiar de estado (para no cerrar el desplegable del aviso). La cuenta atrás es el tiempo grande.
  renderWait() {
    const el = $("wait-box"), r = this.route, on = isWaiting(r.id, this.dirIdx, this.board), w = wait.cur;
    const lb = lastBoarded(), here = lb && lb.routeId === r.id && lb.dir === this.dir().dir && lb.stopId === this.dir().stops[this.board];
    const key = [r.live, on, w?.push, w?.alertMin, app.social, !!trip.ride, w && !on ? w.routeId : "", here ? lb.id : "", here && canUndo(lb)].join("|");
    if (el.dataset.key !== key) {
      el.dataset.key = key;
      const pushMsg = !on ? "" : { on: "Te avisaremos con una notificación aunque cambies de app.", denied: "Notificaciones bloqueadas: sólo te avisaremos con la app abierta. Actívalas en los ajustes del navegador para este sitio.",
        unsupported: "Este navegador no permite notificaciones aquí (en iPhone, añade la web a la pantalla de inicio). Te avisaremos con la app abierta.",
        error: "No se pudieron activar las notificaciones.", off: "Activando notificaciones…" }[w.push] || "";
      // «He subido» → gris «Subido ✓» (viaje empezado). Otro toque = «Entrada incorrecta»: se borra y vuelve a rojo.
      const boardBtn = !app.social ? "" : here
        ? (canUndo(lb) ? `<button class="board done" data-w="undo" aria-pressed="true">Subido ✓<small>¿error? toca para deshacer</small></button>` : `<button class="board done" disabled>Subido ✓</button>`)
        : trip.ride ? "" : `<button class="board" data-w="boarded" aria-pressed="false">He subido</button>`;
      if (here) { el.innerHTML = `<div class="wait-row">${boardBtn}<button class="ghost-btn" data-w="off">Ya he bajado</button></div>`; return; }
      el.innerHTML = !r.live ? boardBtn && `<div class="wait-row">${boardBtn}</div>` : on
        ? `<div class="wait-on"><div class="wait-head"><span class="live-dot"></span><b>Esperando</b><span class="meta">· la cuenta atrás te sigue en las demás pantallas</span></div>
            <label class="wait-alert">Avisarme cuando falten <select id="wait-alert">${ALERTS.map((m) => `<option value="${m}" ${m === w.alertMin ? "selected" : ""}>${m} min</option>`).join("")}</select></label>
            <span class="meta ${w.push === "on" ? "" : "warn"}">${pushMsg}${w.push === "error" ? ` <button class="link-btn" data-w="retry">Reintentar</button>` : ""}</span>
            <div class="wait-row">${boardBtn}<button class="ghost-btn" data-w="stop">Ya no espero</button></div></div>`
        : `<div class="wait-row"><button class="board alt" data-w="start">⏱ Esperar y avisarme</button>${boardBtn}</div>
           ${w ? `<span class="meta">Ahora esperas la ${esc(w.line)} en ${esc(w.stopName)}; empezar aquí la sustituye.</span>` : ""}`;
    }
  },
  async onWaitClick(e) {
    const b = e.target.closest("[data-w]"); if (!b) return;
    const r = this.route, d = this.dir(), a = b.dataset.w;
    try {
      if (a === "start") {
        const st = await startWait(app.net, r, this.dirIdx, this.board);
        toast(st === "on" ? "Te avisaremos cuando llegue" : "Esperando: te avisaremos con la app abierta");
      }
      if (a === "stop") stopWait();
      if (a === "retry") retryPush();
      if (a === "boarded") await this.onBoarded();
      if (a === "off") { finishBoarded(); if (trip.ride) { await endRide(); this.renderTop(); } toast("Viaje terminado"); }
      if (a === "undo") {
        await undoBoarded();
        if (trip.ride) { await endRide(); this.renderTop(); }
        toast("Entrada incorrecta: subida borrada");
      }
    } catch (err) { toast(err.message); }
    this.frame();
  },
  // Un toque: se guarda la subida (y lo que marcaba Avanza). Si las funciones extra están activas y estás en la
  // parada, además arranca el viaje verificado por GPS de siempre.
  async onBoarded() {
    const r = this.route, d = this.dir(), u = this.board, stopId = d.stops[u];
    const res = await boarded({ route: r, dir: d, stopId, destStopId: this.dest != null ? d.stops[this.dest] : null, gps: trip.gps, waitedSince: wait.cur?.stopId === stopId ? wait.cur.since : null, first: this.firstSeen?.u === u ? this.firstSeen : null });
    if (trip.unlocked && trip.gps) { try { await checkIn(r, d, u); await board(r, d, this.dest); this.renderTop(); } catch { /* lejos de la parada: queda sólo la subida */ } }
    const m = res.avanzaMin;
    toast(m == null ? "Subida anotada, ¡gracias!" : m <= 1 ? "Subida anotada · Avanza acertó" : `Subida anotada · Avanza aún marcaba ${m} min`);
  },

  // ---------- Funciones sociales ----------
  renderExtra() {
    const el = $("extra"), r = this.route, d = this.dir(), net = app.net;
    if (!app.social) { el.innerHTML = ""; return; }
    if (trip.ride) {
      const rd = trip.ride, mine = rd.route === r.id && rd.dir === d.dir;
      // La bajada que ves en esta línea (marcada aquí o propuesta por «Quiero ir aquí») manda sobre la guardada en el viaje.
      if (mine && this.dest != null && rd.dest !== this.dest) rd.dest = this.dest;
      const destId = rd.dest != null ? net.byId[rd.route].dirs.find((x) => x.dir === rd.dir).stops[rd.dest] : null;
      el.innerHTML = `<div class="extra-box ride"><div class="ride-head"><span class="live-dot"></span><b>En ruta${mine ? "" : ` · línea ${esc(net.byId[rd.route].short)}`}</b>
        <span class="badge-status ${rd.status}">${rd.status === "confirmed" ? "Verificado ✓" : "Validando con tu GPS…"}</span></div>
        <span class="meta">${destId ? `Bajas en <b>${esc(net.stops[destId].name)}</b>. Te avisaremos al llegar.` : "Marca en el recorrido o en el mapa dónde te bajas (opcional)."}</span>
        <button class="board" data-x="end">Me he bajado</button></div>`;
      return;
    }
    // «He subido» está junto al tiempo de llegada; aquí sólo se ofrece verificarlo con la ubicación.
    if (!trip.unlocked) {
      el.innerHTML = this.board == null ? "" : `<div class="extra-wall"><div><b>Verifica tus subidas</b><span class="meta">Con tu ubicación comprobamos que subes de verdad y seguimos el bus contigo. Anónimo.</span></div><button class="cta small" data-x="wall">Ver</button></div>`;
      return;
    }
    el.innerHTML = trip.gps ? "" : `<div class="extra-box"><span class="meta">${trip.gpsError || "Buscando tu ubicación…"} Sin ubicación tus subidas cuentan como no verificadas.</span>
      <button class="ghost-btn" data-x="gps">Reintentar ubicación</button></div>`;
  },
  async onExtraClick(e) {
    const b = e.target.closest("[data-x]"); if (!b) return;
    const r = this.route, d = this.dir();
    try {
      if (b.dataset.x === "wall") $("extra-dlg").showModal();
      if (b.dataset.x === "gps") await startGps();
      if (b.dataset.x === "checkin") { this.setBoard(+b.dataset.i); await checkIn(r, d, +b.dataset.i); toast("Anotado: estás en la parada"); }
      if (b.dataset.x === "board") { await board(r, d, this.dest); toast(`Buen viaje. Validamos con tu GPS que vas en el ${vehicle(r)}`); this.renderTop(); }
      if (b.dataset.x === "cancel") cancelCheckin();
      if (b.dataset.x === "end") { const res = await endRide(); toast(res?.status === "confirmed" ? "¡Gracias! Tu viaje ayuda a predecir el bus" : "Viaje no verificado: no se ha guardado"); this.renderTop(); }
    } catch (err) { toast(err.message); }
    this.frame();
  },
  leave() { clearTimeout(this.timer); this.fails = 0; setMarker(app.map, "B", null); },
};
