// Lugar con página propia (SEO): destino popular (/como-llegar/<id>), barrio (/barrio/<slug>) o el índice
// (/como-llegar). Muestra qué líneas te dejan cerca y en qué poste, las paradas, Bizi cerca y «Cómo llegar aquí».
import { app, $, esc, go, fly, simpleTop, myPos, badge, posteLabel } from "../app.js";
import { setPostes, setNetwork, setMarker } from "../map.js";
import { areaInfo, placeById, districtBySlug, slugify, PLACES, DISTRICTS } from "../near.js";
import { biziNear, biziClass, biziPopup } from "../bizi.js";

const fmtD = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

export default {
  name: "place",
  snap: "half",
  enter({ kind = "index", id = null }) {
    const pl = kind === "barrio" ? districtBySlug(id) : kind === "place" ? placeById(id) : null;
    if (!pl) return this.renderIndex();
    this.pl = pl;
    const net = app.net, isB = kind === "barrio", { lines, stops } = areaInfo(net, net.byStop, pl.p, isB ? 700 : 450);
    simpleTop(isB ? `Barrio ${pl.name}` : pl.name, isB ? "Bus y Bizi en el barrio" : "Cómo llegar");
    const bus = lines.filter((x) => !x.route.tram), tram = lines.filter((x) => x.route.tram);
    const row = (x) => `<button class="line-chip" data-line="${x.route.id}|${x.dirIdx}|${x.idx}">${badge(x.route)}
      <span><span class="lc-name">${esc(x.route.long)}</span><span class="meta">Parada ${esc(net.stops[x.stopId].name)} · ${posteLabel(net, x.stopId)} · ${fmtD(x.d)}</span></span></button>`;
    $("sheet-body").innerHTML = `<div class="place">
      <button class="cta wide" id="pl-go">Cómo llegar aquí desde ${myPos() ? "mi ubicación" : "donde esté"} →</button>
      ${bus.length ? `<div class="block-title">Líneas de bus que te dejan cerca <span class="meta">(${bus.length})</span></div>${bus.map(row).join("")}` : ""}
      ${tram.length ? `<div class="block-title">Tranvía</div>${tram.map(row).join("")}` : ""}
      <div class="block-title">Paradas más cercanas</div>
      ${stops.slice(0, 6).map((s) => `<button class="res-item" data-poste="${s.id}"><b>${esc(net.stops[s.id].name)}</b>
        <span class="meta">${posteLabel(net, s.id)} · ${fmtD(s.d)} · ${net.byStop[s.id].map((y) => badge(y.route, "xs")).join("")}</span></button>`).join("")}
      <div id="pl-bizi"></div>
      <p class="meta"><a href="/como-llegar" data-index>Otros destinos y barrios</a></p></div>`;
    $("sheet-body").onclick = (e) => this.onClick(e);
    setNetwork(app.map, net, new Set(lines.map((x) => x.route.id)), true);
    setPostes(app.map, stops.slice(0, 8).map((s) => ({ id: s.id, p: net.stops[s.id].p, label: net.stops[s.id].code ? String(net.stops[s.id].code) : net.stops[s.id].name })));
    setMarker(app.map, "B", pl.p, { className: "pin-ab b", text: "B" });
    fly({ center: pl.p, zoom: isB ? 14.5 : 15.5, pitch: 0, bearing: 0 });
    this.loadBizi(pl.p);
  },
  async loadBizi(p) {
    const near = await biziNear(p, 4, 500);
    if (app.view !== this || !near.length || !$("pl-bizi")) return;
    this.bz = near;
    $("pl-bizi").innerHTML = `<div class="block-title">Bizi cerca</div>` + near.map((s, i) => `<button class="bizi-row" data-bz="${i}"><span class="bz-ico ${biziClass(s)}">${s.on ? s.bikes : "×"}</span>
      <span class="rr-main"><b>${s.num} · ${esc(s.name)}</b><span class="meta">${fmtD(s.d)} · ${s.on ? `<b>${s.bikes}</b> bicis · <b>${s.docks}</b> anclajes` : "fuera de servicio"}</span></span></button>`).join("");
  },
  renderIndex() {
    this.pl = null;
    simpleTop("Destinos y barrios", "Cómo llegar en bus");
    $("sheet-body").innerHTML = `<div class="place">
      <div class="block-title">Destinos populares</div>
      <div class="places">${PLACES.map((x) => `<a class="place-chip" href="/como-llegar/${x.id}" data-place="${x.id}"><span aria-hidden="true">${x.icon}</span><span class="pc-name">${esc(x.name)}</span></a>`).join("")}</div>
      <div class="block-title">Barrios</div>
      <div class="places">${DISTRICTS.map((x) => `<a class="place-chip" href="/barrio/${slugify(x.name)}" data-barrio="${slugify(x.name)}"><span class="pc-name">${esc(x.name)}</span></a>`).join("")}</div></div>`;
    $("sheet-body").onclick = (e) => this.onClick(e);
  },
  onClick(e) {
    const t = e.target;
    const a = t.closest("[data-place],[data-barrio],[data-index]");
    if (a) { e.preventDefault(); return a.dataset.place ? go("place", { kind: "place", id: a.dataset.place }) : a.dataset.barrio ? go("place", { kind: "barrio", id: a.dataset.barrio }) : go("place", { kind: "index" }); }
    if (t.closest("#pl-go")) {
      const me = myPos(), dest = { p: this.pl.p, label: this.pl.name };
      return go("plan", me ? { origin: { p: me, label: "Mi ubicación" }, dest } : { dest });
    }
    const l = t.closest("[data-line]");
    // La línea en el sentido que pasa por aquí (en su recorrido se ve la parada más cercana: la marcada en el mapa).
    if (l) { const [routeId, dirIdx] = l.dataset.line.split("|"); return go("route", { routeId, dirIdx: +dirIdx }); }
    const po = t.closest("[data-poste]");
    if (po) return go("poste", { id: po.dataset.poste });
    const b = t.closest("[data-bz]");
    if (b) { const s = this.bz[+b.dataset.bz]; fly({ center: s.p, zoom: 16.5 }); biziPopup(s); }
  },
  leave() { setMarker(app.map, "B", null); },
};
