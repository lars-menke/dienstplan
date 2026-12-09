/* Strich-Icons (V2, Kapitel 7): 24er-Raster, 2 px Strich, currentColor.
 * Die Pfade stammen aus den Entwürfen in docs/design/.
 * icon(name, size) liefert dekoratives SVG (aria-hidden). Für Icon-Buttons
 * trägt der Button selbst das aria-label.
 */
const ICON_PATHS = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18"/><path d="M8 3v4"/><path d="M16 3v4"/>',
  calendarCheck: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18"/><path d="M8 3v4"/><path d="M16 3v4"/><path d="M8.5 15l2.2 2.2 4.8-4.7"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  more: '<circle cx="5" cy="12" r="1.8" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.8" fill="currentColor" stroke="none"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  chevronUp: '<path d="m6 15 6-6 6 6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  chevronLeft: '<path d="m15 6-6 6 6 6"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  series: '<path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/>',
  arrowRight: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
  x: '<path d="M6 6l12 12"/><path d="M18 6 6 18"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  pin: '<path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  note: '<path d="M5 4h14v16H5z"/><path d="M9 9h6"/><path d="M9 13h6"/><path d="M9 17h3"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  pencil: '<path d="M4 20h4l10.5-10.5a2.8 2.8 0 0 0-4-4L4 16v4z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="M4.9 4.9l1.4 1.4"/><path d="M17.7 17.7l1.4 1.4"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="M4.9 19.1l1.4-1.4"/><path d="M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  list: '<path d="M9 6h11"/><path d="M9 12h11"/><path d="M9 18h11"/><circle cx="4.5" cy="6" r="1.2" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="4.5" cy="18" r="1.2" fill="currentColor" stroke="none"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9.5h18"/><path d="M3 15h18"/><path d="M9.5 9.5V20"/>',
  truck: '<path d="M2.5 6.5h11v9.5h-11z"/><path d="M13.5 9.5h4l3.5 3.5v3h-7.5"/><circle cx="6.5" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  phone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 7.5v.5"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M10.8 12.2 20 3"/><path d="m17 6 3 3"/><path d="m14 9 2 2"/>',
  tags: '<circle cx="7.5" cy="7.5" r="3.5"/><circle cx="16.5" cy="7.5" r="3.5"/><circle cx="7.5" cy="16.5" r="3.5"/><circle cx="16.5" cy="16.5" r="3.5"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
  bellOff: '<path d="M8.7 5.1A6 6 0 0 1 18 11v4"/><path d="M6 11v5l-1.5 2H16"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/><path d="M3 3l18 18"/>',
  download: '<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>',
  plusSquare: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7"/><path d="M8.5 12h7"/>',
  menuDots: '<circle cx="12" cy="5" r="1.8" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.8" fill="currentColor" stroke="none"/>',
  send: '<path d="M21 3 10 14"/><path d="M21 3l-7 18-4-7-7-4z"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  share: '<path d="M12 3v12"/><path d="m7 8 5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  wifiOff: '<path d="M2 8.8a15 15 0 0 1 20 0"/><path d="M5.5 12.4a10 10 0 0 1 13 0"/><path d="M9 16a5 5 0 0 1 6 0"/><path d="M3 3l18 18"/>',
  logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5"/><path d="M5 12h11"/>',
};

