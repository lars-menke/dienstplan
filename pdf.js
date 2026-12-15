/* PDF-Export des Dienstplans – für alle, die ohne App planen („Offliner“).
 * Erzeugt im Browser ein A4-PDF mit Kopf (Logo + Schriftzug), Terminen nach Monaten und Fußzeile.
 * jsPDF + AutoTable liegen in vendor/ und werden erst beim ersten Export geladen
 * (wie SheetJS beim Import; nicht im Service-Worker-Vorabspeicher).
 */

const PDF_LIBS = ['vendor/jspdf.umd.min.js', 'vendor/jspdf.plugin.autotable.min.js'];
const PDF_LOGO = 'icon-512.png';
const PDF_RED = [198, 40, 40];

function pdfLoadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Der PDF-Baustein konnte nicht geladen werden. Bist du online?'));
    document.head.appendChild(s);
  });
}

async function pdfLoad() {
  if (!(window.jspdf && window.jspdf.jsPDF)) await pdfLoadScript(PDF_LIBS[0]);
  const probe = new window.jspdf.jsPDF();
  if (typeof probe.autoTable !== 'function') await pdfLoadScript(PDF_LIBS[1]);
  return window.jspdf.jsPDF;
}

/* ---------- Auswahl ---------- */

function pdfRanges() {
  const t = todayIso();
  const y = +t.slice(0, 4);
  const d = toDate(t);
  const first = (yy, mm) => toIso(new Date(yy, mm, 1));
  const last = (yy, mm) => toIso(new Date(yy, mm + 1, 0));
  const mName = (yy, mm) => new Date(yy, mm, 1).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
  const m = d.getMonth();
  return [
    { key: 'month', label: mName(y, m), from: first(y, m), to: last(y, m) },
    { key: 'next', label: mName(y, m + 1), from: first(y, m + 1), to: last(y, m + 1) },
    { key: 'three', label: 'Nächste 3 Monate', from: t, to: last(y, m + 2) },
    { key: 'rest', label: `Rest ${y} (ab heute)`, from: t, to: `${y}-12-31` },
    { key: 'year', label: `Jahr ${y}`, from: `${y}-01-01`, to: `${y}-12-31` },
    { key: 'nextyear', label: `Jahr ${y + 1}`, from: `${y + 1}-01-01`, to: `${y + 1}-12-31` },
    { key: 'custom', label: 'Eigener Zeitraum …' },
  ];
}

const KEY_PDF = 'dienstplan.pdfFilter'; // { series: bool, without: [Einheiten-IDs] } – zuletzt gewählt, nur dieses Gerät

function pdfPrefs() {
  try { const p = JSON.parse(store.get(KEY_PDF) || '{}'); return { series: !!p.series, without: Array.isArray(p.without) ? p.without : [] }; }
  catch (e) { return { series: false, without: [] }; }
}

