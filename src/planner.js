// "Indicar dónde voy": planificador sencillo con hasta 1 transbordo.
// Modelo por frecuencias (no por horario exacto): andar hasta la parada + espera media (½ frecuencia)
// + tiempo en el vehículo según el GTFS + transbordo a pie (≤ 200 m) + andar al destino.
// Con desvíos en vigor (alterations.js) sólo se sube y se baja donde para de verdad: nunca en una parada suprimida,
// sí en las provisionales, y el rodeo suma su tiempo.
// Cada tramo: { route, dirIdx, seq, from, to (posiciones en seq), fromIdx, toIdx (índices del GTFS, null si es
// provisional), fromId, toId, n (paradas), ride (s), wait, walk, fromStop }.
import { stopsNear, headway, dayType, secOfDay } from "./network.js";
import { haversine } from "./geo.js";
import { servedAt, provsNear, walkNear, idxAt } from "./alterations.js";

const WALK = 1.2;          // m/s
const DETOUR = 1.3;        // la calle no es una recta
const ACCESS = 750;        // m máximos andando al principio y al final
const TRANSFER_PENALTY = 120;
const walkT = (d) => (d * DETOUR) / WALK;

export function plan(net, origin, dest, now = new Date()) {
  const type = dayType(now), nowSec = secOfDay(now);
  const near = (p) => [...stopsNear(net, p, ACCESS, 40), ...provsNear(net, p, ACCESS)];
  const access = near(origin), egress = near(dest);
  const egressD = Object.fromEntries(egress.map((e) => [e.id, e.d]));
  const directWalk = walkT(haversine(origin, dest));
  const wait = new Map();
  const waitFor = (r, dirIdx) => {
    const k = `${r.id}|${dirIdx}`;
    if (!wait.has(k)) { const h = headway(r.dirs[dirIdx], type, nowSec); wait.set(k, h == null ? null : h / 2); }
    return wait.get(k);
  };

  // Ronda 1: mejor llegada a cada parada aguas abajo, por línea/sentido.
  const r1 = new Map(); // stopId -> Map(rdKey -> label)
  for (const a of access) for (const x of servedAt(net, a.id)) {
    const w = waitFor(x.route, x.dirIdx); if (w == null) continue;
    const s = x.seq, t0 = walkT(a.d) + w - s.t[x.pos];
    for (let j = x.pos + 1; j < s.ids.length; j++) {
      const t = t0 + s.t[j], key = `${x.route.id}|${x.dirIdx}`, id = s.ids[j];
      const m = r1.get(id) ?? new Map(); r1.set(id, m);
      if (!m.has(key) || m.get(key).t > t) m.set(key, { t, leg: mkLeg(x, j, w, a.d, a.id) });
    }
  }

  const candidates = new Map(); // "rd1>rd2" -> itinerario
  const keep = (key, it) => { if (!candidates.has(key) || candidates.get(key).total > it.total) candidates.set(key, it); };
  for (const [id, m] of r1) if (egressD[id] != null) for (const [k, l] of m)
    keep(k, { total: l.t + walkT(egressD[id]), legs: [l.leg], endWalk: egressD[id] });

  // Ronda 2: transbordo a pie a una parada cercana y otra línea.
  for (const [st, m] of r1) for (const [k1, l1] of m) for (const n of walkNear(net, st)) for (const x of servedAt(net, n.id)) {
    if (x.route.id === l1.leg.route.id) continue;
    const w = waitFor(x.route, x.dirIdx); if (w == null) continue;
    const s = x.seq, t0 = l1.t + walkT(n.d) + TRANSFER_PENALTY + w - s.t[x.pos];
    for (let j = x.pos + 1; j < s.ids.length; j++) {
      const e = egressD[s.ids[j]]; if (e == null) continue;
      const total = t0 + s.t[j] + walkT(e);
      keep(`${k1}>${x.route.id}|${x.dirIdx}`, { total, endWalk: e, legs: [l1.leg, mkLeg(x, j, w, n.d, n.id)] });
    }
  }

  // Mejores opciones, dando preferencia a los directos (un transbordo debe ahorrar ≥ 5 min).
  const list = [...candidates.values()].map((it) => ({ ...it, score: it.total + (it.legs.length - 1) * 300 })).sort((a, b) => a.score - b.score);
  const out = [], usedFirst = new Set();
  const bestDirect = Math.min(...list.filter((it) => it.legs.length === 1).map((it) => it.total), Infinity);
  for (const it of list) {
    if (it.legs.length > 1 && it.total > bestDirect - 300) continue; // transbordo sólo si ahorra ≥ 5 min
    const sig = it.legs.map((l) => l.route.id).join(">");
    if (usedFirst.has(sig)) continue;
    usedFirst.add(sig);
    out.push({ ...it, arrive: nowSec + it.total });
    if (out.length === 5) break;
  }
  return { options: out, walkOnly: directWalk, access: access.length, egress: egress.length };
}


function mkLeg(x, j, wait, walk, fromStop) {
  const s = x.seq;
  return { route: x.route, dirIdx: x.dirIdx, seq: s, from: x.pos, to: j, fromIdx: idxAt(s, x.pos), toIdx: idxAt(s, j),
    fromId: s.ids[x.pos], toId: s.ids[j], n: j - x.pos, ride: s.t[j] - s.t[x.pos], wait, walk, fromStop };
}
