// Ubicar parada: por distancia (GPS o punto del mapa), por número de poste / nombre, o por ruta.
import { app, $, esc, go, fly, placeLabel, simpleTop, locate, myPos, badge, posteLabel, arrivals, cooled, setPick, serviceChip, syncUrl, findRoute } from "../app.js";
import { ic } from "../icons.js";
import { stopsNear, routesNear, nearestStop, dayType, secOfDay } from "../network.js";
import { setPostes, setLine, setData, animateArrows } from "../map.js";
import { lineList } from "./explore.js";
import { biziNear, biziClass, biziPopup } from "../bizi.js";
import { scheduledPasses, firstPass, fmtWhen } from "../prediction.js";

const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Filas "línea → destino · tiempos" de un poste. rows = respuesta de Avanza (todas las líneas del poste).
export function lineTimes(net, stopId, rows) {
  const type = dayType(), now = secOfDay();
  return net.byStop[stopId].map(({ route, dirIdx, idx }) => {
    const d = route.dirs[dirIdx];
    const live = (rows || []).filter((r) => r.line === route.short.toUpperCase()).map((r) => r.min).filter((m) => m !== null).sort((a, b) => a - b);
    let t;
    // Siempre en minutos que faltan, como el número grande de la línea. Si tras el próximo no hay más hoy: «fin de servicio».
    const later = scheduledPasses(d, type, idx, now, 6 * 3600);
    const end = `<small class="lt-end">fin de servicio</small>`;
    if (live.length) {
      t = `<span class="lt-now">${live.slice(0, 2).map((m) => `<b class="live">${fmtMin(m)}</b>`).join(" · ")}</span>`;
      if (live.length === 1 && !later.some((x) => x > now + live[0] * 60 + 300)) t += end;
      // Puntualidad observada: si de media llega ≥ 2 min distinto de lo que dice Avanza, se indica.
      const a = (rows || []).find((r) => r.line === route.short.toUpperCase() && r.min === live[0])?.adj;
      if (a && Math.abs(a.real - live[0]) >= 2) t += ` <small class="adj" title="Media de ${a.n} pasos observados (${a.scope})">real ~${a.real}'</small>`;
    }
    else {
      const next = later.slice(0, 2);
      if (next.length) t = `<span class="sched">${next.map((x) => fmtMin(Math.round((x - now) / 60))).join(" · ")}</span>${next.length === 1 ? end : ""}`;
      else {
        // Sin pasos en las próximas 2 h: se dice cuándo vuelve, si el horario lo sabe.
        const first = firstPass(d, idx);
        t = `<span class="sched">sin servicio</span>${first != null ? ` <small class="adj">desde ${fmtWhen(first)}</small>` : ""}`;
      }
    }
    return { route, dirIdx, idx, html: `<div class="lt-row" data-route="${route.id}" data-dir="${dirIdx}" data-idx="${idx}">${badge(route)}<span class="lt-dest">→ ${esc(d.headsign)}${idx === 0 ? ` <em class="lt-tag">inicio de línea</em>` : idx === d.stops.length - 1 ? ` <em class="lt-tag end">fin de línea</em>` : ""}</span><span class="lt-time">${t}</span></div>` };
  });
}

