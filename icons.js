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
  // gespiegelt: fährt nach links wie die Fahrzeug-Piktogramme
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
  // Piktogramme (Claude-Canvas „Piktogramme Dienstplan“): 24er-Raster, 1 px Strich, Fahrerhaus rechts
  fzHLF: '<path d="M1.5 3.5h18"/><path d="M1.5 5.5h18"/><path d="M3 3.5v2"/><path d="M5.5 3.5v2"/><path d="M8 3.5v2"/><path d="M10.5 3.5v2"/><path d="M13 3.5v2"/><path d="M15.5 3.5v2"/><path d="M18 3.5v2"/><path d="M2 16.5V7.75A.75.75 0 0 1 2.75 7h11.75V8.5h4.2a1 1 0 0 1 .8.4l2.6 3.5a1 1 0 0 1 .2.6v3.9h-2a2.5 2.5 0 0 0-5 0h-6a2.5 2.5 0 0 0-5 0z"/><path d="M15.8 9.8h2.6l1.9 2.6h-4.5z"/><path d="M20 8.5V7.5h1v1"/><rect x="3.2" y="8.5" width="4.8" height="4.5" rx=".5"/><path d="M3.2 10.75h4.8"/><rect x="9.2" y="8.5" width="4.1" height="4.5" rx=".5"/><path d="M9.2 10.75h4.1"/><circle cx="6.5" cy="17" r="2"/><circle cx="6.5" cy="17" r=".5" fill="currentColor"/><circle cx="17.5" cy="17" r="2"/><circle cx="17.5" cy="17" r=".5" fill="currentColor"/>', // HLF – Hilfeleistungs-Löschfahrzeug
  fzLF: '<path d="M2 16.5V7.75A.75.75 0 0 1 2.75 7h11.75V8.5h4.2a1 1 0 0 1 .8.4l2.6 3.5a1 1 0 0 1 .2.6v3.9h-2a2.5 2.5 0 0 0-5 0h-6a2.5 2.5 0 0 0-5 0z"/><path d="M15.8 9.8h2.6l1.9 2.6h-4.5z"/><path d="M16.2 8.5V7.5h1.8v1"/><rect x="3.2" y="8.5" width="4.8" height="4.5" rx=".5"/><path d="M3.2 10.75h4.8"/><rect x="9.2" y="8.5" width="4.1" height="4.5" rx=".5"/><path d="M9.2 10.75h4.1"/><circle cx="6.5" cy="17" r="2"/><circle cx="6.5" cy="17" r=".5" fill="currentColor"/><circle cx="17.5" cy="17" r="2"/><circle cx="17.5" cy="17" r=".5" fill="currentColor"/>', // LF – Löschgruppenfahrzeug
  fzTLF: '<path d="M2 16.5V7.75A.75.75 0 0 1 2.75 7h11.75V8.5h4.2a1 1 0 0 1 .8.4l2.6 3.5a1 1 0 0 1 .2.6v3.9h-2a2.5 2.5 0 0 0-5 0h-6a2.5 2.5 0 0 0-5 0z"/><path d="M15.8 9.8h2.6l1.9 2.6h-4.5z"/><path d="M16.2 8.5V7.5h1.8v1"/><rect x="3.2" y="8.5" width="10" height="4.5" rx="2.25"/><path d="M5 7V5.8h2.5V7"/><path d="M12 7V5.5"/><path d="M11 5.5h2"/><path d="M12 5.5l3.5-2"/><circle cx="6.5" cy="17" r="2"/><circle cx="6.5" cy="17" r=".5" fill="currentColor"/><circle cx="17.5" cy="17" r="2"/><circle cx="17.5" cy="17" r=".5" fill="currentColor"/>', // TLF – Tanklöschfahrzeug
  fzDLK: '<path d="M2 16.5V11.75A.75.75 0 0 1 2.75 11h11.75V8.5h4.2a1 1 0 0 1 .8.4l2.6 3.5a1 1 0 0 1 .2.6v3.9h-2a2.5 2.5 0 0 0-5 0h-6a2.5 2.5 0 0 0-5 0z"/><path d="M15.8 9.8h2.6l1.9 2.6h-4.5z"/><path d="M16.2 8.5V7.5h1.8v1"/><path d="M3.5 11V9.5h4V11"/><path d="M5 9 16.5 2"/><path d="M6 10.7 17.5 3.7"/><path d="M7.3 7.6 8.3 9.3"/><path d="M9.6 6.2 10.6 7.9"/><path d="M11.9 4.8 12.9 6.5"/><path d="M14.2 3.4 15.2 5.1"/><path d="M17 1.2h3.8v3.3H18"/><path d="M3.5 13h9"/><circle cx="6.5" cy="17" r="2"/><circle cx="6.5" cy="17" r=".5" fill="currentColor"/><circle cx="17.5" cy="17" r="2"/><circle cx="17.5" cy="17" r=".5" fill="currentColor"/>', // DLK – Drehleiter mit Korb
  fzRW: '<path d="M3.5 7V3"/><path d="M1.8 2.5h3.4"/><path d="M6.5 7V5.5h7V7"/><path d="M2 16.5V7.75A.75.75 0 0 1 2.75 7h11.75V8.5h4.2a1 1 0 0 1 .8.4l2.6 3.5a1 1 0 0 1 .2.6v3.9h-2a2.5 2.5 0 0 0-5 0h-6a2.5 2.5 0 0 0-5 0z"/><path d="M15.8 9.8h2.6l1.9 2.6h-4.5z"/><path d="M16.2 8.5V7.5h1.8v1"/><rect x="3.2" y="8.5" width="4.8" height="4.5" rx=".5"/><path d="M3.2 10.75h4.8"/><rect x="9.2" y="8.5" width="4.1" height="4.5" rx=".5"/><path d="M9.2 10.75h4.1"/><path d="M22 14.5h.8"/><circle cx="6.5" cy="17" r="2"/><circle cx="6.5" cy="17" r=".5" fill="currentColor"/><circle cx="17.5" cy="17" r="2"/><circle cx="17.5" cy="17" r=".5" fill="currentColor"/>', // RW – Rüstwagen
  fzMTW: '<path d="M2 16.5V8a1.5 1.5 0 0 1 1.5-1.5h11.2a1.5 1.5 0 0 1 1.1.5l3.7 4 1.6.5a1.2 1.2 0 0 1 .9 1.1v3.9h-2a2.5 2.5 0 0 0-5 0h-6a2.5 2.5 0 0 0-5 0z"/><rect x="3.5" y="8" width="3.8" height="3.2" rx=".5"/><rect x="8.5" y="8" width="3.8" height="3.2" rx=".5"/><path d="M13.5 8h1.1l2.9 3.2h-4z"/><path d="M10.5 6.5v-1h2v1"/><path d="M2 13h20"/><circle cx="6.5" cy="17" r="2"/><circle cx="6.5" cy="17" r=".5" fill="currentColor"/><circle cx="17.5" cy="17" r="2"/><circle cx="17.5" cy="17" r=".5" fill="currentColor"/>', // MTW – Mannschaftstransportwagen
  fzELW: '<path d="M2 16.5V8a1.5 1.5 0 0 1 1.5-1.5h11.2a1.5 1.5 0 0 1 1.1.5l3.7 4 1.6.5a1.2 1.2 0 0 1 .9 1.1v3.9h-2a2.5 2.5 0 0 0-5 0h-6a2.5 2.5 0 0 0-5 0z"/><path d="M4.5 6.5V2"/><path d="M7 6.5V3.5"/><circle cx="4.5" cy="2" r=".6" fill="currentColor"/><rect x="9" y="8" width="3.5" height="3.2" rx=".5"/><path d="M13.5 8h1.1l2.9 3.2h-4z"/><path d="M2 13h20"/><path d="M4 10h3"/><circle cx="6.5" cy="17" r="2"/><circle cx="6.5" cy="17" r=".5" fill="currentColor"/><circle cx="17.5" cy="17" r="2"/><circle cx="17.5" cy="17" r=".5" fill="currentColor"/>', // ELW – Einsatzleitwagen
  fzKdoW: '<path d="M2 16.5v-3.2a1 1 0 0 1 .6-.9L5 11.5l2.3-3.6a1 1 0 0 1 .8-.4h7.4a1 1 0 0 1 .8.4l2.7 3.6 2.3.6a1 1 0 0 1 .7 1v3.9h-2a2.5 2.5 0 0 0-5 0h-6a2.5 2.5 0 0 0-5 0z"/><path d="M8.4 8.8h3.1v2.7H6.7z"/><path d="M13 8.8h2.4l2 2.7H13z"/><path d="M10 7.5v-1h4v1"/><path d="M12.2 13h1.5"/><circle cx="6.5" cy="17" r="2"/><circle cx="6.5" cy="17" r=".5" fill="currentColor"/><circle cx="17.5" cy="17" r="2"/><circle cx="17.5" cy="17" r=".5" fill="currentColor"/>', // KdoW – Kommandowagen
  fzGWP: '<path d="M2 16.5V12h12.5V8.5h4.2a1 1 0 0 1 .8.4l2.6 3.5a1 1 0 0 1 .2.6v3.9h-2a2.5 2.5 0 0 0-5 0h-6a2.5 2.5 0 0 0-5 0z"/><path d="M15.8 9.8h2.6l1.9 2.6h-4.5z"/><path d="M16.2 8.5V7.5h1.8v1"/><path d="M2 14h12.5"/><rect x="3" y="7" width="4.8" height="5" rx=".5"/><path d="M3 9.5h4.8"/><rect x="8.8" y="9" width="4.7" height="3" rx=".5"/><path d="M11.15 9v3"/><circle cx="6.5" cy="17" r="2"/><circle cx="6.5" cy="17" r=".5" fill="currentColor"/><circle cx="17.5" cy="17" r="2"/><circle cx="17.5" cy="17" r=".5" fill="currentColor"/>', // GW-P – Gerätewagen Pritsche
  fzGWL: '<path d="M2 16.5V4.75A.75.75 0 0 1 2.75 4h11.75V8.5h4.2a1 1 0 0 1 .8.4l2.6 3.5a1 1 0 0 1 .2.6v3.9h-2a2.5 2.5 0 0 0-5 0h-6a2.5 2.5 0 0 0-5 0z"/><path d="M15.8 9.8h2.6l1.9 2.6h-4.5z"/><path d="M16.2 8.5V7.5h1.8v1"/><path d="M2 10h12.5"/><path d="M4 6h8.5"/><path d="M4 7.8h5"/><path d="M1 9.5v5"/><circle cx="6.5" cy="17" r="2"/><circle cx="6.5" cy="17" r=".5" fill="currentColor"/><circle cx="17.5" cy="17" r="2"/><circle cx="17.5" cy="17" r=".5" fill="currentColor"/>', // GW-L – Gerätewagen Logistik
  fzJFBus: '<path d="M2 16.5V6.5A1.5 1.5 0 0 1 3.5 5h16a2 2 0 0 1 2 1.8l.5 4.2v3.9h-2a2.5 2.5 0 0 0-5 0h-6a2.5 2.5 0 0 0-5 0z"/><rect x="3.5" y="6.5" width="3.8" height="4" rx=".5"/><rect x="8.3" y="6.5" width="3.8" height="4" rx=".5"/><rect x="13.1" y="6.5" width="2.9" height="4" rx=".5"/><path d="M17.2 6.5h2.6l.6 4h-3.2z"/><path d="M2 12.5h20"/><circle cx="6.5" cy="17" r="2"/><circle cx="6.5" cy="17" r=".5" fill="currentColor"/><circle cx="17.5" cy="17" r="2"/><circle cx="17.5" cy="17" r=".5" fill="currentColor"/>', // JF-Bus – Bus der Jugendfeuerwehr
  navDienstplan: '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M3 9.5h18"/><path d="M8 3v3"/><path d="M16 3v3"/><circle cx="6.5" cy="7" r=".5" fill="currentColor"/><path d="M8.5 15l2.3 2.3 4.7-4.6"/>', // Dienstplan (Reiter)
  navFahrzeuge: '<path d="M3 5q9 3.5 18 0v11H3z"/><circle cx="6.5" cy="18.8" r="1.6"/><circle cx="12" cy="18.8" r="1.6"/><circle cx="17.5" cy="18.8" r="1.6"/><path d="M3 11h18"/><path d="M15 11l6-4.5"/><path d="M15 11l6 5"/>', // Fahrzeuge (Reiter), angelehnt an das taktische Zeichen
  navMehr: '<circle cx="12" cy="12" r="9"/><circle cx="7.8" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="16.2" cy="12" r="1.2" fill="currentColor" stroke="none"/>', // Mehr (Reiter)
  viewListe: '<rect x="3" y="3.5" width="18" height="7.5" rx="2"/><rect x="5" y="5.25" width="4" height="4" rx="1"/><path d="M11 6.2h7"/><path d="M11 8.5h4.5"/><rect x="3" y="13" width="18" height="7.5" rx="2"/><rect x="5" y="14.75" width="4" height="4" rx="1"/><path d="M11 15.7h7"/><path d="M11 18h4.5"/>', // Liste (Ansicht)
  viewWoche: '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M3 9.5h18"/><path d="M8 3v3"/><path d="M16 3v3"/><path d="M9 9.5V21"/><path d="M15 9.5V21"/><rect x="10.6" y="12" width="2.8" height="4" rx=".7" fill="currentColor" stroke="none"/><rect x="16.6" y="14.5" width="2.8" height="3.5" rx=".7" fill="currentColor" stroke="none"/>', // Woche (Ansicht)
  viewTabelle: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 8.5h18"/><path d="M3 12.3h18"/><path d="M3 16.1h18"/><path d="M8.5 4v16"/><path d="M14.5 8.5V20"/><path d="M10.5 6.25h2"/><path d="M16.5 6.25h2"/>', // Tabelle (Ansicht)
  katUebung: '<path d="M4 15.5a8 7.5 0 0 1 16 0"/><path d="M2.5 15.5h17.5l1.5 2.5"/><path d="M6 12.3h12"/><path d="M5.5 15.5v2.2a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.2"/>', // Kategorie Übung
  katBesprechung: '<path d="M3 5.5A1.5 1.5 0 0 1 4.5 4h9A1.5 1.5 0 0 1 15 5.5v5a1.5 1.5 0 0 1-1.5 1.5H8l-3 2.5V12h-.5A1.5 1.5 0 0 1 3 10.5z"/><circle cx="6.3" cy="8" r=".8" fill="currentColor" stroke="none"/><circle cx="9" cy="8" r=".8" fill="currentColor" stroke="none"/><circle cx="11.7" cy="8" r=".8" fill="currentColor" stroke="none"/><path d="M17.5 9h2A1.5 1.5 0 0 1 21 10.5v5a1.5 1.5 0 0 1-1.5 1.5H19v2.5L16 17h-5.5A1.5 1.5 0 0 1 9 15.5V14.5"/><path d="M12.5 14.5h5"/>', // Kategorie Besprechung
  katTradition: '<path d="M5 21.5V4.5"/><circle cx="5" cy="3" r="1.2"/><path d="M3 21.5h4"/><path d="M5 5.5c2.5-1.2 4.5 1.2 7 0s4.5-1.2 7 0v7c-2.5-1.2-4.5 1.2-7 0s-4.5-1.2-7 0"/><circle cx="12" cy="9" r="1.8"/>', // Kategorie Tradition
};

