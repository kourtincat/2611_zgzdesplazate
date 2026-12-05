// Iconos de la app: pictogramas de trazo grueso (3 px sobre 24), extremos redondeados y geometría simple, al estilo
// de la señalética de transporte. Heredan el color del texto (currentColor). ic("near") devuelve el <svg>.
const P = {
  near: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/>',
  locate: '<circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="1.5"/>',
  lines: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  route: '<path d="M5 19v-5a4 4 0 0 1 4-4h10M15 6l4 4-4 4"/>',
  bizi: '<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h5l3 7M10 9l3 7M13 5h3"/>',
  poste: '<path d="M12 21V11"/><rect x="6" y="3" width="12" height="8" rx="1.5"/><path d="M9 7h6"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.8-4.4 4.2 1.1 6L12 16.8 6.5 19.6l1.1-6L3.2 9.4l6.1-.8Z"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/>',
  back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  alert: '<path d="M12 3 22 20H2Z"/><path d="M12 10v4M12 17v.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/>',
  recenter: '<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/><circle cx="12" cy="12" r="2.5"/>',
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9Z"/>',
  hash: '<path d="M9 4 7 20M17 4l-2 16M4 9h16M3 15h16"/>',
};
export const ic = (name, size = 22, extra = "") =>
  `<svg class="ic ic-${name}" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"${extra}>${P[name] || ""}</svg>`;
// Pictograma sobre cuadro de color (accesos del inicio): fondo del color y glifo en blanco o negro.
export const tile = (name, bg, fg = "#fff") => `<span class="ic-tile" style="background:${bg};color:${fg}">${ic(name, 22)}</span>`;