function openPdfSheet() {
  const ranges = pdfRanges();
  const cats = state.categoryList || [];
  const prefs = pdfPrefs();
  let units = unitIds().filter(id => !prefs.without.includes(id)); // gewählte Einheiten
  openSheet(`<div class="sheet-scroll">
      ${grip}
      <div class="sheet-head"><div><h2 id="sheetTitle">Dienstplan als PDF</h2>
        <p class="sub">Zum Ausdrucken oder Weiterschicken – z. B. für alle ohne App.</p></div>${closeBtn()}</div>
      <label class="field">Zeitraum<select id="pdfRange">${ranges.map((r, i) => `<option value="${r.key}" ${i === 1 && todayIso().slice(8) > '20' ? 'selected' : i === 0 && todayIso().slice(8) <= '20' ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}</select></label>
      <div class="grid2" id="pdfCustom" hidden>
        <label class="field">von<input type="date" id="pdfFrom" value="${todayIso()}"></label>
        <label class="field">bis<input type="date" id="pdfTo" value="${addDays(todayIso(), 30)}"></label>
      </div>
      <label class="field">Kategorie<select id="pdfCat"><option value="">Alle Kategorien</option>${cats.map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('')}</select></label>
      <label class="switch-row">
        <span>Abgesagte und verschobene mitdrucken<small class="switch-sub">grau, mit Hinweis „Abgesagt“ bzw. neuem Datum</small></span>
        <span class="switch"><input type="checkbox" id="pdfInactive" role="switch" checked><span class="track"></span><span class="knob"></span></span>
      </label>
      <label class="switch-row">
        <span>Serientermine mitdrucken<small class="switch-sub">z. B. Kleine Schleife, Probealarm</small></span>
        <span class="switch"><input type="checkbox" id="pdfSeries" role="switch" ${prefs.series ? 'checked' : ''}><span class="track"></span><span class="knob"></span></span>
      </label>
      ${unitIds().length ? `<fieldset class="group-set"><legend>Einheiten</legend>
        <p class="small-note">Nur Termine der gewählten Einheiten – Termine für alle sind immer dabei.</p>
        <div id="pdfUnits">${unitChipGroups(units, 'pdfunit', true)}</div></fieldset>` : ''}
      <label class="switch-row">
        <span>Beschreibung mitdrucken<small class="switch-sub">kleiner unter dem Termin</small></span>
        <span class="switch"><input type="checkbox" id="pdfDesc" role="switch" checked><span class="track"></span><span class="knob"></span></span>
      </label>
      <p class="small-note" id="pdfCount" aria-live="polite"></p>
    </div>
    <div class="sheet-foot">
      <button class="btn small" type="button" data-close style="flex:1">Abbrechen</button>
      <button class="btn primary" type="button" id="pdfGo" style="flex:2">${icon('share', 20)}PDF erstellen</button>
    </div>`);
  bindClose();
  const pick = () => {
    const key = $('#pdfRange').value;
    $('#pdfCustom').hidden = key !== 'custom';
    const r = key === 'custom' ? { label: '', from: $('#pdfFrom').value, to: $('#pdfTo').value } : ranges.find(x => x.key === key);
    if (key === 'custom') r.label = `${r.from ? fmt(r.from, { day: '2-digit', month: '2-digit', year: 'numeric' }) : '…'} – ${r.to ? fmt(r.to, { day: '2-digit', month: '2-digit', year: 'numeric' }) : '…'}`;
    const all = unitIds();
    return Object.assign({}, r, { cat: $('#pdfCat').value, inactive: $('#pdfInactive').checked, desc: $('#pdfDesc').checked,
      series: $('#pdfSeries').checked, units: units.length === all.length ? null : units.slice() });
  };
  const count = () => {
    const o = pick();
    const n = pdfEvents(o).length;
    $('#pdfCount').textContent = o.from && o.to ? `${n} ${n === 1 ? 'Termin' : 'Termine'} im PDF` : 'Bitte Zeitraum wählen.';
    $('#pdfGo').disabled = !n;
  };
  ['#pdfRange', '#pdfFrom', '#pdfTo', '#pdfCat', '#pdfInactive', '#pdfSeries'].forEach(id => $(id).addEventListener('change', count));
  const save = () => store.set(KEY_PDF, JSON.stringify({ series: $('#pdfSeries').checked, without: unitIds().filter(id => !units.includes(id)) }));
  $('#pdfSeries').addEventListener('change', save);
  if ($('#pdfUnits')) $('#pdfUnits').addEventListener('click', e => {
    const g = e.target.closest('[data-ugroup]');
    const b = e.target.closest('[data-pdfunit]');
    if (!g && !b) return;
    let focus;
    if (g) {
      const grp = state.unitGroups.find(x => x.id === g.dataset.ugroup);
      const ids = grp ? grp.items.map(it => it.id) : [];
      const all = ids.every(id => units.includes(id));
      units = all ? units.filter(x => !ids.includes(x)) : units.concat(ids.filter(id => !units.includes(id)));
      focus = `[data-ugroup="${CSS.escape(g.dataset.ugroup)}"]`;
    } else {
      const id = b.dataset.pdfunit;
      units = units.includes(id) ? units.filter(x => x !== id) : units.concat(id);
      focus = `[data-pdfunit="${CSS.escape(id)}"]`;
    }
    $('#pdfUnits').innerHTML = unitChipGroups(units, 'pdfunit', true);
    const again = $(`#pdfUnits ${focus}`);
    if (again) again.focus();
    save();
    count();
  });
  count();
  $('#pdfGo').onclick = async () => {
    const btn = $('#pdfGo');
    const label = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="spin"></span>PDF wird erstellt…';
    try {
      const o = pick();
      const { blob, name } = await pdfBuild(pdfEvents(o), o);
      await pdfDeliver(blob, name);
      closeSheet();
    } catch (e) {
      toast(e.message || 'PDF konnte nicht erstellt werden.', true);
      btn.disabled = false;
      btn.innerHTML = label;
    }
  };
}