/** Füllung für den aktiven Zustand (leichte Fläche hinter dem Strich). */
const ICON_FILLS = {
  navDienstplan: '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/>',
  navFahrzeuge: '<path d="M3 5q9 3.5 18 0v11H3z"/>',
  navMehr: '<circle cx="12" cy="12" r="9"/>',
  viewListe: '<rect x="3" y="3.5" width="18" height="7.5" rx="2"/><rect x="3" y="13" width="18" height="7.5" rx="2"/>',
  viewWoche: '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/>',
  viewTabelle: '<path d="M3 6.5A2.5 2.5 0 0 1 5.5 4h13A2.5 2.5 0 0 1 21 6.5v2H3z"/>',
};

/** icon(name, size, opts): opts = Strichstärke (Zahl) oder { strokeWidth, filled }.
 * filled legt die Fläche aus ICON_FILLS hinter den Strich (Klasse ic-fill; sichtbar nur bei aria-current/aria-pressed, siehe app.css). */
function icon(name, size = 20, opts) {
  const o = typeof opts === 'number' ? { strokeWidth: opts } : (opts || {});
  const strokeWidth = o.strokeWidth || 1.5;
  const fill = o.filled && ICON_FILLS[name] ? `<g class="ic-fill" fill="currentColor" fill-opacity=".22" stroke="none">${ICON_FILLS[name]}</g>` : '';
  const paths = ICON_PATHS[name] || '';
  return `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" ` +
    `stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${fill}${paths}</svg>`;
}

/** Füllt alle Elemente mit data-icon="name" (optional data-size). */
function hydrateIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach(el => {
    const size = +el.dataset.size || 20;
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon, size, { filled: 'filled' in el.dataset }));
    el.removeAttribute('data-filled');
    el.removeAttribute('data-icon');
  });
}

/** Piktogramm-Typ → Strich-Icon (Reserve; in der App stehen Fahrzeuge als taktische Zeichen, tz.js). */
const VEHICLE_ICON = { 'HLF': 'fzHLF', 'LF': 'fzLF', 'TLF': 'fzTLF', 'DLK': 'fzDLK', 'RW': 'fzRW', 'MTW': 'fzMTW', 'ELW': 'fzELW', 'KdoW': 'fzKdoW', 'GW-P': 'fzGWP', 'GW-L': 'fzGWL', 'JF-Bus': 'fzJFBus' };
/** Kategorie → Icon-Name. Vom Admin neu angelegte Kategorien haben kein Piktogramm. */
const CATEGORY_ICON = { 'Übung': 'katUebung', 'Besprechung': 'katBesprechung', 'Tradition': 'katTradition' };

