/* Canvas export uses exactly the same layout as recognition. */
(function (root) {
  'use strict';
  function render(count, scale = 2) {
    const layout = root.SheetLayout.create(count);
    const canvas = document.createElement('canvas');
    canvas.width = layout.width * scale; canvas.height = layout.height * scale;
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, layout.width, layout.height);
    ctx.fillStyle = '#000'; ctx.textBaseline = 'middle';
    ctx.font = 'bold 30px Arial, sans-serif'; ctx.fillText('OMR ANSWER SHEET', 48, 48);
    ctx.textAlign = 'right'; ctx.font = 'bold 22px Arial, sans-serif';
    ctx.fillText(`${count} QUESTIONS / ${count} MARKS`, 1152, 48);
    ctx.textAlign = 'left'; ctx.font = '20px Arial, sans-serif';
    ctx.fillText('Name: ___________________________________', 48, 103);
    ctx.fillText('Class / Roll no: __________________________', 648, 103);
    for (const [x, y] of layout.markers) ctx.fillRect(x - layout.markerSize / 2, y - layout.markerSize / 2, layout.markerSize, layout.markerSize);
    layout.bits.forEach((bit, i) => {
      const x = layout.code.x + i * layout.code.pitch, y = layout.code.y, size = layout.code.size;
      if (bit) ctx.fillRect(x - size / 2, y - size / 2, size, size);
      else { ctx.strokeStyle = '#aaa'; ctx.lineWidth = .6; ctx.strokeRect(x - size / 2, y - size / 2, size, size); }
    });
    ctx.textAlign = 'center'; ctx.font = '15px Arial, sans-serif';
    ctx.fillText('Sheet code — keep clear', 596, 241);
    for (let col = 0; col < Math.ceil(count / 10); col++) {
      ctx.font = 'bold 20px Arial, sans-serif';
      for (let o = 0; o < layout.options.length; o++) ctx.fillText(layout.options[o], 132 + col * 270 + o * 48, 268);
    }
    layout.bubbles.forEach((row, q) => {
      ctx.fillStyle = '#000'; ctx.font = '20px Arial, sans-serif'; ctx.textAlign = 'right';
      ctx.fillText(String(q + 1), 98 + Math.floor(q / 10) * 270, row[0][1]);
      ctx.strokeStyle = '#000'; ctx.lineWidth = 2.2;
      row.forEach(([x, y]) => { ctx.beginPath(); ctx.arc(x, y, layout.bubbleRadius, 0, 2 * Math.PI); ctx.stroke(); });
    });
    ctx.textAlign = 'center'; ctx.font = '17px Arial, sans-serif';
    ctx.fillText('Fill ONE bubble fully per question with a dark pen or pencil. Keep all FIVE squares visible.', 600, 754);
    ctx.font = '14px Arial, sans-serif'; ctx.fillText('OMR v2 · A–D · 1 mark each · No negative marking · Print without cropping', 600, 835);
    return canvas;
  }
  async function download(count, format) {
    let blob;
    if (format === 'pdf') blob = new Blob([root.SheetPDF.create(count)], { type: 'application/pdf' });
    else {
      const canvas = render(count), type = format === 'jpg' ? 'image/jpeg' : 'image/png';
      blob = await new Promise(resolve => canvas.toBlob(resolve, type, .98));
    }
    if (!blob) throw new Error('Image export failed. Try PNG.');
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = `OMR-${count}-questions-5-markers.${format === 'pdf' ? 'pdf' : format === 'jpg' ? 'jpg' : 'png'}`;
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  root.SheetExport = { render, download };
})(globalThis);
