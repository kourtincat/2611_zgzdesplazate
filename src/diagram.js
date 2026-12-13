// Infografías del panel: recorrido vertical tipo metro (subida/bajada, buses) y línea temporal de próximos pasos.
import { fmtClock } from "./prediction.js";
import { TRIP_RED } from "./map.js";

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
export const ROW = 46;

// Recorrido vertical. buses: [{ idx (fraccional), kind: live|user|schedule|me, label }]
// conns: HTML de correspondencias por parada; simple: sin subida/bajada (explorador).
export function renderStops(el, net, route, dir, { board = null, dest = null, buses = [], etas = [], open = null, locked = false, conns = [], simple = false, off = [], cut = [] }) {
  const n = dir.stops.length, H = n * ROW, y = (i) => i * ROW + ROW / 2;
  let rail = `<div class="rail" style="top:${y(0)}px;height:${y(n - 1) - y(0)}px;background:${route.color}"></div>`;
  if (!simple && dest != null && dest > board) rail += `<div class="rail trip" style="top:${y(board)}px;height:${y(dest) - y(board)}px;background:${TRIP_RED}"></div>`;
  const rows = dir.stops.map((id, i) => {
    const s = net.stops[id], tag = simple ? "" : i === board ? "SUBES" : i === dest ? "BAJAS" : "";
    const between = !simple && dest != null && i > board && i < dest;
    return `<div class="row${tag ? " key" : ""}${between ? " on-trip" : ""}${!simple && i < board ? " past" : ""}${open === i ? " open" : ""}${off[i] ? " off" : ""}${cut[i] ? " cut" : ""}" data-i="${i}" style="height:${ROW}px">
      <span class="dot${tag ? " big" : ""}"></span>
      <span class="name">${esc(s.name)}${tag ? ` <em class="tag">${tag}</em>` : ""}${cut[i] ? ` <em class="tag cut-tag">SIN SERVICIO</em>` : ""}${conns[i] ? `<span class="xchips">${conns[i]}</span>` : ""}</span>
      <span class="eta-mini">${etas[i] ?? ""}</span>
      <span class="poste">${s.tram ? "" : `<small>poste</small>${s.code ?? ""}`}</span>
    </div>`;
  });
  // Acciones de la fila tocada: flotan sobre la lista para no mover el recorrido.
  const actions = open != null && !locked && !simple
    ? `<div class="row-actions" style="top:${y(open) + ROW / 2 + 4}px"><button data-act="board" data-i="${open}">Subo aquí</button>${open > board ? `<button data-act="dest" data-i="${open}">Bajo aquí</button>` : ""}${open === dest ? `<button data-act="nodest" data-i="${open}">Quitar bajada</button>` : ""}</div>` : "";
  const balls = buses.map((b) => `<span class="ball ${b.kind}" style="top:${y(b.idx)}px">${b.label ? `<b>${esc(b.label)}</b>` : ""}</span>`).join("");
  el.innerHTML = `<div class="stops-wrap" style="height:${H + 50}px">${rail}${rows.join("")}${balls}${actions}</div>`;
}