function icon(name, size = 20, strokeWidth = 2) {
  const paths = ICON_PATHS[name] || '';
  return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" ` +
    `stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;
}

/** Füllt alle Elemente mit data-icon="name" (optional data-size). */
function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach(el => {
    const size = +el.dataset.size || 20;
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon, size));
    el.removeAttribute('data-icon');
  });
}

/* Fahrzeug-Piktogramme: Seitenansicht, Fahrtrichtung rechts, Raster 32×20, gleicher Strich wie oben.
 * Löschfahrzeuge mit Rollladen, TLF mit Tank, DLK mit Leiter, RW mit Kran, GW-P als Pritsche,
 * GW-L als Koffer, MTW/ELW/JF-Bus als Bus (ELW mit Antenne), KdoW als Pkw. */
const V_WHEELS = '<circle cx="8" cy="16" r="2.2"/><circle cx="24.5" cy="16" r="2.2"/>';
const V_CAB = '<path d="M21 14V6h3.6l4.4 4.6V14"/><path d="M22.8 7.8h1.2l2.6 2.8h-3.8z"/>';
const V_UNDER = '<path d="M2 14h3.6M10.4 14h11.9M26.9 14H30"/>';
const VEHICLE_PATHS = {
  LF: `${V_CAB}<path d="M2 14V5.5h19"/><path d="M8.5 6v8M15 6v8"/>${V_UNDER}${V_WHEELS}`,
  HLF: `${V_CAB}<path d="M2 14V5.5h19"/><path d="M8.5 6v8M15 6v8"/><path d="M3 3.2h16M5.5 3.2v2.3M10 3.2v2.3M14.5 3.2v2.3M19 3.2v2.3"/>${V_UNDER}${V_WHEELS}`,
  TLF: `${V_CAB}<rect x="2.5" y="5.5" width="17" height="7" rx="3.5"/><path d="M11 12.5V14"/>${V_UNDER}${V_WHEELS}`,
  DLK: `${V_CAB}<path d="M2 14v-4h19"/><path d="M4 9 29 2.5M5 11 30 4.5"/><path d="M9 7.7l.5 2M14 6.4l.5 2M19 5.1l.5 2M24 3.8l.5 2"/>${V_UNDER}${V_WHEELS}`,
  RW: `${V_CAB}<path d="M2 14V5.5h19"/><path d="M11.5 6v8"/><path d="M5 5.5V3.5l9-1.5v3"/><path d="M14 2v.8"/>${V_UNDER}${V_WHEELS}`,
  'GW-P': `${V_CAB}<path d="M2 14v-4h19"/><path d="M2 10V8.5M21 10V8.5"/><rect x="5" y="6.5" width="6" height="3.5" rx="0.8"/>${V_UNDER}${V_WHEELS}`,
  'GW-L': `${V_CAB}<rect x="2" y="3.5" width="18" height="10.5" rx="1"/><path d="M2 8h18"/>${V_UNDER}${V_WHEELS}`,
  MTW: '<path d="M2.5 14V6.5a2 2 0 0 1 2-2H21l5.5 5.2H28a1.5 1.5 0 0 1 1.5 1.5V14"/><path d="M5 7h4.5v3H5zM12 7h4.5v3H12zM19.5 7H21l2.8 3h-4.3z"/>' + V_UNDER + V_WHEELS,
  ELW: '<path d="M2.5 14V6.5a2 2 0 0 1 2-2H21l5.5 5.2H28a1.5 1.5 0 0 1 1.5 1.5V14"/><path d="M5 7h4.5v3H5zM12 7h4.5v3H12zM19.5 7H21l2.8 3h-4.3z"/><path d="M7 4.5V1M7 1h-.01"/>' + V_UNDER + V_WHEELS,
  KdoW: '<path d="M2.5 14v-3a1.5 1.5 0 0 1 1.5-1.5h2.5l3.5-4h9.5l4 4h4A1.5 1.5 0 0 1 29.5 11v3"/><path d="M10.8 7h3.7v2.5H8.6zM16.5 7h2.3l2.5 2.5h-4.8z"/>' + V_UNDER + V_WHEELS,
  'JF-Bus': '<rect x="2" y="4" width="27.5" height="10" rx="2.2"/><path d="M4.5 6.5h4v3h-4zM10.5 6.5h4v3h-4zM16.5 6.5h4v3h-4zM22.5 6.5h4.5v3h-4.5z"/>' + V_UNDER + V_WHEELS,
};

/** Piktogramm zum Fahrzeug (unbekannt → allgemeiner Lkw). Dekorativ, das Kürzel steht daneben. */
function vehicleIcon(id, width = 22) {
  const paths = VEHICLE_PATHS[id] || VEHICLE_PATHS[String(id).toUpperCase()] || VEHICLE_PATHS['GW-L'];
  const h = Math.round(width * 20 / 32);
  return `<svg class="vic" width="${width}" height="${h}" viewBox="0 0 32 20" fill="none" stroke="currentColor" ` +
    'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + paths + '</svg>';
}
