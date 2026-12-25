// Indicar a dónde voy: origen (GPS, mapa o buscador) -> "Selecciona a dónde vas" -> opciones con hasta 1 transbordo.
import { app, $, esc, go, back, fly, fitTo, fitPoints, simpleTop, locate, badge, posteLabel, arrivals, snap } from "../app.js";
import { plan } from "../planner.js";
import { routesNear } from "../network.js";
import { setNetwork, setMarker, setData, fc, line, setPostes } from "../map.js";
import { fmtClock } from "../prediction.js";
import { PLACES, DISTRICTS } from "../places.js";
import { setPlaces, showLayers } from "../map.js";
import { showBizi, biziTrip, withBikeRoute, loadBizi, biziClass, biziState, BIZI, OK } from "../bizi.js";
import { setBizi } from "../map.js";
import { haversine } from "../geo.js";
import { loadAlterations, stopInfo, legPath, isProv } from "../alterations.js";

const WALK = 1.2, DETOUR = 1.3;
const walkMin = (d) => Math.max(1, Math.round((d * DETOUR) / WALK / 60));
const norm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
// Identificador estable de una opción de bus para la URL: sus líneas («35», «35-23» con transbordo).
// Chip de estación en la tarjeta de opción: nº, nombre y bicis (salida) o anclajes (llegada).
const bzChip = (s, need) => `<span class="bz-chip ${s[need] < OK ? "low" : ""}"><b>${s.num}</b> ${esc(s.name)} · <b>${s[need]}</b> ${need === "bikes" ? "bicis" : "anclajes"}</span>`;
const skippedNote = (k, need) => (k ? `<span class="meta bz-skip">La más cercana, Bizi ${k.s.num} (${Math.round(k.d / 10) * 10} m), tiene ahora ${k.why}: te llevamos a esta.</span>` : "");
const secNow = () => { const n = new Date(); return n.getHours() * 3600 + n.getMinutes() * 60 + n.getSeconds(); };
const viaOf = (o) => o.legs.map((l) => l.route.short.toLowerCase()).join("-");
// Estaciones Bizi junto a la ruta en bici (≤ 120 m del trazado), sin la de salida ni la de llegada, en el orden en
// que te las encuentras: ahí también puedes dejar la bici o cambiarla por otra.
const VIA_M = 120;
function viaStations(o) {
  const ride = o.route?.coords || [o.from.p, o.to.p], k = Math.cos((o.from.p[1] * Math.PI) / 180) * 111320;
  const xy = (p) => [p[0] * k, p[1] * 110540];
  const pts = ride.map(xy);
  const near = (s) => {
    const [px, py] = xy(s.p); let best = Infinity, at = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
      const d = Math.hypot(px - ax - t * dx, py - ay - t * dy);
      if (d < best) { best = d; at = i + t; }
    }
    return { d: best, at };
  };
  return biziState.stations.filter((s) => s.id !== o.from.id && s.id !== o.to.id)
    .map((s) => ({ s, ...near(s) })).filter((x) => x.d <= VIA_M).sort((a, b) => a.at - b.at).map((x) => x.s);
}
const viaChip = (s) => `<span class="bz-chip ${!s.on ? "off" : ""}"><b>${s.num}</b> ${esc(s.name)} · ${s.on ? `<b>${s.bikes}</b> bici${s.bikes === 1 ? "" : "s"} · <b>${s.docks}</b> anclaje${s.docks === 1 ? "" : "s"}` : "fuera de servicio"}</span>`;
// Muchas estaciones por el camino (trayectos largos): plegadas, para no alargar el itinerario en el móvil.
function viaHtml(via) {
  if (!via.length) return "";
  const txt = `Pasas junto a ${via.length === 1 ? "otra estación" : `${via.length} estaciones más`}: puedes dejar o cambiar la bici en ${via.length === 1 ? "ella" : "cualquiera"}.`;
  return via.length > 4
    ? `<details class="bz-via"><summary class="meta">${txt}</summary>${via.map(viaChip).join("")}</details>`
    : `<div class="bz-via"><span class="meta">${txt}</span>${via.map(viaChip).join("")}</div>`;
}
const fmtKm = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace(".", ",")} km`);

export default {
  name: "plan",
  snap: "half",
  enter(params) {
    simpleTop("Indicar a dónde voy", "Localizador");
    this.sel = params.sel ?? null;
    this.render();
  },
  get stage() { const p = app.params; return !p.origin ? "origin" : !p.dest ? "dest" : "results"; },

  // Lugares que se pueden elegir con un toque (lista y mapa) mientras se elige origen o destino.
  quickPlaces(which) {
    return `<div class="block-title">${which === "origin" ? "Salir de un lugar conocido" : "Destinos populares"}</div>
      <div class="places">${PLACES.map((x) => `<button class="place-chip" data-place="${x.id}"><span aria-hidden="true">${x.icon}</span><span class="pc-name">${esc(x.name)}</span></button>`).join("")}</div>
      <label class="field barrio"><select id="pl-barrio" aria-label="Ir a un barrio"><option value="">${which === "origin" ? "Salir de un barrio…" : "Ir a un barrio…"}</option>
        ${DISTRICTS.map((d, i) => `<option value="${i}">${esc(d.name)}</option>`).join("")}</select></label>
      <p class="meta">En el mapa también puedes tocar cualquier punto o uno de estos destinos (punto blanco y rojo).</p>`;
  },
  // Bizi no es un destino sino un medio de transporte: sus estaciones no se ofrecen para elegir origen o destino.
  showPickers(on) {
    showLayers(app.map, ["places", "place-labels"], on);
    showBizi(false);
    if (on) setPlaces(app.map, PLACES);
  },
  render() {
    const p = app.params, body = $("sheet-body");
    this.showPickers(this.stage !== "results");
    setMarker(app.map, "A", p.origin?.p, { className: "pin-ab", text: "A" });
    setMarker(app.map, "B", p.dest?.p, { className: "pin-ab b", text: "B" });
    setData(app.map, "plan");
    setPostes(app.map, []);
    const chip = (k, v) => `<button class="od-chip" data-edit="${k}"><span class="od-dot ${k}">${k === "origin" ? "A" : "B"}</span><span><small>${k === "origin" ? "Desde" : "Hasta"}</small><b>${esc(v.label)}</b></span><span class="od-edit">cambiar</span></button>`;
    if (this.stage === "origin") {
      setNetwork(app.map, app.net, null, true);
      body.innerHTML = `<h3 class="step-title">¿Desde dónde sales?</h3>
        <button class="cta" id="pl-gps">📍 Desde mi ubicación</button>
        ${this.searchBox("Busca una calle y número o una parada")}
        <p class="meta center">o toca el mapa para elegir el punto de partida</p>
        ${p.dest ? `<p class="meta">Destino ya elegido: <b>${esc(p.dest.label)}</b></p>` : ""}
        ${this.quickPlaces("origin")}`;
      $("pl-gps").onclick = async () => { const fix = await locate(); if (fix) this.set("origin", { p: fix.p, label: "Mi ubicación" }); };
    } else if (this.stage === "dest") {
      const near = routesNear(app.net, p.origin.p, 700);
      setNetwork(app.map, app.net, new Set(near.map((n) => n.route.id)), true);
      fly({ center: p.origin.p, zoom: 14.2, pitch: 0, bearing: 0 });
      body.innerHTML = `${chip("origin", p.origin)}
        <h3 class="step-title">Selecciona a dónde vas</h3>
        ${this.searchBox("Calle y número, lugar o parada de destino")}
        <p class="meta">Toca el mapa en tu destino. Resaltadas: las ${near.length} líneas que pasan cerca del origen
        ${near.slice(0, 12).map((n) => badge(n.route, "xs")).join("")}</p>
        ${this.quickPlaces("dest")}`;
    } else this.renderResults();
    body.onclick = (e) => this.onClick(e);
    const sel = $("pl-barrio");
    if (sel) sel.onchange = () => { const d = DISTRICTS[+sel.value]; if (d) this.set(this.stage, { p: d.p, label: `Barrio ${d.name}` }); };
    this.bindSearch();
  },

  searchBox(ph) {
    return `<label class="field search"><input id="pl-q" placeholder="${esc(ph)}" autocomplete="off"></label><div id="pl-res" class="res-list"></div>`;
  },
  bindSearch() {
    const input = $("pl-q"); if (!input) return;
    let t;
    input.oninput = () => {
      clearTimeout(t);
      const q = input.value.trim();
      if (q.length < 3) { $("pl-res").innerHTML = ""; return; }
      // Paradas locales al instante + calles/números (OSM) con un pequeño retardo.
      const n = norm(q), net = app.net;
      const stops = Object.keys(net.byStop).filter((id) => norm(net.stops[id].name).includes(n) || String(net.stops[id].code) === q).slice(0, 4)
        .map((id) => ({ title: net.stops[id].name, sub: posteLabel(net, id), p: net.stops[id].p, stop: true }));
      const draw = (geo) => {
        this.results = [...geo, ...stops];
        $("pl-res").innerHTML = this.results.map((r, i) => `<button class="res-item" data-res="${i}"><b>${r.stop ? "🚏 " : "📍 "}${esc(r.title)}</b><span class="meta">${esc(r.sub || "")}</span></button>`).join("") || `<p class="meta">Sin resultados</p>`;
      };
      draw([]);
      t = setTimeout(async () => {
        try { const geo = await (await fetch(`/api/geocode?q=${encodeURIComponent(q)}`)).json(); if (input.value.trim() === q) draw(geo); } catch { /* sin buscador externo */ }
      }, 350);
    };
  },

  // Cada paso (origen, destino, opción) es una entrada del historial: «atrás» vuelve al paso anterior.
  step(patch) { go("plan", { ...app.params, ...patch }); },
  set(which, val) { this.step({ [which]: val, sel: null, via: null, bz: null, sube: null, baja: null }); },

  renderResults() {
    const p = app.params, net = app.net;
    // Desvíos en vigor: si llegan (o se renuevan) después, se vuelve a calcular con ellos.
    loadAlterations(net).then((fresh) => { if (fresh && app.view === this && app.params === p) this.render(); });
    const res = plan(net, p.origin.p, p.dest.p);
    this.options = res.options;
    const dist = haversine(p.origin.p, p.dest.p);
    const lons = [p.origin.p[0], p.dest.p[0]], lats = [p.origin.p[1], p.dest.p[1]];
    fitTo([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { maxZoom: 16 });
    setNetwork(app.map, app.net, null, false);
    const chips = ["origin", "dest"].map((k) => `<button class="od-chip" data-edit="${k}"><span class="od-dot ${k}">${k === "origin" ? "A" : "B"}</span><span><small>${k === "origin" ? "Desde" : "Hasta"}</small><b>${esc(p[k].label)}</b></span><span class="od-edit">cambiar</span></button>`).join("");
    if (this.sel === "bizi") return this.renderBiziDetail(chips);
    // Opción de bus elegida por sus líneas (la URL); si ya no sale entre las mejores, se vuelve a la lista.
    if (p.via) { const i = this.options.findIndex((o) => viaOf(o) === p.via); this.sel = i >= 0 ? i : null; }
    if (this.sel != null && this.options[this.sel]) return this.renderDetail(chips);
    // Tres pestañas bajo «Cómo llegar»: Bus/Tranvía (por defecto), La más rápida (todo mezclado por tiempo) y Bizi.
    const tab = p.ver || "bus";
    const tabs = `<div class="tabs pl-tabs" role="tablist">${[["bus", "Bus / Tranvía"], ["rapida", "Más rápida"], ["bizi", "Bizi"]]
      .map(([k, t]) => `<button role="tab" data-ver="${k}" aria-selected="${k === tab}" class="${k === tab ? "on" : ""}">${t}</button>`).join("")}</div>`;
    const walkOnly = dist < 1500 ? this.walkCard(dist) : "";
    const none = `<p class="meta">No encontramos una combinación con ≤ 1 transbordo y paradas a menos de 750 m. Prueba a mover el origen o el destino.</p>`;
    const note = `<p class="meta">Estimación con frecuencias del horario y tiempos entre paradas del GTFS; el primer bus se confirma con Avanza al abrir la opción.</p>`;
    const head = `${chips}<h3 class="step-title">Cómo llegar</h3>${tabs}`;
    if (tab === "bus") {
      $("sheet-body").innerHTML = `${head}${this.options.map((o, i) => this.optCard(o, i)).join("") || none}${walkOnly}${note}`;
      if (this.options[0]) this.drawOption(this.options[0]);
      return;
    }
    $("sheet-body").innerHTML = `${head}<div id="pl-list"><p class="meta">${tab === "bizi" ? "Buscando estaciones Bizi…" : "Comparando bus, tranvía, Bizi y a pie…"}</p></div>`;
    this.loadBiziList(tab, dist, none, note);
  },

  walkCard(dist) { return `<div class="opt walk"><b>🚶 Andando ≈ ${walkMin(dist)} min</b><span class="meta">${Math.round(dist * DETOUR)} m aprox.</span></div>`; },
  optCard(o, i) {
    return `<div class="opt" data-opt="${i}" role="button" tabindex="0">
      <div class="opt-head"><b>≈ ${Math.round(o.total / 60)} min</b><span class="meta">llegas ~${fmtClock(o.arrive)} · ${o.legs.length > 1 ? "1 transbordo" : "directo"}</span></div>
      <div class="opt-legs">🚶 ${walkMin(o.legs[0].walk)}' ${o.legs.map((l, k) => `${k ? `<span class="xfer">⇄ ${walkMin(l.walk)}'</span>` : ""}<span class="leg">${badge(l.route, "xs")}<small>${l.n} par.</small></span>`).join(" ")} 🚶 ${walkMin(o.endWalk)}'</div>
      <div class="opt-foot"><button class="opt-go" data-opt="${i}">Iniciar →</button></div>
    </div>`;
  },
  biziCard(o) {
    return `<div class="opt bizi-opt" data-bizi role="button" tabindex="0">
      <div class="opt-head"><b>≈ ${Math.round(o.total / 60)} min</b><span class="meta">llegas ~${fmtClock(o.arrive)} · en Bizi</span></div>
      <div class="opt-legs">🚶 ${walkMin(o.walkA)}' <span class="leg">${badge(BIZI, "xs")}<small>${Math.round(o.ride / 60)}'</small></span> 🚶 ${walkMin(o.walkB)}'</div>
      <div class="bz-pair">${bzChip(o.from, "bikes")}<span aria-hidden="true">→</span>${bzChip(o.to, "docks")}</div>
      <div class="opt-foot"><button class="opt-go" data-bizi>Ver ruta →</button></div></div>`;
  },

  // Bizi como un medio más: andar a una estación con bicis, pedalear hasta otra con anclajes libres y andar al destino.
  // «Más rápida»: bus/tranvía, Bizi y a pie (si es corto) juntos, ordenados por tiempo total. «Bizi»: sólo la bici.
  async loadBiziList(tab, dist, none, note) {
    const p = app.params, o = await biziTrip(p.origin.p, p.dest.p);
    const box = $("pl-list");
    if (!box || app.view !== this || app.params !== p) return;
    this.bizi = o;
    if (tab === "bizi") {
      box.innerHTML = o ? this.biziCard(o) : `<p class="meta">Ahora no hay estaciones Bizi con bicis y anclajes libres cerca de este trayecto (o es demasiado corto para que compense).</p>`;
      if (o) this.drawBizi(o);
      return;
    }
    const all = [
      ...this.options.map((x, i) => ({ t: x.total, html: this.optCard(x, i), draw: () => this.drawOption(x) })),
      ...(o ? [{ t: o.total, html: this.biziCard(o), draw: () => this.drawBizi(o) }] : []),
      ...(dist < 1500 ? [{ t: walkMin(dist) * 60, html: this.walkCard(dist), draw: () => {} }] : []),
    ].sort((a, b) => a.t - b.t);
    box.innerHTML = all.length ? all.map((x) => x.html).join("") + note : none;
    all[0]?.draw();
  },

  // Detalle Bizi: estaciones elegidas (en la URL), disponibilidad en vivo (cada minuto) y ruta en bici por calles.
  async renderBiziDetail(chips) {
    const p = app.params, body = $("sheet-body");
    body.innerHTML = `${chips}<button class="link-btn" data-back-opts>← Todas las opciones</button><p class="meta">Calculando la ruta en bici…</p>`;
    let o = await biziTrip(p.origin.p, p.dest.p, p.bz);
    if (app.view !== this || app.params !== p) return;
    if (!o) { body.innerHTML = `${chips}<button class="link-btn" data-back-opts>← Todas las opciones</button><p class="meta">Ahora no hay estaciones Bizi con bicis y anclajes libres cerca de este trayecto.</p>`; return; }
    o = await withBikeRoute(o);
    if (app.view !== this || app.params !== p) return;
    this.bizi = o;
    const streets = o.route?.streets?.length
      ? `<ol class="bz-streets">${o.route.streets.map((s) => `<li class="${/carril bici/.test(s.name) ? "lane" : s.push ? "push" : ""}"><b>${esc(s.name)}</b><span class="meta">${fmtKm(s.m)}</span></li>`).join("")}</ol>`
      : `<p class="meta">No se ha podido calcular la ruta por calles; en el mapa, la línea recta entre estaciones.</p>`;
    body.innerHTML = `${chips}<button class="link-btn" data-back-opts>← Todas las opciones</button>
      <h3 class="step-title">≈ ${Math.round(o.total / 60)} min en Bizi · llegas ~${fmtClock(o.arrive)}</h3>
      <div id="bz-better"></div>
      <ol class="itinerary">
        <li class="st-walk">🚶 Anda ${walkMin(o.walkA)} min (${Math.round(o.walkA * DETOUR)} m) hasta la estación
          <div id="bz-from"></div>${skippedNote(o.skippedA, "bikes")}</li>
        <li class="st-ride bz-ride"><div>${badge(BIZI)} <b>Pedalea ≈ ${Math.round(o.ride / 60)} min · ${fmtKm(o.rideM)}</b></div>
          <span class="meta">Por:</span>${streets}<div id="bz-via"></div></li>
        <li class="st-walk">🅿 Deja la bici en <div id="bz-to"></div>${skippedNote(o.skippedB, "docks")}</li>
        <li class="st-walk">🚶 Anda ${walkMin(o.walkB)} min hasta <b>${esc(p.dest.label)}</b></li></ol>
      <p class="meta" id="bz-upd"></p>
      <p class="meta">Ruta en bici: OpenStreetMap (OSRM, perfil bici: prefiere carriles bici y calles tranquilas). Disponibilidad: Bizi Zaragoza, en vivo.</p>`;
    this.paintBiziLive(o);
    this.drawBizi(o);
    // Disponibilidad al día mientras miras la ruta: si la estación se queda sin bicis (o anclajes), se avisa y se propone otra.
    clearInterval(this.bzTimer);
    this.bzTimer = setInterval(async () => {
      if (app.view !== this || app.params !== p) return clearInterval(this.bzTimer);
      await loadBizi(true);
      const now = await biziTrip(p.origin.p, p.dest.p, p.bz);
      if (now && app.view === this && app.params === p) { this.bizi = { ...this.bizi, from: now.from, to: now.to, better: now.better }; this.paintBiziLive(this.bizi); this.drawBizi(this.bizi, false); }
    }, 60000);
  },
  // Fichas de las dos estaciones con bicis/anclajes ahora, y aviso con alternativa si ya no tienen suficientes.
  paintBiziLive(o) {
    const card = (s, need) => `<div class="bz-live ${s.on && s[need] >= OK ? "" : s.on && s[need] > 0 ? "low" : "none"}">
      <span class="bz-ico ${biziClass(s)}">${s.on ? s[need] : "×"}</span>
      <span class="rr-main"><b>Bizi ${s.num} · ${esc(s.name)}</b>
      <span class="meta">${!s.on ? "fuera de servicio" : need === "bikes" ? `<b>${s.bikes}</b> bici${s.bikes === 1 ? "" : "s"} disponible${s.bikes === 1 ? "" : "s"} ahora` : `<b>${s.docks}</b> anclaje${s.docks === 1 ? "" : "s"} libre${s.docks === 1 ? "" : "s"} ahora`}${s.on && s[need] > 0 && s[need] < OK ? " · pocas: pueden acabarse" : ""}</span></span></div>`;
    if ($("bz-from")) $("bz-from").innerHTML = card(o.from, "bikes");
    if ($("bz-to")) $("bz-to").innerHTML = card(o.to, "docks");
    const b = o.better, box = $("bz-better");
    if (box) box.innerHTML = b ? `<div class="banner bz-alt">Ahora ${!o.from.on || o.from.bikes < OK ? `la estación ${o.from.num} tiene ${o.from.on ? o.from.bikes : 0} bicis` : `la ${o.to.num} tiene ${o.to.on ? o.to.docks : 0} anclajes libres`}.
      <button class="opt-go" data-bz-switch="${b.from.num}-${b.to.num}">Ir por Bizi ${b.from.num} (${b.from.bikes} bicis) → ${b.to.num} (${b.to.docks} anclajes)</button></div>` : "";
    o.via = viaStations(o);
    const vb = $("bz-via");
    if (vb) { const open = vb.querySelector("details")?.open; vb.innerHTML = viaHtml(o.via); if (open) vb.querySelector("details").open = true; } // al refrescar, sigue abierta
    if ($("bz-upd")) $("bz-upd").textContent = `Disponibilidad actualizada a las ${fmtClock(secNow())} · se actualiza cada minuto`;
  },
  drawBizi(o, refit = true) {
    const p = app.params, ride = o.route?.coords || [o.from.p, o.to.p];
    setData(app.map, "plan", fc([line([p.origin.p, o.from.p], { kind: "walk" }), line(ride, { kind: "ride", color: BIZI.color }), line([o.to.p, p.dest.p], { kind: "walk" })]));
    // En el mapa, cada estación con lo que importa: bicis al salir, anclajes al llegar.
    setPostes(app.map, [
      { id: `bz${o.from.num}`, p: o.from.p, label: `Bizi ${o.from.num} · ${o.from.on ? o.from.bikes : 0} bicis` },
      { id: `bz${o.to.num}`, p: o.to.p, label: `Bizi ${o.to.num} · ${o.to.on ? o.to.docks : 0} anclajes` },
    ]);
    // Las demás estaciones del camino, con la capa Bizi (aro azul y nº de bicis); tocarlas abre su ficha.
    setBizi(app.map, o.via ?? viaStations(o)); showBizi(true);
    if (refit) fitPoints([p.origin.p, p.dest.p, ...ride], { maxZoom: 16 });
  },

  renderDetail(chips) {
    const o = this.options[this.sel], net = app.net, p = app.params;
    this.drawOption(o);
    const name = (id) => esc(stopInfo(net, id).name);
    const where = (l, id, pos) => (isProv(l.seq, pos) ? "parada provisional" : posteLabel(net, id));
    const steps = [`<li class="st-walk">🚶 Anda ${walkMin(o.legs[0].walk)} min (${Math.round(o.legs[0].walk * DETOUR)} m) hasta <b>${name(o.legs[0].fromStop)}</b></li>`];
    o.legs.forEach((l, k) => {
      const d = l.route.dirs[l.dirIdx], a = l.fromId, b = l.toId;
      if (k) steps.push(`<li class="st-walk">⇄ Transbordo: anda ${walkMin(l.walk)} min hasta <b>${name(a)}</b></li>`);
      // Desvío en vigor en este tramo: se cuenta, y las paradas provisionales se nombran como tales.
      const detour = l.seq.detours.some((v) => (l.fromIdx ?? v.i) <= v.i && (l.toIdx ?? v.k) >= v.k) || isProv(l.seq, l.from) || isProv(l.seq, l.to);
      steps.push(`<li class="st-ride" style="--c:${l.route.color}">
        <div>${badge(l.route)} <b>hacia ${esc(d.headsign)}</b></div>
        <div class="meta">Subes en <b>${name(a)}</b> (${where(l, a, l.from)}) · espera ${k ? "aprox." : ""} <span id="wait-${k}">~${Math.round(l.wait / 60)} min</span></div>
        <div class="meta">${l.n} paradas · ≈ ${Math.max(1, Math.round(l.ride / 60))} min · bajas en <b>${name(b)}</b>${isProv(l.seq, l.to) ? " (parada provisional)" : ""}</div>
        ${detour ? `<div class="meta warn">Va desviado: ${esc(l.seq.notes[0] || "desvío en vigor")}</div>` : ""}
        <button class="pill" data-live="${k}">Seguir este ${l.route.tram ? "tranvía" : "bus"} en directo</button></li>`);
    });
    steps.push(`<li class="st-walk">🚶 Anda ${walkMin(o.endWalk)} min hasta <b>${esc(p.dest.label)}</b></li>`);
    $("sheet-body").innerHTML = `${chips}<button class="link-btn" data-back-opts>← Todas las opciones</button>
      <h3 class="step-title">≈ ${Math.round(o.total / 60)} min · llegas ~${fmtClock(o.arrive)}</h3><ol class="itinerary">${steps.join("")}</ol>`;
    // Primer bus: tiempo real de Avanza en el poste de subida.
    const l0 = o.legs[0], st = stopInfo(net, l0.fromId);
    if (l0.route.live && st.code) arrivals(st.code).then((r) => {
      const mins = (r.rows || []).filter((x) => x.line === l0.route.short.toUpperCase()).map((x) => x.min).filter((m) => m !== null).sort((a, b) => a - b);
      const el = $("wait-0"); if (el && mins.length) el.innerHTML = `<b class="live">Avanza: ${mins.slice(0, 2).map((m) => (m === 0 ? "YA" : m + "'")).join(" · ")}</b>`;
    });
  },

  drawOption(o) {
    const net = app.net, p = app.params, feats = [];
    let prev = p.origin.p;
    for (const l of o.legs) {
      const d = l.route.dirs[l.dirIdx], g = app.flat ? d.flat : d.real;
      feats.push(line([prev, stopInfo(net, l.fromId).p], { kind: "walk" }));
      feats.push(line(legPath(l.seq, l.from, l.to, g), { kind: "ride", color: l.route.color }));
      prev = stopInfo(net, l.toId).p;
    }
    feats.push(line([prev, p.dest.p], { kind: "walk" }));
    setData(app.map, "plan", fc(feats));
    // Encuadre del recorrido entero (no sólo origen y destino): el bus puede dar un rodeo fuera de esa caja.
    fitPoints(feats.flatMap((x) => x.geometry.coordinates));
    setPostes(app.map, o.legs.flatMap((l) => [l.fromId, l.toId]).map((id) => ({ id, p: stopInfo(net, id).p, label: stopInfo(net, id).name })));
  },

  onClick(e) {
    const t = e.target;
    const ver = t.closest("[data-ver]");
    if (ver) { if (ver.dataset.ver !== (app.params.ver || "bus")) go("plan", { ...app.params, ver: ver.dataset.ver }, { replace: true }); return; }
    const pl = t.closest("[data-place]");
    if (pl) { const x = PLACES.find((y) => y.id === pl.dataset.place); return this.set(this.stage, { p: x.p, label: x.name }); }
    const res = t.closest("[data-res]");
    if (res) { const r = this.results[+res.dataset.res]; return this.set(this.stage === "origin" ? "origin" : this.stage === "dest" ? "dest" : "dest", { p: r.p, label: r.title }); }
    const edit = t.closest("[data-edit]");
    if (edit) { const k = edit.dataset.edit; return this.step({ [k]: null, sel: null, via: null, bz: null, sube: null, baja: null }); }
    const sw = t.closest("[data-bz-switch]");
    if (sw) { const [x, y] = sw.dataset.bzSwitch.split("-").map(Number); return this.step({ sel: "bizi", bz: [x, y], via: null, sube: null, baja: null }); }
    const bz = t.closest("[data-bizi]");
    if (bz && this.bizi) return this.step({ sel: "bizi", bz: [this.bizi.from.num, this.bizi.to.num], via: null, sube: null, baja: null });
    const opt = t.closest("[data-opt]");
    if (opt) {
      // Opción de bus: sus líneas, el poste donde subes y el último donde bajas (todo a la URL).
      const i = +opt.dataset.opt, o = this.options[i], net = app.net, f = o.legs[0], l = o.legs[o.legs.length - 1];
      const code = (id) => stopInfo(net, id)?.code ?? null;
      return this.step({ sel: i, via: viaOf(o), sube: code(f.fromId), baja: code(l.toId), bz: null });
    }
    if (t.closest("[data-back-opts]")) return back();
    const live = t.closest("[data-live]");
    if (live) {
      const l = this.options[this.sel].legs[+live.dataset.live];
      // En la línea, subida y bajada por su índice del recorrido; si bajas en una provisional, la línea la propone
      // ella misma a partir del destino.
      go("route", { routeId: l.route.id, dirIdx: l.dirIdx, board: l.fromIdx, dest: l.toIdx, to: app.params.dest });
    }
  },
  // Tocar un destino popular en el mapa = elegirlo como origen/destino.
  onFeature(f) {
    if (this.stage === "results") return false;
    if (f.layer.id === "places") { const x = PLACES.find((y) => y.id === f.properties.id); if (x) this.set(this.stage, { p: x.p, label: x.name }); return !!x; }
    return false;
  },
  onMapClick(p) {
    const label = `Punto en el mapa`;
    if (this.stage === "origin") this.set("origin", { p, label });
    else this.set("dest", { p, label: this.stage === "dest" ? label : "Punto en el mapa" });
    snap("half");
    return true;
  },
  center() {
    const p = app.params;
    if (p.origin && p.dest) this.render();
    else if (p.origin) fly({ center: p.origin.p, zoom: 14.5 });
  },
  leave() { clearInterval(this.bzTimer); setMarker(app.map, "A", null); setMarker(app.map, "B", null); this.showPickers(false); setBizi(app.map, biziState.stations); },
};