// Línea temporal de los próximos `span` segundos en tu parada. users = null oculta la fila social.
// seen: pasos vistos otros días del mismo tipo ({ sec, k }, k = día), en nube; habit: sus horas habituales (círculos).
export function renderTimeline(el, route, nowSec, span, { live = [], sched = [], habit = [], users = [], seen = [] }) {
  const W = 320, L = 66, R = 10, rows = [["Avanza", 20], ["Horario", 44], ["Otros días", 68], ...(users ? [["Usuarios", 92]] : [])], H = users ? 104 : 80;
  const x = (t) => L + ((t - nowSec) / span) * (W - L - R);
  const inWin = (t) => t >= nowSec - 30 && t <= nowSec + span;
  let s = `<svg viewBox="0 0 ${W} ${H + 12}" width="100%" role="img" aria-label="Próximos pasos">`;
  rows.forEach(([name, yy]) => (s += `<text x="0" y="${yy + 4}" class="tl-label">${name}</text><line x1="${L}" y1="${yy}" x2="${W - R}" y2="${yy}" class="tl-axis"/>`));
  for (let m = 0; m <= span / 60; m += 10) {
    s += `<line x1="${x(nowSec + m * 60)}" y1="8" x2="${x(nowSec + m * 60)}" y2="${H - 4}" class="tl-grid"/>`;
    s += `<text x="${x(nowSec + m * 60)}" y="${H + 10}" text-anchor="middle" class="tl-tick">${m ? `+${m}'` : "ahora"}</text>`;
  }
  live.filter(inWin).forEach((t) => (s += `<circle cx="${x(t)}" cy="20" r="7" fill="#ffd400" stroke="#000" stroke-width="2.5"/>`));
  sched.filter(inWin).forEach((t) => (s += `<rect x="${x(t) - 1.5}" y="37" width="3" height="14" fill="#8a8f98"/>`));
  seen.filter((p) => inWin(p.sec)).forEach((p) => (s += `<circle cx="${x(p.sec)}" cy="${68 + ((p.k % 5) - 2) * 3}" r="2.6" class="tl-seen"/>`));
  habit.filter((h) => inWin(h.sec)).forEach((h) => {
    s += `<circle cx="${x(h.sec)}" cy="68" r="${Math.min(8, 3 + h.n / 2)}" fill="none" stroke="#ffd400" stroke-width="2" stroke-dasharray="3 2"/>`;
    s += `<text x="${x(h.sec)}" y="60" text-anchor="middle" class="tl-crowd">${fmtClock(h.sec)}</text>`;
  });
  (users || []).filter(inWin).forEach((t) => (s += `<circle cx="${x(t)}" cy="92" r="6" fill="#ffd400" stroke="#fff" stroke-width="2.5"/>`));
  el.innerHTML = s + "</svg>";
}

// ¿Acierta Avanza aquí? Cada punto: lo que anunciaba (x) y lo que tardó de verdad (y). Diagonal = acierto exacto;
// banda = ±1 min. cur: lo que anuncia ahora (línea vertical).
export function renderPunct(el, pts, cur = null) {
  const W = 320, H = 190, L = 34, R = 10, T = 10, B = 26, MX = 20, MY = 25;
  const x = (m) => L + (Math.min(m, MX) / MX) * (W - L - R), y = (v) => T + (1 - Math.max(0, Math.min(v, MY)) / MY) * (H - T - B);
  let s = `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Lo que anunciaba Avanza frente a lo que tardó el bus">`;
  for (let v = 0; v <= MY; v += 5) s += `<line x1="${L}" y1="${y(v)}" x2="${W - R}" y2="${y(v)}" class="tl-grid"/><text x="${L - 6}" y="${y(v) + 3}" text-anchor="end" class="tl-tick">${v}'</text>`;
  for (let m = 0; m <= MX; m += 5) s += `<text x="${x(m)}" y="${H - 12}" text-anchor="middle" class="tl-tick">${m}'</text>`;
  s += `<polygon points="${x(0)},${y(1)} ${x(MX)},${y(MX + 1)} ${x(MX)},${y(MX - 1)} ${x(1)},${y(0)} ${x(0)},${y(0)}" class="pc-band"/>`;
  s += `<line x1="${x(0)}" y1="${y(0)}" x2="${x(MX)}" y2="${y(MX)}" class="pc-diag"/>`;
  if (cur != null && cur <= MX) s += `<line x1="${x(cur)}" y1="${T}" x2="${x(cur)}" y2="${H - B}" class="pc-now"/><text x="${x(cur) + 4}" y="${T + 9}" class="pc-now-l">ahora ${cur}'</text>`;
  for (const [m, e] of pts) if (m <= MX) s += `<circle cx="${x(m) + (((m * 7 + e * 13) % 5) - 2) * 0.8}" cy="${y(m + e)}" r="2.6" class="${Math.abs(e) <= 1 ? "pc-ok" : "pc-off"}"/>`;
  s += `<text x="${W - R}" y="${H - 1}" text-anchor="end" class="tl-label">anunciaba →</text><text x="${L}" y="${T - 2}" class="tl-label">↑ tardó</text>`;
  el.innerHTML = s + "</svg>";
}