// Minutos que faltan, en corto: «llegando», «7 min», «1 h 05».
export const fmtMin = (m) => (m <= 0 ? "llegando" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`);

// Próximo paso de cada línea de un poste, en corto (para tarjetas de favoritos y "cerca de mí").
export function nextByLine(net, stopId, rows) {
  const type = dayType(), now = secOfDay();
  return net.byStop[stopId].map(({ route, dirIdx, idx }) => {
    const live = (rows || []).filter((r) => r.line === route.short.toUpperCase()).map((r) => r.min).filter((m) => m !== null).sort((a, b) => a - b);
    if (live.length) return { route, dirIdx, idx, txt: fmtMin(live[0]), live: true };
    const next = scheduledPasses(route.dirs[dirIdx], type, idx, now, 6 * 3600)[0];
    return { route, dirIdx, idx, txt: next != null ? fmtMin(Math.round((next - now) / 60)) : "—", live: false };
  });
}

export default {
  name: "find",
  snap: "half",
  enter(params) {
    simpleTop("Ubicar parada", "Localizador");
    this.tab = params.tab || "dist";
    $("sheet-body").innerHTML = `
      <div class="tabs" role="tablist">
        <button data-tab="dist">Por distancia</button><button data-tab="code">Por código</button><button data-tab="route">Por ruta</button>
      </div>
      <div id="find-body"></div>`;
    $("sheet-body").querySelector(".tabs").onclick = (e) => { const b = e.target.closest("[data-tab]"); if (b) { this.tab = b.dataset.tab; app.params.tab = this.tab; this.render(); } };
    this.render();
  },
  render() {
    for (const b of document.querySelectorAll(".tabs button")) b.classList.toggle("on", b.dataset.tab === this.tab);
    setPostes(app.map, []);
    this.showLine(null);
    $("find-body").onclick = null;
    ({ dist: () => this.renderDist(), code: () => this.renderCode(), route: () => this.renderRoute() })[this.tab]();
  },

  // ---- Por distancia ----
  async renderDist() {
    const el = $("find-body"), p = app.params.point || myPos();
    if (!p) {
      el.innerHTML = `<div class="empty"><p>Usa tu ubicación o toca el mapa para ver los postes cercanos.</p><button class="cta" id="find-gps">Usar mi ubicación</button></div>`;
      $("find-gps").onclick = async () => { if (await locate()) this.render(); };
      return;
    }
    const net = app.net, where = app.params.point ? "del punto elegido" : "de ti";
    // Filtro por línea: "el poste más cercano de la 35" (uno por sentido, aunque esté a más de 600 m).
    const line = app.params.line ? findRoute(net, app.params.line) : null;
    const lines = routesNear(net, p, 600);
    const near = line
      ? line.dirs.map((d, dirIdx) => { const s = nearestStop(net, d, p); return { id: s.id, d: s.d, only: { route: line, dirIdx } }; })
      : stopsNear(net, p, 600, 10);
    // «¿A dónde vas?» va arriba y una sola vez: no depende de un poste; desde aquí el planificador elige el poste que te conviene.
    el.innerHTML = `<button class="cta small wide near-plan" id="near-plan">¿A dónde vas? Busca el mejor poste</button>
      <div class="line-filter" role="group" aria-label="Filtrar por línea">
        <button class="fchip ${line ? "" : "on"}" data-line="">Todas</button>
        ${(line && !lines.some((x) => x.route === line) ? [{ route: line }, ...lines] : lines).slice(0, 14).map((x) => `<button class="fchip ${x.route === line ? "on" : ""}" data-line="${esc(x.route.short)}">${badge(x.route, "xs")}</button>`).join("")}
      </div>
      <div class="list-head"><span class="meta">${line ? `Poste más cercano de la ${esc(line.short)} ${where}, en cada sentido` : `${near.length} postes a menos de 600 m ${where}`}</span>
      <button class="pill cool" id="find-refresh" data-cool="10">${ic("refresh", 16)} Actualizar</button></div>
      <div id="near-postes">${near.map((s) => this.card(s, null)).join("") || `<p class="meta">No hay paradas cerca. Prueba otro punto.</p>`}</div>
      <div id="near-bizi"></div>`;
    biziNear(p).then((list) => {
      const el = $("near-bizi");
      if (!el || !list.length) return;
      el.innerHTML = `<div class="block-title">Bizi cerca</div>` + list.map((s, i) => `<button class="bizi-row" data-bz="${i}"><span class="bz-ico ${biziClass(s)}">${s.on ? s.bikes : "×"}</span>
        <span class="rr-main"><b>${esc(s.name)}</b><span class="meta">${Math.round(s.d)} m · ${s.on ? `${s.bikes} bicis · ${s.docks} anclajes libres` : "fuera de servicio"}</span></span></button>`).join("");
      // Como en «Cómo llegar a…»: tocar una estación la muestra en el mapa con sus bicis y anclajes.
      el.onclick = (e) => { const b = e.target.closest("[data-bz]"); if (!b) return; const s = list[+b.dataset.bz]; fly({ center: s.p, zoom: 16.5 }); biziPopup(s); };
    });
    el.querySelector(".line-filter").onclick = (e) => {
      const b = e.target.closest("[data-line]");
      if (!b) return;
      app.params.line = b.dataset.line || null;
      syncUrl();
      this.render();
    };
    setPostes(app.map, near.map((s, i) => ({ id: s.id, p: net.stops[s.id].p, label: net.stops[s.id].tram ? net.stops[s.id].name : String(net.stops[s.id].code), sel: i === 0 })));
    // Línea filtrada: resaltada como en su vista (gruesa, el sentido más cercano delante) y con las flechas de sentido.
    this.showLine(line, line ? near.reduce((a, b) => (b.d < a.d ? b : a)).only.dirIdx : 0);
    if (!this._fitted) { fly({ center: p, zoom: 16, pitch: app.flat ? 0 : 50 }); this._fitted = true; }
    cooled($("find-refresh"), () => this.loadTimes(near));
    $("near-postes").onclick = (e) => this.onListClick(e);
    $("near-plan").onclick = () => go("plan", { origin: { p, label: app.params.point ? placeLabel(net, p) : "Mi ubicación" } });
    this.loadTimes(near);
  },
  showLine(route, dirIdx = 0) {
    if (!route) { setData(app.map, "sel"); animateArrows(app.map, null); return; }
    const geoms = route.dirs.map((x) => (app.flat ? x.flat : x.real));
    setLine(app.map, route, geoms, dirIdx);
    animateArrows(app.map, route, route.dirs[dirIdx], geoms[dirIdx]);
  },
  card(s, rows) {
    const st = app.net.stops[s.id];
    return `<div class="poste-card" data-id="${s.id}">
      <div class="pc-head"><span class="pc-title"><strong>${esc(st.name)}</strong><span class="meta">${posteLabel(app.net, s.id)} · ${Math.round(s.d)} m</span></span>
        <button class="go-dest" aria-label="Ver detalles del poste">Detalles ›</button></div>
      ${lineTimes(app.net, s.id, rows).filter((x) => !s.only || (x.route === s.only.route && x.dirIdx === s.only.dirIdx)).map((x) => x.html).join("")}</div>`;
  },
  async loadTimes(near) {
    // Tiempos en vivo de los 6 postes más cercanos (una petición por poste devuelve todas sus líneas).
    await Promise.all(near.slice(0, 6).map(async (s) => {
      const st = app.net.stops[s.id];
      if (st.tram) return;
      const r = await arrivals(st.code);
      for (const el of document.querySelectorAll(`.poste-card[data-id="${s.id}"]`)) if (app.view === this) el.outerHTML = this.card(s, r.rows);
    }));
  },
  onListClick(e) {
    // «Detalles» y la cabecera de la tarjeta abren el poste (allí está «¿A dónde vas?» para salir desde él).
    const row = e.target.closest(".lt-row");
    if (row) return go("route", { routeId: row.dataset.route, dirIdx: +row.dataset.dir, board: +row.dataset.idx });
    const card = e.target.closest(".poste-card");
    if (card) go("poste", { id: card.dataset.id });
  },

  // ---- Por código o nombre ----
  renderCode() {
    $("find-body").innerHTML = `<label class="field"><span class="label">Número de poste (está en la marquesina) o nombre de la parada</span>
      <input id="code-in" inputmode="search" autocomplete="off" placeholder="Ej. 606 o Plaza España" value="${esc(app.params.q || "")}"></label>
      <div id="code-res"></div>`;
    const input = $("code-in");
    const run = () => {
      const q = input.value.trim(); app.params.q = q;
      const net = app.net;
      let ids = [];
      if (/^\d+$/.test(q)) ids = Object.keys(net.byCode).filter((c) => c.startsWith(q)).sort((a, b) => a.length - b.length || a - b).slice(0, 15).map((c) => net.byCode[c]);
      else if (q.length >= 3) { const n = norm(q); ids = Object.keys(net.byStop).filter((id) => norm(net.stops[id].name).includes(n)).slice(0, 20); }
      $("code-res").innerHTML = ids.map((id) => `<button class="res-item" data-id="${id}"><b>${esc(net.stops[id].name)}</b><span class="meta">${posteLabel(net, id)} · ${net.byStop[id].map((x) => badge(x.route, "xs")).join("")}</span></button>`).join("")
        || (q ? `<p class="meta">Sin resultados.</p>` : "");
      setPostes(app.map, ids.map((id) => ({ id, p: net.stops[id].p, label: net.stops[id].tram ? net.stops[id].name : String(net.stops[id].code) })));
    };
    input.oninput = run;
    input.onkeydown = (e) => { if (e.key === "Enter") { const first = $("code-res").querySelector("[data-id]"); if (first) go("poste", { id: first.dataset.id }); } };
    $("code-res").onclick = (e) => { const b = e.target.closest("[data-id]"); if (b) go("poste", { id: b.dataset.id }); };
    run();
    setTimeout(() => input.focus(), 50);
  },

  // ---- Por ruta ----
  renderRoute() {
    lineList($("find-body"));
  },

  onMapClick(p) {
    if (this.tab !== "dist") return false;
    app.params.point = p; this._fitted = true;
    syncUrl();
    setPick(p);
    this.render();
    return true;
  },
  onFeature(f) {
    if (f.layer.id === "postes") { go("poste", { id: f.properties.id }); return true; }
    return false;
  },
  leave() { this._fitted = false; },
};
