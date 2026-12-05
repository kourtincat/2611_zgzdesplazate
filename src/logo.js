// Logo de ZGZ Desplázate: una Z de metro. La línea roja hace la Z (dos horizontales y una diagonal a 45°).
// La línea verde es la única otra diagonal: cruza la Z a 45° por sus dos transbordos (amarillos) y sale por los dos lados.
// En esos transbordos continúan también una línea azul hacia la derecha y una rosa hacia la izquierda, «más allá» del
// icono. Diseño centrado y con simetría central. Lo usan la cabecera, el inicio, el cargador y (rasterizado por
// scripts/make-icons.mjs, con las mismas medidas) los iconos y el favicon.
export const LOGO = {
  view: 100, red: "#e30613", green: "#6cb33f", pink: "#e6007e", blue: "#1e88e5", yellow: "#ffd400", stroke: 9,
  top: 30, bottom: 70, left: 30, right: 70, // la Z: 40 × 40, centrada en (50, 50): diagonal exacta a 45°
  blueTo: 96, pinkFrom: 4,                    // la azul (derecha) y la rosa (izquierda) llegan casi al borde
  greenOut: 18,                               // cuánto sale la verde más allá de cada transbordo (en diagonal)
};
const L = LOGO;
// anim: las líneas se dibujan una tras otra (cargador). bg: fondo negro redondeado (icono).
export function logoSvg({ size = 28, anim = false, bg = false, title = "ZGZ Desplázate" } = {}) {
  const s = L.stroke, cls = anim ? ' class="lg-anim"' : "";
  return `<svg${cls} viewBox="0 0 ${L.view} ${L.view}" width="${size}" height="${size}" role="img" aria-label="${title}">
  ${bg ? `<rect width="100" height="100" rx="22" fill="#0b0b0d"/>` : ""}
  <path class="lg-green" d="M${L.left - L.greenOut} ${L.bottom + L.greenOut} L${L.right + L.greenOut} ${L.top - L.greenOut}" stroke="${L.green}" stroke-width="${s}" stroke-linecap="round" fill="none" pathLength="1"/>
  <path class="lg-blue" d="M${L.right} ${L.top} H${L.blueTo}" stroke="${L.blue}" stroke-width="${s}" stroke-linecap="round" fill="none" pathLength="1"/>
  <path class="lg-pink" d="M${L.pinkFrom} ${L.bottom} H${L.left}" stroke="${L.pink}" stroke-width="${s}" stroke-linecap="round" fill="none" pathLength="1"/>
  <path class="lg-red" d="M${L.left} ${L.top} H${L.right} L${L.left} ${L.bottom} H${L.right}" stroke="${L.red}" stroke-width="${s}" stroke-linecap="round" stroke-linejoin="round" fill="none" pathLength="1"/>
  <circle class="lg-st" cx="${L.left}" cy="${L.top}" r="5.5" fill="#fff" stroke="#000" stroke-width="3"/>
  <circle class="lg-st" cx="${L.right}" cy="${L.bottom}" r="5.5" fill="#fff" stroke="#000" stroke-width="3"/>
  <circle class="lg-x" cx="${L.right}" cy="${L.top}" r="6.5" fill="${L.yellow}" stroke="#000" stroke-width="3"/>
  <circle class="lg-x" cx="${L.left}" cy="${L.bottom}" r="6.5" fill="${L.yellow}" stroke="#000" stroke-width="3"/>
</svg>`;
}
