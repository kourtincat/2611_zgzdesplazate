// SEO servido desde el servidor (la app es de una sola página): cada URL recibe su propio <title>, descripción,
// enlace canónico, Open Graph, datos estructurados (schema.org) y un resumen en HTML con enlaces, que los buscadores
// leen sin ejecutar JavaScript y que la app sustituye en cuanto arranca. También sitemap.xml y robots.txt.
// SITE_URL (p. ej. https://zgzdesplazate.es) fija el dominio de los enlaces canónicos; si no, se usa el Host pedido.
import fs from "node:fs";
import path from "node:path";
import { areaInfo, placeById, districtBySlug, biziSlug, slugify, metres, PLACES, DISTRICTS } from "../src/near.js";
import { biziStations } from "./bizi.mjs";

const ROOT = process.cwd();
const net = JSON.parse(fs.readFileSync(path.join(ROOT, "public", "data", "network.json"), "utf8"));
const NET_DAY = fs.statSync(path.join(ROOT, "public", "data", "network.json")).mtime.toISOString().slice(0, 10);
const byCode = {}, byStop = {};
for (const r of net.routes) r.dirs.forEach((d, dirIdx) => d.stops.forEach((id, idx) => (byStop[id] ||= []).push({ r, dirIdx, idx })));
// Igual que src/network.js: el número de poste es el del bus (algunas paradas de tranvía repiten número y van por /parada/).
for (const r of net.routes) if (!r.tram) for (const d of r.dirs) for (const id of d.stops) if (net.stops[id].code) byCode[net.stops[id].code] = id;

const NAME = "Desplázate Zaragoza";
// Título = estado de la página + marca, igual que en la app (src/app.js): «Línea 35 · Desplázate Zaragoza | by kourtin».
const SUFFIX = "Desplázate Zaragoza | by kourtin";
const INFO_SECTIONS = { "para-que": "Para qué sirve", privacidad: "Privacidad", sugerencias: "Buzón de sugerencias", "codigo-abierto": "Código abierto", "como-funciona": "Cómo calcula los tiempos", instalar: "Instalar en el móvil", datos: "Datos y créditos" };
const fullTitle = (state) => (state ? `${state} · ${SUFFIX}` : SUFFIX); // portada: «Buses en tiempo real, tranvía y Bizi · Desplázate Zaragoza | by kourtin»
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// Igual que slug() de src/app.js: las URLs del servidor y de la app deben coincidir.
const slug = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/n\.?\s*º/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "x";
const dirSlug = (r, i) => { const s = slug(r.dirs[i].headsign); return r.dirs.some((d, j) => j !== i && slug(d.headsign) === s) ? `sentido-${i + 1}` : `hacia-${s}`; };
const lineUrl = (r) => `/linea/${encodeURIComponent(r.short.toLowerCase())}`;
const posteUrl = (id) => (byCode[net.stops[id].code] === id ? `/poste/${net.stops[id].code}/${slug(net.stops[id].name)}` : `/parada/${encodeURIComponent(id)}/${slug(net.stops[id].name)}`);
const kind = (r) => (r.tram ? "Tranvía" : `Línea ${r.short}`);
const findRoute = (s) => net.routes.find((r) => r.short.toLowerCase() === String(s).toLowerCase());
const routesOf = (id) => [...new Map((byStop[id] || []).map((x) => [x.r.id, x.r])).values()];

const HOME_DESC = "Bus, tranvía y Bizi de Zaragoza: tu poste, el próximo bus en tiempo real, cuánto tarda de verdad, cómo llegar y avisos cuando llega. Muévete por Zaragoza usando el transporte público.";

