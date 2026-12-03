/* Offline vector PDF export. Shared sheet coordinates keep print and scan aligned. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./layout.js'));
  else root.SheetPDF = factory(root.SheetLayout);
})(globalThis, function (Layout) {
  'use strict';
  const MM_TO_PT = 72 / 25.4;
  const PAGE = Object.freeze({
    width: 210 * MM_TO_PT, height: 297 * MM_TO_PT,
    margin: 10 * MM_TO_PT, widthMM: 210, heightMM: 297,
  });
  // Standard Helvetica widths in thousandths of an em, ASCII 32 through 126.
  const REGULAR = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
  const BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
  const number = value => Number(value.toFixed(5)).toString();
  const escape = value => String(value).replace(/[^\x20-\x7e]/g, '?').replace(/[\\()]/g, '\\$&');
  function textWidth(value, size, bold) {
    const metrics = bold ? BOLD : REGULAR;
    return [...value].reduce((sum, char) => sum + (metrics[char.charCodeAt(0) - 32] || 556), 0) * size / 1000;
  }
  function create(count) {
    const layout = Layout.create(count), commands = [];
    const scale = Math.min((PAGE.width - PAGE.margin * 2) / layout.width, (PAGE.height - PAGE.margin * 2) / layout.height);
    const left = (PAGE.width - layout.width * scale) / 2, top = (PAGE.height - layout.height * scale) / 2;
    const emit = command => commands.push(command);
    // Keep layout coordinates in their native top-left-origin coordinate system.
    emit(`q ${number(scale)} 0 0 ${number(-scale)} ${number(left)} ${number(PAGE.height - top)} cm`);
    emit('0 g 0 G 0 J 0 j');
    function text(value, x, y, size, { bold = false, align = 'left' } = {}) {
      value = String(value);
      const width = textWidth(value, size, bold);
      if (align === 'right') x -= width;
      if (align === 'center') x -= width / 2;
      // Undo the parent Y reflection for glyphs while retaining top-left positioning.
      emit(`BT /${bold ? 'F2' : 'F1'} ${number(size)} Tf 1 0 0 -1 ${number(x)} ${number(y + size * .35)} Tm (${escape(value)}) Tj ET`);
    }
    function square(x, y, size, fill = true) {
      emit(`${number(x - size / 2)} ${number(y - size / 2)} ${number(size)} ${number(size)} re ${fill ? 'f' : 'S'}`);
    }
    function circle(x, y, radius) {
      const k = radius * .5522847498307936, r = radius;
      emit(`${number(x + r)} ${number(y)} m`);
      emit(`${number(x + r)} ${number(y + k)} ${number(x + k)} ${number(y + r)} ${number(x)} ${number(y + r)} c`);
      emit(`${number(x - k)} ${number(y + r)} ${number(x - r)} ${number(y + k)} ${number(x - r)} ${number(y)} c`);
      emit(`${number(x - r)} ${number(y - k)} ${number(x - k)} ${number(y - r)} ${number(x)} ${number(y - r)} c`);
      emit(`${number(x + k)} ${number(y - r)} ${number(x + r)} ${number(y - k)} ${number(x + r)} ${number(y)} c S`);
    }

    text('OMR ANSWER SHEET', 48, 48, 30, { bold: true });
    text(`${layout.count} ${layout.count === 1 ? 'QUESTION' : 'QUESTIONS'} / ${layout.count} ${layout.count === 1 ? 'MARK' : 'MARKS'}`, layout.width - 48, 48, 22, { bold: true, align: 'right' });
    text('Name: ___________________________________', 48, 103, 20);
    text('Class / Roll no: __________________________', 648, 103, 20);
    layout.markers.forEach(([x, y]) => square(x, y, layout.markerSize));
    layout.bits.forEach((bit, i) => {
      const x = layout.code.x + i * layout.code.pitch;
      if (bit) square(x, layout.code.y, layout.code.size);
      else { emit('0.66667 G 0.6 w'); square(x, layout.code.y, layout.code.size, false); emit('0 G'); }
    });
    text('Sheet code - keep clear', layout.code.x + (layout.bits.length - 1) * layout.code.pitch / 2, 241, 15, { align: 'center' });
    // Derive column labels and question positions from the actual bubble rows.
    layout.bubbles.forEach((row, q) => {
      if (q % 10 === 0) row.forEach(([x, y], option) => text(layout.options[option], x, y - 32, 20, { bold: true, align: 'center' }));
      text(q + 1, row[0][0] - 34, row[0][1], 20, { align: 'right' });
      emit('2.2 w'); row.forEach(([x, y]) => circle(x, y, layout.bubbleRadius));
    });
    text('Fill ONE bubble fully per question with a dark pen or pencil. Keep all FIVE squares visible.', layout.width / 2, 754, 17, { align: 'center' });
    text('OMR v2 | A-D | 1 mark each | No negative marking | Print at actual size without cropping', layout.width / 2, 835, 14, { align: 'center' });
    emit('Q');

    const content = commands.join('\n') + '\n';
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${number(PAGE.width)} ${number(PAGE.height)}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
      `<< /Length ${content.length} >>\nstream\n${content}endstream`,
      `<< /Title (Blank OMR answer sheet - ${layout.count} questions) /Creator (Open-OMR) /Producer (Open-OMR offline vector PDF export) >>`,
    ];
    let pdf = '%PDF-1.4\n%Open-OMR vector sheet\n';
    const offsets = [0];
    objects.forEach((object, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${object}\nendobj\n`; });
    const xref = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    offsets.slice(1).forEach(offset => { pdf += `${String(offset).padStart(10, '0')} 00000 n \n`; });
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return new TextEncoder().encode(pdf);
  }
  return { create, PAGE };
});