/** Termine im Zeitraum (Serien: jedes Vorkommen im Zeitraum), sortiert. */
function pdfEvents(o) {
  if (!o.from || !o.to || o.from > o.to) return [];
  const out = [];
  for (const ev of state.events) {
    if (!ev.eventId) continue;
    if (o.cat && (ev.category || '').toLowerCase() !== o.cat.toLowerCase()) continue;
    if (!o.inactive && ev.status !== S.AKTIV) continue;
    if (ev.status === S.LOESCHEN) continue;
    if (!o.series && ev.recurring) continue;
    if (o.units) { const u = evUnits(ev); if (u.length && !u.some(id => o.units.includes(id))) continue; }
    if (ev.recurring && ev.recurrence) {
      pdfOccurrences(ev, o.from, o.to).forEach(d => out.push(Object.assign({}, ev, { date: d, endDate: d })));
      continue;
    }
    const end = ev.endDate || ev.date;
    if (ev.date > o.to || end < o.from) continue;
    out.push(ev);
  }
  return out.sort((a, b) => (a.date + (a.allDay ? '' : a.start || '')).localeCompare(b.date + (b.allDay ? '' : b.start || '')));
}

/** Vorkommen einer Serie im Zeitraum – für die Regeln, die das Formular kennt; sonst nur der erste Termin. */
function pdfOccurrences(ev, from, to) {
  const rep = parseRule(ev.recurrence, ev.date);
  if (rep.freq === 'CUSTOM' || rep.freq === 'NONE') return ev.date >= from && ev.date <= to ? [ev.date] : [];
  const out = [];
  let count = 0;
  const limit = rep.end === 'until' && rep.until ? rep.until : '9999-12-31';
  for (let d = ev.date, i = 0; d <= to && d <= limit && i < 4000; d = addDays(d, 1), i++) {
    if (!pdfMatches(rep, ev.date, d)) continue;
    count++;
    if (rep.end === 'count' && count > rep.count) break;
    if (d >= from) out.push(d);
  }
  return out;
}

function pdfMatches(rep, start, d) {
  const a = toDate(start), b = toDate(d);
  const days = Math.round((b - a) / 86400000);
  const months = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth();
  switch (rep.freq) {
    case 'DAILY': return days % rep.interval === 0;
    case 'WEEKLY': return rep.days.includes(b.getDay()) && Math.floor((Math.round((toDate(weekStart(d)) - toDate(weekStart(start))) / 86400000)) / 7) % rep.interval === 0;
    case 'MONTHLY': return months % rep.interval === 0 && repMatches(rep, d);
    case 'YEARLY': return b.getMonth() === a.getMonth() && b.getDate() === a.getDate() && (b.getFullYear() - a.getFullYear()) % rep.interval === 0;
    default: return false;
  }
}

/* ---------- PDF bauen ---------- */

/** Kopf als Bild: Logo + „DIENSTPLAN“ + „AchtzehnZwo“ in den Schriften der App. */
async function pdfHeaderImage() {
  try { await Promise.all([document.fonts.load('80px "Permanent Marker"'), document.fonts.load('600 40px "Barlow Condensed"')]); } catch (e) { /* Ersatzschrift */ }
  const logo = await new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = PDF_LOGO;
  });
  const c = document.createElement('canvas');
  c.width = 1400; c.height = 240;
  const g = c.getContext('2d');
  let x = 0;
  if (logo) { g.drawImage(logo, 0, 20, 200, 200); x = 240; }
  g.fillStyle = '#4a4a4a';
  g.font = '600 46px "Barlow Condensed", Arial, sans-serif';
  if ('letterSpacing' in g) g.letterSpacing = '14px';
  g.fillText('DIENSTPLAN', x + 4, 82);
  if ('letterSpacing' in g) g.letterSpacing = '0px';
  g.fillStyle = '#c62828';
  g.font = '110px "Permanent Marker", "Arial Black", sans-serif';
  g.fillText('AchtzehnZwo', x, 200);
  return { data: c.toDataURL('image/png'), ratio: c.width / c.height };
}