// Metadatos y resumen de una ruta de la web. status 404 = no existe (no se indexa).
export function pageFor(pathname) {
  const parts = pathname.split("/").filter(Boolean).map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
  const [a, b] = parts;
  if (!a) return {
    title: "Buses en tiempo real, tranvía y Bizi", desc: HOME_DESC, canonical: "/",
    body: `<h1>${NAME}</h1><p>${esc(HOME_DESC)}</p><p><a href="/lineas">Todas las líneas</a> · <a href="/bizi">Bizi</a> · <a href="/ir">Cómo llegar</a> · <a href="/como-llegar">Destinos y barrios</a> · <a href="/info">Información</a></p>`,
    // WebSite da a Google el nombre del sitio que sale encima del título; WebApplication describe la app.
    ld: { "@context": "https://schema.org", "@graph": [
      { "@type": "WebSite", name: NAME, alternateName: ["ZGZ Desplázate", "Desplázate ZGZ"], url: "ORIGIN/", inLanguage: "es" },
      { "@type": "WebApplication", name: NAME, url: "ORIGIN/", applicationCategory: "TravelApplication", operatingSystem: "Web", offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" }, inLanguage: "es", sameAs: ["https://www.instagram.com/zgz.desplazate/"] },
    ] },
  };
  if (a === "linea") {
    const r = findRoute(b);
    if (!r) return null;
    const names = r.dirs.map((d) => d.headsign);
    // /linea/36/hacia-picarral: el sentido pedido va primero y con su propio título; si no existe, 404.
    const di = parts[2] ? r.dirs.findIndex((_, i) => dirSlug(r, i) === parts[2]) : -1, dir = r.dirs[di];
    if (/^(hacia|sentido)-/.test(parts[2] || "") && !dir) return null;
    const order = r.dirs.map((d, i) => ({ d, i })).sort((x, y) => (y.i === di) - (x.i === di));
    const ends = `${net.stops[r.dirs[0].stops[0]].name} – ${r.dirs[0].headsign}`;
    return {
      title: dir ? `${kind(r)} → ${dir.headsign}` : `${kind(r)}: ${r.long || ends}`,
      desc: dir ? `${kind(r)} de Zaragoza hacia ${dir.headsign}: ${dir.stops.length} paradas desde ${net.stops[dir.stops[0]].name}, por dónde viene y cuándo llega a tu ${r.tram ? "parada" : "poste"}.`
        : `${kind(r)} de Zaragoza${r.tram ? "" : " en tiempo real"}: recorrido ${names.join(" ↔ ")}, ${r.dirs[0].stops.length} paradas, cuándo llega a cada poste y cuánto tarda de verdad.`,
      canonical: dir ? `${lineUrl(r)}/${parts[2]}` : lineUrl(r),
      body: `<h1>${esc(kind(r))} ${dir ? `hacia ${esc(dir.headsign)}` : `· ${esc(r.long)}`}</h1>` + order.map(({ d, i }) => `<h2>Hacia ${esc(d.headsign)}</h2><ol>${d.stops.map((id) =>
        `<li><a href="${posteUrl(id)}">${esc(net.stops[id].name)}${net.stops[id].code ? ` (poste ${net.stops[id].code})` : ""}</a></li>`).join("")}</ol>
        <p><a href="${lineUrl(r)}/${dirSlug(r, i)}">Ver la línea hacia ${esc(d.headsign)} en directo</a></p>`).join(""),
      ld: { "@context": "https://schema.org", "@type": r.tram ? "TrainTrip" : "BusTrip", name: `${kind(r)} ${r.long}`, provider: { "@type": "Organization", name: r.tram ? "Tranvías de Zaragoza" : "Avanza Zaragoza" } },
    };
  }
  if (a === "poste" || a === "parada") {
    const id = a === "poste" ? byCode[b] : net.stops[b] ? b : null;
    if (!id) return null;
    const s = net.stops[id], rs = routesOf(id), tram = rs.length > 0 && rs.every((r) => r.tram), head = tram ? byStop[id][0].r.dirs[byStop[id][0].dirIdx].headsign : "", label = byCode[s.code] === id ? `Poste ${s.code}` : rs.some((r) => !r.tram) ? "Parada" : "Parada de tranvía";
    return {
      title: tram ? `Tranvía ${s.name} → ${head}` : s.code ? `${label} · ${s.name}` : s.name,
      desc: tram ? `Parada de tranvía ${s.name} (Zaragoza) hacia ${head}: próximo tranvía según horario, postes de bus al lado y cómo llegar.`
        : `${label} ${s.name} (Zaragoza): ${rs.map((r) => kind(r)).join(", ")}. Tiempo real del próximo bus, horarios y cómo llegar.`,
      canonical: posteUrl(id),
      body: `<h1>${esc(label)} · ${esc(s.name)}${tram ? ` hacia ${esc(head)}` : ""}</h1><p>Líneas que paran aquí:</p><ul>${byStop[id].map(({ r, dirIdx }) => `<li><a href="${lineUrl(r)}/${dirSlug(r, dirIdx)}">${esc(kind(r))} hacia ${esc(r.dirs[dirIdx].headsign)}</a></li>`).join("")}</ul>`,
      ld: { "@context": "https://schema.org", "@type": tram ? "TrainStation" : "BusStop", name: s.name, identifier: s.code ? String(s.code) : id, geo: { "@type": "GeoCoordinates", latitude: s.p[1], longitude: s.p[0] } },
    };
  }
  // Destinos populares y barrios: qué líneas te dejan cerca, sus postes, Bizi y enlace al planificador.
  if (a === "como-llegar" && !b) return {
    title: "Destinos y barrios",
    desc: "Qué autobuses y tranvía te llevan a la Estación Delicias, El Pilar, Puerto Venecia, Grancasa, hospitales, campus y cada barrio de Zaragoza.",
    canonical: "/como-llegar",
    body: `<h1>Cómo llegar en bus y tranvía por Zaragoza</h1><h2>Destinos populares</h2><ul>${PLACES.map((x) => `<li><a href="/como-llegar/${x.id}">${esc(x.name)}</a></li>`).join("")}</ul>
      <h2>Barrios</h2><ul>${DISTRICTS.map((x) => `<li><a href="/barrio/${slugify(x.name)}">${esc(x.name)}</a></li>`).join("")}</ul>`,
  };
  if ((a === "como-llegar" && b) || (a === "barrio" && b)) {
    const pl = a === "barrio" ? districtBySlug(b) : placeById(b);
    if (!pl) return null;
    const isB = a === "barrio", { lines, stops } = areaInfo(net, byStop, pl.p, isB ? 700 : 450);
    const bus = lines.filter((x) => !x.route.tram), tram = lines.filter((x) => x.route.tram);
    const bz = biziStations().map((s) => ({ s, d: metres(s.p, pl.p) })).filter((x) => x.d < 500).sort((x, y) => x.d - y.d).slice(0, 4);
    const listL = (arr) => arr.map((x) => `<li><a href="${lineUrl(x.route)}">${esc(kind(x.route))} · ${esc(x.route.long)}</a> — parada <a href="${posteUrl(x.stopId)}">${esc(net.stops[x.stopId].name)}${net.stops[x.stopId].code ? ` (poste ${net.stops[x.stopId].code})` : ""}</a> a ${Math.round(x.d / 10) * 10} m</li>`).join("");
    const names = [...bus.map((x) => x.route.short).slice(0, 10), ...(tram.length ? ["tranvía"] : [])].join(", ");
    return {
      title: isB ? `Bus en ${pl.name}` : `Cómo llegar a ${pl.name} en bus`,
      desc: isB ? `Líneas de bus${tram.length ? " y tranvía" : ""} que pasan por ${pl.name}, en Zaragoza: ${names}. Paradas, próximos buses en tiempo real y estaciones Bizi.`
        : `Autobuses${tram.length ? " y tranvía" : ""} que te dejan cerca de ${pl.name} (Zaragoza): ${names}. Parada más cercana de cada línea, tiempo real y Bizi.`,
      canonical: `/${a}/${b}`,
      body: `<h1>${isB ? `Bus en ${esc(pl.name)}` : `Cómo llegar a ${esc(pl.name)}`}</h1>
        ${bus.length ? `<h2>Líneas de bus</h2><ul>${listL(bus)}</ul>` : ""}${tram.length ? `<h2>Tranvía</h2><ul>${listL(tram)}</ul>` : ""}
        <h2>Paradas más cercanas</h2><ul>${stops.slice(0, 8).map((s) => `<li><a href="${posteUrl(s.id)}">${esc(net.stops[s.id].name)}</a> · ${Math.round(s.d / 10) * 10} m</li>`).join("")}</ul>
        ${bz.length ? `<h2>Bizi cerca</h2><ul>${bz.map((x) => `<li><a href="/bizi/estacion/${biziSlug(x.s)}">Bizi ${x.s.num} · ${esc(x.s.name)}</a> · ${Math.round(x.d / 10) * 10} m</li>`).join("")}</ul>` : ""}
        <p><a href="/ir?to=${pl.p[1]},${pl.p[0]}">Calcular cómo llegar desde donde estás</a> · <a href="/como-llegar">Otros destinos</a></p>`,
      ld: { "@context": "https://schema.org", "@type": "Place", name: pl.name, address: { "@type": "PostalAddress", addressLocality: "Zaragoza", addressCountry: "ES" }, geo: { "@type": "GeoCoordinates", latitude: pl.p[1], longitude: pl.p[0] } },
    };
  }
  // Estación Bizi: nº, nombre, transporte cerca (la disponibilidad en vivo la pone la app).
  if (a === "bizi" && b === "estacion" && parts[2]) {
    const num = parseInt(parts[2], 10), s = biziStations().find((x) => x.num === num);
    if (!s) return null;
    const { lines } = areaInfo(net, byStop, s.p, 300);
    return {
      title: `Bizi ${s.num} · ${s.name}`,
      desc: `Estación Bizi ${s.num} (${s.name}, Zaragoza): bicis y anclajes libres en tiempo real, estaciones cercanas y buses que paran al lado.`,
      canonical: `/bizi/estacion/${biziSlug(s)}`,
      body: `<h1>Bizi ${s.num} · ${esc(s.name)}</h1><p>Bicis y anclajes libres en tiempo real (datos abiertos del Ayuntamiento de Zaragoza).</p>
        ${lines.length ? `<h2>Buses cerca</h2><ul>${lines.slice(0, 10).map((x) => `<li><a href="${lineUrl(x.route)}">${esc(kind(x.route))}</a> en <a href="${posteUrl(x.stopId)}">${esc(net.stops[x.stopId].name)}</a> · ${Math.round(x.d / 10) * 10} m</li>`).join("")}</ul>` : ""}
        <p><a href="/bizi">Todas las estaciones Bizi</a></p>`,
      ld: { "@context": "https://schema.org", "@type": "Place", name: `Bizi ${s.num} · ${s.name}`, geo: { "@type": "GeoCoordinates", latitude: s.p[1], longitude: s.p[0] } },
    };
  }
  const simple = {
    lineas: ["Líneas de bus y tranvía", "Listado de todas las líneas de bus y tranvía de Zaragoza con su recorrido, paradas y tiempo real.",
      `<h1>Líneas de bus y tranvía de Zaragoza</h1><ul>${net.routes.map((r) => `<li><a href="${lineUrl(r)}">${esc(kind(r))} · ${esc(r.long)}</a></li>`).join("")}</ul>`],
    bizi: ["Bizi en tiempo real", "Estaciones Bizi de Zaragoza en tiempo real: bicis y anclajes libres cerca de ti o de cualquier calle.",
      `<h1>Bizi Zaragoza en tiempo real</h1><h2>Todas las estaciones</h2><ul>${[...biziStations()].sort((x, y) => x.num - y.num).map((s) => `<li><a href="/bizi/estacion/${biziSlug(s)}">Bizi ${s.num} · ${esc(s.name)}</a></li>`).join("")}</ul>`],
    ir: ["Cómo llegar", "Planifica tu trayecto en bus y tranvía por Zaragoza: opciones con transbordo, tiempo total y hora de llegada.", "<h1>Cómo llegar en bus y tranvía por Zaragoza</h1>"],
    cerca: ["Paradas cerca de ti", "Los postes de bus y tranvía más cercanos y cuándo llega el próximo, filtrando por línea.", "<h1>Paradas cerca de ti</h1>"],
    info: ["Información", "Para qué sirve Desplázate Zaragoza, qué datos guarda (ninguno personal), buzón de sugerencias y código abierto.", "<h1>Información</h1>"],
  }[a];
  if (a === "info" && b && !INFO_SECTIONS[b]) return null;
  // Las secciones de Información son la misma página con otro apartado abierto: canónica única.
  if (simple) return { title: a === "info" && INFO_SECTIONS[b] ? `${INFO_SECTIONS[b]} · Información` : simple[0], desc: simple[1], canonical: `/${a}`, body: simple[2], noindex: a === "cerca" && parts.length > 1 };
  return null;
}

let template = null;
export function renderHtml(dist, pathname, origin) {
  template ||= fs.readFileSync(path.join(dist, "index.html"), "utf8");
  const pg = pageFor(pathname);
  const p = pg || { title: "Página no encontrada", desc: HOME_DESC, canonical: "/", body: "<h1>Página no encontrada</h1><p><a href=\"/\">Ir al inicio</a></p>", noindex: true };
  const url = origin + p.canonical;
  const title = fullTitle(p.title);
  const head = `<title>${esc(title)}</title>
  <meta name="description" content="${esc(p.desc)}" />
  ${pg ? `<link rel="canonical" href="${esc(url)}" />` : ""}
  ${p.noindex ? '<meta name="robots" content="noindex" />' : '<meta name="robots" content="max-image-preview:large" />'}
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="${esc(SUFFIX)}" />
  <meta property="og:locale" content="es_ES" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(p.desc)}" />
  <meta property="og:url" content="${esc(url)}" />
  <meta property="og:image" content="${esc(origin)}/og.png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="Desplázate Zaragoza: bus, tranvía y Bizi en tiempo real" />
  <meta name="twitter:card" content="summary_large_image" />
  ${p.ld ? `<script type="application/ld+json">${JSON.stringify(p.ld).replace(/ORIGIN/g, origin).replace(/</g, "\\u003c")}</script>` : ""}`;
  const html = template.replace(/<title>[^<]*<\/title>/, () => head)
    .replace(/<p class="meta center loading-msg">[^<]*<\/p>/, () => `<div class="seo-summary">${p.body}</div><p class="meta center loading-msg">Cargando mapa y red de transporte…</p>`);
  return { status: pg ? 200 : 404, html };
}

export function sitemap(origin) {
  // lastmod = cuándo cambió de verdad la red (si dijera «hoy» siempre, Google dejaría de hacerle caso).
  const day = NET_DAY, urls = ["/", "/lineas", "/bizi", "/ir", "/como-llegar", "/info"];
  for (const x of PLACES) urls.push(`/como-llegar/${x.id}`);
  for (const x of DISTRICTS) urls.push(`/barrio/${slugify(x.name)}`);
  for (const r of net.routes) { urls.push(lineUrl(r)); r.dirs.forEach((_, i) => urls.push(`${lineUrl(r)}/${dirSlug(r, i)}`)); }
  for (const id of Object.keys(byStop)) urls.push(posteUrl(id));
  for (const s of biziStations()) if (s.num) urls.push(`/bizi/estacion/${biziSlug(s)}`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...new Set(urls)].map((u) => `<url><loc>${esc(origin + u)}</loc><lastmod>${day}</lastmod></url>`).join("\n")}\n</urlset>\n`;
}
// No se rastrean los trayectos ni los puntos del mapa de cada usuario (infinitos). El resto de ?parámetros sí: llevan
// canónica a su página, y así los enlaces compartidos (?sube=…, ?fbclid=…, ?utm_…) suman en vez de quedar bloqueados.
export const robots = (origin) => `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /ir?\nDisallow: /cerca?\n\nSitemap: ${origin}/sitemap.xml\n`;
