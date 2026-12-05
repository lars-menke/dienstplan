/* PDF-Export des Dienstplans – für alle, die ohne App planen („Offliner“).
 * Erzeugt im Browser ein A4-PDF mit Kopf (Logo + Schriftzug), Terminen nach Monaten und Fußzeile.
 * jsPDF + AutoTable liegen in vendor/ und werden erst beim ersten Export geladen
 * (wie SheetJS beim Import; nicht im Service-Worker-Vorabspeicher).
 */

const PDF_LIBS = ['vendor/jspdf.umd.min.js', 'vendor/jspdf.plugin.autotable.min.js'];
const PDF_LOGO = 'icon-512.png';
const PDF_APP_URL = 'lars-menke.github.io/dienstplan';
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

function openPdfSheet() {
  const ranges = pdfRanges();
  const cats = state.categoryList || [];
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
    return Object.assign({}, r, { cat: $('#pdfCat').value, inactive: $('#pdfInactive').checked, desc: $('#pdfDesc').checked });
  };
  const count = () => {
    const o = pick();
    const n = pdfEvents(o).length;
    $('#pdfCount').textContent = o.from && o.to ? `${n} ${n === 1 ? 'Termin' : 'Termine'} im PDF` : 'Bitte Zeitraum wählen.';
    $('#pdfGo').disabled = !n;
  };
  ['#pdfRange', '#pdfFrom', '#pdfTo', '#pdfCat', '#pdfInactive'].forEach(id => $(id).addEventListener('change', count));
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
  const hH = 22;
  doc.addImage(head.data, 'PNG', M, 10, hH * head.ratio, hH);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(27, 27, 27);
  doc.text(`Termine ${o.label}`, W - M, 20, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(95, 95, 95);
  const sub = [o.cat ? `Kategorie: ${o.cat}` : 'Alle Kategorien', `${events.length} ${events.length === 1 ? 'Termin' : 'Termine'}`].join(' · ');
  doc.text(sub, W - M, 26, { align: 'right' });
  doc.text(stand, W - M, 30.5, { align: 'right' });
  doc.setDrawColor(...PDF_RED);
  doc.setLineWidth(0.8);
  doc.line(M, 36, W - M, 36);

  // Zeilen: Monatsband + Termine
  const body = [];
  const meta = []; // je Zeile: { ev } oder { month }
  let month = '';
  for (const ev of events) {
    const key = ev.date.slice(0, 7);
    if (key !== month) {
      month = key;
      body.push([{ content: fmt(ev.date, { month: 'long', year: 'numeric' }), colSpan: 5 }]);
      meta.push({ month: true });
    }
    const multi = ev.endDate && ev.endDate !== ev.date ? ` – ${dayMonth(ev.endDate)}` : '';
    let title = ev.subject || '';
    if (ev.status === S.ABGESAGT) title = `ABGESAGT: ${title}`;
    if (ev.status === S.VERSCHOBEN) title = `VERSCHOBEN${ev.verschobenAuf ? ` auf ${ev.verschobenAuf}` : ''}: ${title}`;
    const desc = o.desc && ev.description ? String(ev.description).replace(/\s+/g, ' ').trim() : '';
    body.push([
      `${wdShort(ev.date)} ${dayMonth(ev.date)}${multi}`,
      pdfTime(ev),
      desc ? `${title}\n${desc.length > 160 ? desc.slice(0, 157) + '…' : desc}` : title,
      ev.location || '',
      ev.category || '',
    ]);
    meta.push({ ev });
  }
  if (!body.length) body.push([{ content: 'Keine Termine in diesem Zeitraum.', colSpan: 5 }]);

  doc.autoTable({
    startY: 41,
    margin: { left: M, right: M, top: 16, bottom: 18 },
    head: [['Datum', 'Zeit', 'Termin', 'Ort', 'Kategorie']],
    body,
    theme: 'plain',
    showHead: 'everyPage',
    rowPageBreak: 'avoid',
    styles: { font: 'helvetica', fontSize: 9, cellPadding: { top: 1.8, bottom: 1.8, left: 2, right: 2 }, textColor: [27, 27, 27], lineColor: [228, 226, 221], lineWidth: { bottom: 0.2 }, valign: 'top' },
    headStyles: { fontStyle: 'bold', fontSize: 8, textColor: [95, 95, 95], fillColor: [246, 246, 244], lineWidth: { bottom: 0.4 }, lineColor: [198, 40, 40] },
    columnStyles: {
      0: { cellWidth: 26, fontStyle: 'bold' },
      1: { cellWidth: 24 },
      2: { cellWidth: 'auto' },
      3: { cellWidth: 36 },
      4: { cellWidth: 30 },
    },
    didParseCell: data => {
      if (data.section !== 'body') return;
      const m = meta[data.row.index];
      if (!m) return;
      if (m.month) {
        Object.assign(data.cell.styles, { fontStyle: 'bold', fontSize: 10.5, textColor: PDF_RED, fillColor: [253, 236, 236], cellPadding: { top: 2.6, bottom: 2.2, left: 2, right: 2 } });
        return;
      }
      if (m.ev.status !== S.AKTIV) data.cell.styles.textColor = [140, 140, 140];
      if (data.column.index === 4 && m.ev.category) data.cell.styles.cellPadding = { top: 1.8, bottom: 1.8, left: 6, right: 2 };
    },
    didDrawCell: data => {
      if (data.section !== 'body' || data.column.index !== 4) return;
      const m = meta[data.row.index];
      if (!m || !m.ev || !m.ev.category) return;
      const entry = (state.categoryList || []).find(c => c.name.toLowerCase() === m.ev.category.toLowerCase());
      const rgb = entry && pdfHex(COLOR_HEX.light[String(entry.colorId)]);
      if (!rgb) return;
      doc.setFillColor(...(m.ev.status === S.AKTIV ? rgb : [190, 190, 190]));
      doc.circle(data.cell.x + 3, data.cell.y + 3.5, 1.2, 'F');
    },
  });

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
    doc.text(`Dienstplan AchtzehnZwo · ${stand} · immer aktuell in der App: ${PDF_APP_URL}`, M, H - 7.5);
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