function pdfTime(ev) {
  if (ev.allDay) return 'ganztägig';
  return ev.end ? `${ev.start}–${ev.end}` : ev.start || '';
}

function pdfHex(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : null;
}

async function pdfBuild(events, o) {
  const JsPDF = await pdfLoad();
  const head = await pdfHeaderImage();
  const doc = new JsPDF({ unit: 'mm', format: 'a4', compress: true });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 14;
  const stand = `Stand: ${new Date().toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })}, ${new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr`;
  doc.setProperties({ title: `Dienstplan – ${o.label}`, subject: 'Dienstplan AchtzehnZwo', creator: 'Dienstplan-App' });

  // Kopf (nur Seite 1)
  const hH = 16.5; // Kopfbild-Höhe in mm
  doc.addImage(head.data, 'PNG', M, 10, hH * head.ratio, hH);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(27, 27, 27);
  doc.text(`Termine ${o.label}`, W - M, 17.5, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(95, 95, 95);
  const without = o.units ? unitIds().filter(id => !o.units.includes(id)).map(unitName) : [];
  const sub = [o.cat ? `Kategorie: ${o.cat}` : 'Alle Kategorien', `${events.length} ${events.length === 1 ? 'Termin' : 'Termine'}`].join(' · ');
  const sub2 = [o.series ? '' : 'ohne Serientermine', without.length ? `ohne ${without.length > 3 ? `${without.length} Einheiten` : without.join(', ')}` : ''].filter(Boolean).join(' · ');
  doc.text(sub, W - M, 23, { align: 'right' });
  if (sub2) doc.text(sub2, W - M, 27, { align: 'right' });
  doc.setDrawColor(...PDF_RED);
  doc.setLineWidth(0.8);
  doc.line(M, 30, W - M, 30);

  // Termine nach Monaten. Die Seiten teilt der Export selbst auf (nicht AutoTable), damit
  // – ein Tag nie getrennt wird,
  // – ein Monat oben auf einer neuen Seite beginnt, wenn er dort ganz Platz hätte und hier nur noch wenig frei ist,
  // – nie ein Monatsname mit weniger als drei Terminen am Seitenende steht und eine Fortsetzung
  //   („Februar 2027 (Fortsetzung)“) mindestens drei Termine hat.
  const COLS = { date: 21, time: 23, cat: 33 };
  const TW = W - 2 * M - COLS.date - COLS.time - COLS.cat; // Breite „Termin“
  const PAD = 1.6;
  const lh = pt => pt * 1.15 * 25.4 / 72; // Zeilenhöhe in mm
  const top = 16, bottom = 18;
  const HEAD_H = 10.6;
  const MIN = 3;
  const catRgb = name => {
    const entry = (state.categoryList || []).find(c => c.name.toLowerCase() === String(name || '').toLowerCase());
    return entry && pdfHex(COLOR_HEX.light[String(entry.colorId)]);
  };

  /** Inhalt der Spalte „Termin“: Titel (fett) + graue Zusatzzeilen (Beschreibung, Ort) und Zeilenhöhe. */
  const termin = ev => {
    let title = ev.subject || '';
    if (ev.status === S.ABGESAGT) title = `Abgesagt: ${title}`;
    if (ev.status === S.VERSCHOBEN) title = `Verschoben${ev.verschobenAuf ? ` auf ${ev.verschobenAuf}` : ''}: ${title}`;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5);
    const t = doc.splitTextToSize(title, TW - 4);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8);
    const extra = [];
    const desc = o.desc && ev.description ? String(ev.description).replace(/\s*\n\s*/g, ' · ').replace(/\s+/g, ' ').trim() : '';
    if (desc) extra.push(...doc.splitTextToSize(desc.length > 220 ? desc.slice(0, 217) + '…' : desc, TW - 4));
    if (ev.location) extra.push(...doc.splitTextToSize(`Ort: ${ev.location}`, TW - 4));
    const multi = ev.endDate && ev.endDate !== ev.date;
    const h = Math.max(t.length * lh(9.5) + extra.length * lh(8) + (extra.length ? 0.4 : 0), multi ? 2 * lh(9) : lh(9)) + 2 * PAD;
    return { t, extra, h: Math.ceil(h * 10) / 10 };
  };

  const months = [];
  for (const ev of events) {
    const key = ev.date.slice(0, 7);
    if (!months.length || months[months.length - 1].key !== key) months.push({ key, label: fmt(ev.date, { month: 'long', year: 'numeric' }), evs: [] });
    months[months.length - 1].evs.push(ev);
  }

  let y = 35;
  const full = H - bottom - top;
  if (!months.length) {
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(95, 95, 95);
    doc.text('Keine Termine in diesem Zeitraum.', M, y + 6);
  }

  /** Ein Stück eines Monats als Tabelle ab y (passt garantiert auf die Seite). */
  const drawChunk = (mo, rows, cont) => {
    let headLine = 0;
    const body = rows.map((r, i) => {
      const sameDay = i > 0 && rows[i - 1].ev.date === r.ev.date;
      const multi = r.ev.endDate && r.ev.endDate !== r.ev.date ? `\nbis ${dayMonth(r.ev.endDate)}` : '';
      return [sameDay ? '' : `${wdShort(r.ev.date)} ${dayMonth(r.ev.date)}${multi}`, pdfTime(r.ev), '', r.ev.category || ''];
    });
    doc.autoTable({
      startY: y,
      margin: { left: M, right: M, top, bottom: bottom - 3 }, // etwas Luft: die Aufteilung oben ist maßgeblich
      head: [[{ content: cont ? `${mo.label} (Fortsetzung)` : mo.label, colSpan: 4 }]],
      body,
      theme: 'plain',
      rowPageBreak: 'avoid',
      styles: { font: 'helvetica', fontSize: 9, cellPadding: { top: PAD, bottom: PAD, left: 2, right: 2 }, textColor: [27, 27, 27], lineColor: [228, 226, 221], lineWidth: 0, valign: 'top' },
      headStyles: { fontStyle: 'bold', fontSize: 12, textColor: PDF_RED, cellPadding: { top: 3, bottom: 2.2, left: 0, right: 0 }, lineWidth: { bottom: 0.6 }, lineColor: PDF_RED },
      columnStyles: {
        0: { cellWidth: COLS.date, fontStyle: 'bold' },
        1: { cellWidth: COLS.time, textColor: [70, 70, 70] },
        2: { cellWidth: TW },
        3: { cellWidth: COLS.cat, fontSize: 8.5, cellPadding: { top: PAD + 0.2, bottom: PAD, left: 6, right: 1 } },
      },
      didParseCell: data => {
        if (data.section !== 'body') return;
        const i = data.row.index;
        const r = rows[i];
        data.cell.styles.minCellHeight = r.c.h;
        // Linie nur zwischen Tagen (oben, damit die Fläche des Wochenendes sie nicht überdeckt); Wochenende leicht hinterlegt
        data.cell.styles.lineWidth = { top: i > 0 && rows[i - 1].ev.date !== r.ev.date ? 0.2 : 0, bottom: i === rows.length - 1 ? 0.2 : 0 };
        const wd = toDate(r.ev.date).getDay();
        if (wd === 0 || wd === 6) data.cell.styles.fillColor = [248, 247, 244];
        if (r.ev.status !== S.AKTIV) data.cell.styles.textColor = [150, 150, 150];
        if (data.column.index === 3 && !r.ev.category) data.cell.styles.cellPadding = { top: PAD, bottom: PAD, left: 2, right: 1 };
      },
      didDrawCell: data => {
        if (data.section === 'head') {
          headLine = data.cell.y + data.cell.height;
          doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(120, 120, 120);
          doc.text(`${mo.evs.length} ${mo.evs.length === 1 ? 'Termin' : 'Termine'}`, W - M, data.cell.y + data.cell.height - 2.6, { align: 'right' });
          return;
        }
        const r = rows[data.row.index];
        const grey = r.ev.status !== S.AKTIV;
        if (data.column.index === 2) {
          let ty = data.cell.y + PAD + lh(9.5) * 0.66;
          doc.setFont('helvetica', 'bold'); doc.setFontSize(9.5);
          doc.setTextColor(...(grey ? [150, 150, 150] : [27, 27, 27]));
          r.c.t.forEach(line => { doc.text(line, data.cell.x + 2, ty); ty += lh(9.5); });
          if (r.c.extra.length) {
            ty += 0.4 - lh(9.5) + lh(8);
            doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(110, 110, 110);
            r.c.extra.forEach(line => { doc.text(line, data.cell.x + 2, ty); ty += lh(8); });
          }
        }
        if (data.column.index === 3 && r.ev.category) {
          const rgb = catRgb(r.ev.category);
          if (!rgb) return;
          doc.setFillColor(...(grey ? [190, 190, 190] : rgb));
          doc.circle(data.cell.x + 3, data.cell.y + PAD + 1.75, 1.15, 'F');
        }
      },
    });
    // rote Linie unter dem Monatsnamen erneut ziehen – die Fläche eines Wochenendes darunter überdeckt sie sonst
    if (headLine) { doc.setDrawColor(...PDF_RED); doc.setLineWidth(0.6); doc.line(M, headLine, W - M, headLine); }
    y = doc.lastAutoTable.finalY + 5;
  };
  const newPage = () => { doc.addPage(); y = top; };
  const sum = rs => rs.reduce((s, r) => s + r.c.h, 0);

  for (const mo of months) {
    // Tage als Einheiten, die nicht getrennt werden
    const days = [];
    for (const ev of mo.evs) {
      const r = { ev, c: termin(ev) };
      if (days.length && days[days.length - 1][0].ev.date === ev.date) days[days.length - 1].push(r);
      else days.push([r]);
    }
    let cont = false;
    while (days.length) {
      const atTop = y <= top + 0.1 || (doc.getNumberOfPages() === 1 && y <= 35);
      const room = H - bottom - y - HEAD_H;
      const rest = days.flat();
      if (sum(rest) <= room) { drawChunk(mo, rest, cont); break; }
      // passt der (Rest-)Monat ganz auf eine neue Seite und ist hier nur noch wenig frei? → neue Seite
      if (!atTop && sum(rest) <= full - HEAD_H && room < full / 3) { newPage(); continue; }
      // so viele Tage wie passen; danach sollen noch mindestens MIN Termine übrig bleiben
      let k = 0, h = 0;
      while (k < days.length && h + sum(days[k]) <= room) { h += sum(days[k]); k++; }
      const count = n => days.slice(0, n).flat().length;
      while (k > 0 && rest.length - count(k) < MIN && count(k - 1) >= MIN) k--;
      if (count(k) < MIN && !atTop) { newPage(); continue; }
      if (k === 0) k = 1; // ein einzelner Tag ist höher als eine Seite – trotzdem zeichnen
      drawChunk(mo, days.splice(0, k).flat(), cont);
      cont = true;
      newPage();
    }
  }

  // Fußzeile auf allen Seiten
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(228, 226, 221);
    doc.setLineWidth(0.2);
    doc.line(M, H - 12, W - M, H - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(95, 95, 95);
    doc.text(`Dienstplan AchtzehnZwo · ${stand}`, M, H - 7.5);
    doc.text(`Seite ${p} von ${pages}`, W - M, H - 7.5, { align: 'right' });
  }

  const safe = String(o.label).replace(/[^\wäöüÄÖÜß.-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');
  return { blob: doc.output('blob'), name: `Dienstplan_${safe || 'Export'}.pdf` };
}

/** PDF ausgeben: auf dem Handy über „Teilen“ (WhatsApp, Mail, Drucken …), sonst herunterladen. */
async function pdfDeliver(blob, name) {
  const file = typeof File === 'function' ? new File([blob], name, { type: 'application/pdf' }) : null;
  const touch = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  if (touch && file && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast('PDF erstellt.');
}
