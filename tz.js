/* Taktische Zeichen für Fahrzeuge der Feuerwehr.
 * Geometrie nach der Sammlung „Taktische Zeichen“ von Jonas Köritz
 * (https://github.com/jonas-koeritz/Taktische-Zeichen), Lizenz CC BY 4.0.
 * Druckfarben: weiß gefüllt, Linien und Schrift rot. GW-P und JF-Bus nach demselben Muster ergänzt.
 * tacticalSign(kuerzel, breite, ariaLabel?) liefert ein SVG (Höhe = Breite × 172/248).
 */
(function () {
  const FRAME = 'M10,64 L10,192 L246,192 L246,64 Q128,100 10,64 Z';
  const RED = '#c62828';
  const PUMP = new Set(['HLF', 'LF', 'TLF']);
  const THREE = new Set(['HLF', 'LF', 'TLF', 'RW', 'GW-L', 'GW-P']);
  const FONT = "font-family:'Roboto Slab',Georgia,serif;font-weight:700";
  let uid = 0;
  const n = (x) => Math.round(x * 10) / 10;

  function tacticalSign(k, w, label) {
    const id = 'tz' + (++uid);
    const sw = Math.max(5, 1.3 / (w / 248));          // Linien bleiben auch klein ≥ 1,3 px
    const h = Math.round(w * 172 / 248);
    const p = [
      `<defs><clipPath id="${id}"><path d="${FRAME}"/></clipPath></defs>`,
      `<path d="${FRAME}" fill="#fff" stroke="${RED}" stroke-width="${n(2 * sw)}" clip-path="url(#${id})"/>`
    ];
    const label40 = (t, y) => `<text x="24" y="${y}" fill="${RED}" style="${FONT};font-size:40px">${t}</text>`;
    if (PUMP.has(k)) {
      p.push(`<path d="M10,128 L246,128 M156,128 L246,190 M156,128 L246,66" fill="none" stroke="${RED}" stroke-width="${n(sw)}" clip-path="url(#${id})"/>`);
      p.push(label40(k, 118));
    } else if (k === 'DLK') {
      p.push(`<path d="M125,192 l3,0 l80,-80 l20,0 l0,-20 l-20,0 l0,20" fill="none" stroke="${RED}" stroke-width="${n(sw * 1.4)}" clip-path="url(#${id})"/>`);
      p.push(label40('DLK', 122));
    } else if (k === 'RW') {
      const s2 = n(Math.max(4, sw * 0.8));
      const rope = 'M120,128 l10,0 c10,-20,58,-20,48,0 -10,20,38,20,48,0';
      p.push(label40('RW', 122));
      p.push(`<g transform="translate(-8,30)"><path d="${rope}" stroke="${RED}" stroke-width="16" fill="none"/><path d="${rope}" stroke="#fff" stroke-width="8" fill="none"/>` +
             `<rect x="60" y="116" width="60" height="22" stroke="${RED}" stroke-width="${s2}" fill="#fff"/><path d="M60,120 l-24,-10 M60,134 l-24,10" stroke="${RED}" stroke-width="${s2}" fill="none"/></g>`);
    } else {
      const fs = k.length <= 4 ? 56 : 46;
      p.push(`<text x="128" y="${fs === 56 ? 150 : 147}" text-anchor="middle" fill="${RED}" style="${FONT};font-size:${fs}px">${k}</text>`);
    }
    (THREE.has(k) ? [40, 128, 216] : [40, 216]).forEach((x) =>
      p.push(`<circle cx="${x}" cy="210" r="12" fill="#fff" stroke="${RED}" stroke-width="${n(sw)}"/>`));
    const a11y = label ? `role="img" aria-label="${label}"` : 'aria-hidden="true" focusable="false"';
    return `<svg class="tz" width="${w}" height="${h}" viewBox="4 56 248 172" ${a11y}>${p.join('')}</svg>`;
  }
  window.tacticalSign = tacticalSign;
})();
