// Alteraciones del servicio de Avanza (cortes, desvíos, paradas suprimidas): el RSS público de la categoría
// «Alteraciones del servicio» de su web (2 páginas, unas 20 entradas). Se lee cada 15 min y se sacan:
//  - las líneas afectadas («las líneas 22 y 32…», listas «21, 22, 23…», imágenes «Línea 35»), validadas contra el GTFS;
//  - si sigue vigente: la última fecha citada («del 11 al 13 de noviembre») aún no ha pasado, o es abierta
//    («desde el 9 de octubre», «hasta nuevo aviso»). Sin fechas, se muestran las de los últimos 30 días.
// Encima va la interpretación curada (incidencias/interpretacion.json, revisada cada mañana): resumen por línea,
// desvío por sentido y paradas suprimidas, que mandan sobre lo deducido del texto. Se lee de GitHub (basta un push)
// y, si no, del fichero local; gana el que tenga `updated` más reciente.
import fs from "node:fs";
import path from "node:path";

const FEED = "https://zaragoza.avanzagrupo.com/category/alteraciones-del-servicio/feed/";
const MAX_AGE = 90 * 86400e3, UNDATED_AGE = 30 * 86400e3;
const net = JSON.parse(fs.readFileSync(path.join(process.cwd(), "public", "data", "network.json"), "utf8"));
const SHORTS = new Map(net.routes.filter((r) => !r.tram).map((r) => [r.short.toUpperCase(), r.short]));
const CURATED_URL = process.env.INCIDENCIAS_URL ?? "https://raw.githubusercontent.com/kourtincat/2611_zgzdesplazate/main/incidencias/interpretacion.json";
const CURATED_FILE = path.join(process.cwd(), "incidencias", "interpretacion.json");
let cache = { at: 0, items: [] }, inflight = null;

const ent = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const tag = (it, t) => (it.match(new RegExp("<" + t + "[^>]*>([^]*?)</" + t + ">")) || [, ""])[1].replace(/<!\[CDATA\[|\]\]>/g, "");
const text = (html) => ent(html.replace(/<(figure|script|style)[\s\S]*?<\/\1>/g, " ").replace(/<\/(p|li|h\d)>/g, ". ").replace(/<[^>]+>/g, " "))
  .replace(/\s+/g, " ").replace(/\s+([.,;:])/g, "$1").replace(/\.{2,}/g, ".").replace(/(\. )+/g, ". ").trim();

// Líneas citadas: tras «línea/líneas» (hasta el final de la frase) y en las imágenes «Línea X».
export function linesIn(html) {
  const found = new Set(), plain = ent(html.replace(/<img[^>]*alt="L[ií]nea ([^"]+)"[^>]*>/gi, (_, l) => ` [[${l}]] `).replace(/<[^>]+>/g, " "));
  const add = (tok) => { const k = SHORTS.get(tok.toUpperCase()); if (k) found.add(k); };
  for (const m of plain.matchAll(/\[\[([^\]]+)\]\]/g)) add(m[1].trim());
  for (const m of plain.matchAll(/l[ií]neas?\s*:?\s*([^.;\n]{0,200})/gi))
    for (const t of m[1].matchAll(/\b(Ci\d|C\d|N\d|EM\d|TUR|\d{2})\b/gi)) add(t[1]);
  return [...found];
}

