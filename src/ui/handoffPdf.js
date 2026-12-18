// Shop handoff sheet as a PDF (letter size), with a QR code. Loaded on demand.

// Helvetica in jsPDF is WinAnsi only; swap characters it can't draw.
const clean = (s) => String(s ?? '')
  .replace(/≥/g, '>=').replace(/≤/g, '<=').replace(/✓/g, 'OK').replace(/✗/g, 'X').replace(/→/g, '->').replace(/±/g, '+/-')
  .replace(/[^\x00-\xFF–—‘’“”•…€]/g, '');
const mi = (n) => (n == null || n === '' ? '' : `${Math.round(n).toLocaleString('en-US')} mi`);

export async function handoffPdf(h, { qrText, qrLabel, specOnly = false, beltImages = [] } = {}) {
  const [{ jsPDF }, { autoTable }, QR] = await Promise.all([import('jspdf'), import('jspdf-autotable'), import('qrcode')]);
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const W = doc.internal.pageSize.getWidth();
  const M = 36;
  const v = h.vehicle;
  let y = M;

  const section = (title) => {
    if (y > doc.internal.pageSize.getHeight() - 90) { doc.addPage(); y = M; }
    doc.setFont('helvetica', 'bold').setFontSize(11).setTextColor(0).text(title.toUpperCase(), M, y + 10);
    doc.setDrawColor(0).setLineWidth(1).line(M, y + 13, W - M, y + 13);
    doc.setFont('helvetica', 'normal');
    y += 18;
  };
  const table = (head, body, opts = {}) => {
    autoTable(doc, {
      startY: y, head: [head.map(clean)], body: body.map((r) => r.map(clean)), margin: { left: M, right: M },
      styles: { fontSize: 8.5, cellPadding: 3, valign: 'top', lineColor: 225, lineWidth: 0.4 }, headStyles: { fillColor: [243, 244, 246], textColor: 60, fontStyle: 'bold' },
      theme: 'grid', ...opts,
    });
    y = doc.lastAutoTable.finalY + 10;
  };
  const para = (text, size = 9) => {
    doc.setFontSize(size);
    const lines = doc.splitTextToSize(clean(text), W - 2 * M);
    if (y + lines.length * size * 1.25 > doc.internal.pageSize.getHeight() - M) { doc.addPage(); y = M; }
    doc.text(lines, M, y + size);
    y += lines.length * size * 1.25 + 6;
  };

  if (!specOnly) {
  // Header + QR
  const qr = await QR.toDataURL(qrText, { errorCorrectionLevel: 'M', margin: 1, width: 300 });
  const qs = 96;
  doc.addImage(qr, 'PNG', W - M - qs, y - 4, qs, qs);
  doc.setFontSize(7).setTextColor(90).text(clean(qrLabel), W - M - qs / 2, y + qs + 4, { align: 'center', maxWidth: qs + 20 });
  doc.setTextColor(0).setFont('helvetica', 'bold').setFontSize(17).text(clean([v.year, v.make, v.model, v.trim].filter(Boolean).join(' ') || v.name), M, y + 12);
  doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(70).text(clean([v.engine, v.transmission].filter(Boolean).join('  ·  ')), M, y + 28);
  doc.setTextColor(0);
  const kv = [['VIN', v.vin || '—'], ['Odometer', `${mi(v.odometer) || '—'}${v.odometerDate ? `  (${v.odometerDate})` : ''}`], ['Prepared', `${h.generatedAt.slice(0, 10)} by the owner · Garage Health`]];
  kv.forEach(([k, val], i) => {
    doc.setFontSize(9).setTextColor(110).text(k, M, y + 48 + i * 14);
    doc.setFontSize(10).setTextColor(0).setFont('helvetica', k === 'VIN' ? 'bold' : 'normal').text(clean(val), M + 62, y + 48 + i * 14);
  });
  doc.setFont('helvetica', 'normal');
  y += 48 + kv.length * 14 + 4;
  y = Math.max(y, M + qs + 16);

  if (h.note) { section("Owner's note"); para(h.note, 10); }

  section('Trouble codes');
  if (h.dtcs.length) table(['Code', 'Description / freeze frame', 'First seen'], h.dtcs.map((d) => [`${d.code}${d.pending ? ' (pending)' : ''}`, d.desc + (d.freezeText ? `\nFreeze frame: ${d.freezeText}` : ''), d.firstSeen || '']), { columnStyles: { 0: { cellWidth: 70, fontStyle: 'bold' }, 2: { cellWidth: 70 } } });
  else para('No active codes.');
  if (h.cleared?.length) para(`Recently cleared: ${h.cleared.map((d) => `${d.code} (${d.cleared})`).join(', ')}`, 8);

  if (h.symptoms.length) {
    section('Symptoms');
    table(['When', 'Symptom and conditions', 'OBD at the time'], h.symptoms.map((s) => [`${s.date}\n${mi(s.miles)}`, `${s.title}${s.frequency ? ` (${s.frequency})` : ''}${s.conditions.length ? `\nWhen: ${s.conditions.join(', ')}` : ''}${s.notes ? `\n${s.notes}` : ''}${s.parts.length ? `\nSuspect: ${s.parts.join(', ')}` : ''}${s.media ? `\n${s.media} audio/video/photo file(s) available` : ''}`, s.obdText || '—']), { columnStyles: { 0: { cellWidth: 70 }, 2: { cellWidth: 170 } } });
  }

  if (h.issues.length) {
    section('Known issues: checked and ruled out');
    table(['Issue', 'Status', 'Checks done'], h.issues.map((i) => [i.title + (i.notes ? `\n${i.notes}` : ''), i.statusLabel, [...i.passed.map((c) => `OK  ${c.label}${c.date ? ` (${c.date})` : ''}${c.note ? ` - ${c.note}` : ''}`), ...i.failed.map((c) => `X  ${c.label}${c.date ? ` (${c.date})` : ''}${c.note ? ` - ${c.note}` : ''}`)].join('\n') || '—']), {
      columnStyles: { 0: { cellWidth: 150 }, 1: { cellWidth: 62 } },
      didParseCell: (d) => { if (d.section === 'body' && d.column.index === 1) { const s = h.issues[d.row.index].status; d.cell.styles.textColor = s === 'ruled_out' || s === 'fixed' ? [21, 128, 61] : s === 'suspect' ? [185, 28, 28] : s === 'watch' ? [180, 83, 9] : [107, 114, 128]; d.cell.styles.fontStyle = 'bold'; } },
    });
  }

  if (h.attention.length) {
    section('Needs attention');
    table(['Part', 'Status', 'Why'], h.attention.map((a) => [a.part, a.label, a.why]), { columnStyles: { 0: { cellWidth: 140 }, 1: { cellWidth: 90 } } });
  }

  if (h.trends.length) {
    section('Recent OBD trends');
    const fmt = (x, dp) => (x == null ? '' : (+x).toFixed(dp));
    table(['Channel', 'Sessions', 'Trend', 'First', 'Latest', 'Range'], h.trends.map((t) => [`${t.name} (${t.stat})`, String(t.points.length), '', `${fmt(t.points[0].v, t.dp)} ${t.unit}`, `${fmt(t.points.at(-1).v, t.dp)} ${t.unit}`, `${fmt(Math.min(...t.points.map((p) => p.min)), t.dp)} to ${fmt(Math.max(...t.points.map((p) => p.max)), t.dp)}`]), {
      columnStyles: { 2: { cellWidth: 110 } },
      didDrawCell: (d) => {
        if (d.section !== 'body' || d.column.index !== 2) return;
        const pts = h.trends[d.row.index].points.map((p) => p.v);
        const lo = Math.min(...pts), hi = Math.max(...pts), span = hi - lo || 1;
        const x0 = d.cell.x + 4, w = d.cell.width - 8, y0 = d.cell.y + 3, hh = d.cell.height - 6;
        const xy = pts.map((p, i) => [x0 + (pts.length === 1 ? w / 2 : (i / (pts.length - 1)) * w), y0 + hh - ((p - lo) / span) * hh]);
        doc.setDrawColor(37, 99, 235).setLineWidth(1);
        for (let i = 1; i < xy.length; i++) doc.line(xy[i - 1][0], xy[i - 1][1], xy[i][0], xy[i][1]);
        doc.setFillColor(37, 99, 235);
        for (const [x, yy] of xy) doc.circle(x, yy, 1.2, 'F');
      },
    });
  }

  section('Recent service history');
  if (h.services.length) table(['Date', 'Miles', 'Work', 'Shop', 'Cost'], h.services.map((s) => [s.date || '', mi(s.miles), `${s.title}${s.parts.length ? `\n${s.parts.join(', ')}` : ''}`, s.shop, s.cost != null ? `$${(+s.cost).toFixed(2)}` : '']), { columnStyles: { 0: { cellWidth: 60 }, 1: { cellWidth: 60 }, 4: { cellWidth: 50 } } });
  else para('No services logged.');

  if (h.installed.length) {
    section('Installed parts');
    table(['Part', 'Brand / model', 'Part #', 'Installed', 'Warranty'], h.installed.map((c) => [c.part, [c.brand, c.model].filter(Boolean).join(' '), c.partNumber, `${c.installDate}${c.installMiles != null ? `\n${mi(c.installMiles)}` : ''}`, c.warranty]), { columnStyles: { 2: { fontStyle: 'bold' } } });
  }

  if (h.recalls?.length) {
    section('Recalls on file');
    table(['Campaign', 'Component', 'Summary'], h.recalls.map((r) => [r.campaign, r.component, r.summary]));
  }

  doc.addPage(); y = M;
  }

  // Spec card on its own page
  doc.setFont('helvetica', 'bold').setFontSize(15).text(clean(`Spec card · ${[v.year, v.make, v.model].filter(Boolean).join(' ')}`), M, y + 12);
  y += 24;
  for (const s of h.spec.sections) {
    section(s.title);
    table(['Item', 'Spec'], s.rows.map((r) => [r.label, r.value + (r.verify ? '  [verify]' : '')]), { columnStyles: { 0: { cellWidth: 170 } }, showHead: false });
  }
  if (h.spec.belt) {
    section('Serpentine belt');
    table(['', ''], [['Pulleys', h.spec.belt.pulleys], ['Tensioner', h.spec.belt.tensioner], ['Routing', h.spec.belt.routing]], { columnStyles: { 0: { cellWidth: 80, fontStyle: 'bold' } }, showHead: false });
  }
  for (const a of beltImages) {
    try {
      const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(a.blob); });
      const props = doc.getImageProperties(url);
      const w = Math.min(W - 2 * M, 360), hh = (props.height / props.width) * w;
      if (y + hh > doc.internal.pageSize.getHeight() - M) { doc.addPage(); y = M; }
      doc.addImage(url, props.fileType || 'JPEG', M, y, w, hh);
      y += hh + 8;
    } catch (e) { console.warn('belt photo', e); }
  }
  if (h.spec.sources?.length) para(`[verify] = value from the ${h.spec.sources.join(', ')} for the same engine family, or not yet confirmed for this car. Check the 1999-2004 manual before final torque.`, 7.5);

  // Footer page numbers
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFontSize(7).setTextColor(130).text(clean(`${v.name || ''} · VIN ${v.vin || '—'} · page ${i} of ${n}`), W / 2, doc.internal.pageSize.getHeight() - 16, { align: 'center' });
  }
  return doc.output('blob');
}