// Fin previsto: el último día citado, al final de ese día. null = abierta o sin fechas.
const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DATE = /(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)(?:\s+de\s+(\d{4}))?/.source;
export function endOf(s, pub) {
  s = s.toLowerCase();
  if (/hasta nuevo aviso|hasta su finalizaci|indefinid/.test(s)) return null;
  const y0 = new Date(pub).getFullYear(), m0 = new Date(pub).getMonth();
  let best = null;
  for (const m of s.matchAll(new RegExp(DATE, "g"))) {
    const mi = MONTHS.indexOf(m[2]), y = m[3] ? +m[3] : mi < m0 - 6 ? y0 + 1 : y0;
    if (y < y0 - 1) continue; // fechas de nombres de calle («21 de junio de 2009»)
    const t = new Date(y, mi, +m[1], 23, 59).getTime();
    if (!best || t > best) best = t;
  }
  // «desde el viernes 9 de octubre» sin «hasta / al …»: abierta.
  if (best && new RegExp(/desde (el )?([a-záéíóú]+ )?/.source + DATE).test(s) && !new RegExp(/(hasta|\bal) (el )?([a-záéíóú]+ )?/.source + DATE).test(s)) return null;
  // Resúmenes mensuales («Manifestaciones y eventos octubre 2026»): terminan con el mes, citen lo que citen.
  const mt = s.slice(0, 120).match(/(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\s+(\d{4})/);
  if (mt) { const endM = new Date(+mt[2], MONTHS.indexOf(mt[1]) + 1, 0, 23, 59).getTime(); best = best ? Math.min(best, endM) : endM; }
  return best;
}

// Espejo del feed en la rama `feed` (.github/workflows/feed-alteraciones.yml, cada 20 min): desde 25/12/2026 la web de
// Avanza responde 403 a la IP del servidor. Se prueba primero el feed directo y, si falla, el espejo.
const MIRROR = process.env.FEED_MIRROR_URL ?? "https://raw.githubusercontent.com/kourtincat/2611_zgzdesplazate/feed/alteraciones-";
async function get(url, accept) {
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (ZGZ Desplazate)", Accept: accept }, signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const t = await res.text();
  if (!t.includes("<item>")) throw new Error("feed sin entradas");
  return t.split("<item>").slice(1);
}
let direct = true; // si el directo falla, se va al espejo y se reintenta el directo cada hora
let directRetry = 0;
async function page(n) {
  if (direct || Date.now() > directRetry) {
    try { const r = await get(FEED + (n > 1 ? `?paged=${n}` : ""), "application/rss+xml"); direct = true; return r; }
    catch (e) { if (!MIRROR) throw e; direct = false; directRetry = Date.now() + 3600e3; }
  }
  return get(`${MIRROR}${n}.xml`, "application/xml");
}

// Avisos del RSS sin filtrar por vigencia (también para scripts/incidencias.mjs).
export async function feedItems() {
  const raw = [...(await page(1)), ...(await page(2).catch(() => []))];
  const items = raw.map((it) => {
    const html = tag(it, "content:encoded") || tag(it, "description"), date = Date.parse(tag(it, "pubDate")), title = ent(tag(it, "title")).trim();
    const body = text(html).replace(/La entrada .* apareció primero en .*$/, "").trim(), until = endOf(title + ". " + body, date);
    const images = [...html.matchAll(/<img[^>]*src="([^"]+)"/g)].map((m) => m[1]).filter((u) => !/\/2019\/12\/[^/]+\.jpg$/.test(u)); // fuera los iconos de línea
    return { title, url: tag(it, "link").trim(), date, until, lines: linesIn(html), body, images };
  }).filter((x) => x.title && x.date);
  return [...new Map(items.map((x) => [x.url, x])).values()];
}

const readJson = (s) => { try { const j = JSON.parse(s); return j && typeof j.items === "object" ? j : null; } catch { return null; } };
async function curated() {
  const local = fs.existsSync(CURATED_FILE) ? readJson(fs.readFileSync(CURATED_FILE, "utf8")) : null;
  let remote = null;
  if (CURATED_URL) try { const r = await fetch(CURATED_URL, { signal: AbortSignal.timeout(10000), cache: "no-store" }); if (r.ok) remote = readJson(await r.text()); } catch {}
  const t = (j) => Date.parse(j?.updated) || 0;
  return (t(local) > t(remote) ? local : remote || local)?.items || {};
}
const dayEnd = (d) => (d ? new Date(d + "T23:59:59").getTime() : null), dayStart = (d) => (d ? new Date(d + "T00:00:00").getTime() : null);

async function load() {
  const [raw, cur] = await Promise.all([feedItems(), curated().catch(() => ({}))]), now = Date.now();
  const items = raw.map((x) => {
    const c = cur[x.url];
    if (c?.hide) return null;
    const until = c && "until" in c ? dayEnd(c.until) : x.until;
    // Por línea: resumen curado; las líneas curadas se añaden a las detectadas en el texto.
    const digest = {};
    for (const [l, d] of Object.entries(c?.lines || {})) digest[l] = { ...d, from: dayStart(d.from), until: dayEnd(d.until) };
    const lines = [...new Set([...x.lines, ...Object.keys(digest)])];
    return { title: x.title, url: x.url, date: x.date, until, lines, digest, curated: !!c,
      text: x.body.length > 420 ? x.body.slice(0, 400).replace(/\s\S*$/, "") + "…" : x.body };
  }).filter((x) => x && now - x.date < MAX_AGE && (x.until ? x.until >= now : now - x.date < UNDATED_AGE || /desde/i.test(x.text) || x.curated))
    .sort((a, b) => b.date - a.date);
  cache = { at: now, items };
  return cache.items;
}

// Todas las alteraciones recientes, o sólo las de una línea. Si falla Avanza, lo último conocido.
export async function alerts(line) {
  if (!cache.at || Date.now() - cache.at > 15 * 60e3) {
    try { await (inflight ||= load().finally(() => (inflight = null))); } catch (e) { if (!cache.at) return { ok: false, error: String(e.message || e), items: [] }; }
  }
  // Con línea: sólo sus avisos y, de cada uno, sólo su resumen (sin los de otras líneas); los ya caducados para ella, fuera.
  const now = Date.now();
  const items = line
    ? cache.items.filter((x) => x.lines.includes(line) && !((x.digest[line]?.until ?? Infinity) < now)).map(({ digest, ...x }) => ({ ...x, digest: digest[line] || null }))
    : cache.items;
  return { ok: true, at: cache.at, items };
}
