/* Camera-quality regression fixtures use the actual printed-sheet renderer. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.OMR_PLAYWRIGHT || 'playwright-core');

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.OMR_CHROMIUM });
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><html lang="en"><body></body></html>');
    for (const file of ['layout.js', 'omr-core.js', 'omr.js', 'sheet.js']) await page.addScriptTag({ path: path.resolve('js', file) });
    const cases = await page.evaluate(() => {
      const layout = SheetLayout.create(40), key = 'ABCD'.repeat(10);
      return [
        { name: 'clear', sheetWidth: 650, blur: 0 },
        { name: 'moderate blur', sheetWidth: 650, blur: 1.5 },
        { name: 'too small', sheetWidth: 500, blur: 0 },
        { name: 'strong blur', sheetWidth: 650, blur: 2 },
        { name: 'uneven light', sheetWidth: 650, blur: 0, shadow: .55 },
        { name: 'mixed marks in shadow', sheetWidth: 650, blur: 0, shadow: .55, mixed: true },
        { name: 'too dark', sheetWidth: 650, blur: 0, shadow: .35 },
        { name: 'missing fifth in shadow', sheetWidth: 650, blur: 0, shadow: .55, missingFifth: true },
        { name: 'damaged code in shadow', sheetWidth: 650, blur: 0, shadow: .55, damagedCode: true },
      ].map(test => {
        const template = SheetExport.render(40, 2), ctx = template.getContext('2d');
        layout.bubbles.forEach((row, question) => {
          if (test.mixed && question === 32) return;
          const mark = (option, radius = 10.7) => { ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(...row[option], radius, 0, Math.PI * 2); ctx.fill(); };
          mark(test.mixed && question === 31 ? 0 : question % 4, test.mixed && question === 34 ? 4.8 : 10.7);
          if (test.mixed && question === 33) mark(2);
        });
        if (test.missingFifth) { ctx.fillStyle = '#fff'; ctx.fillRect(layout.orientation[0] - 20, layout.orientation[1] - 20, 40, 40); }
        if (test.damagedCode) { ctx.fillStyle = '#fff'; ctx.fillRect(layout.code.x + 4 * layout.code.pitch - 12, layout.code.y - 12, 24, 24); }
        const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = 720;
        const camera = canvas.getContext('2d'); camera.fillStyle = '#566066'; camera.fillRect(0, 0, canvas.width, canvas.height);
        camera.filter = `blur(${test.blur}px)`;
        const sheetHeight = test.sheetWidth * layout.height / layout.width;
        camera.drawImage(template, (canvas.width - test.sheetWidth) / 2, (canvas.height - sheetHeight) / 2, test.sheetWidth, sheetHeight);
        const image = camera.getImageData(0, 0, canvas.width, canvas.height);
        // A broad shadow dims the two right columns and their markers, while
        // the bright half keeps the original global threshold near148/255.
        if (test.shadow) for (let y = 0; y < canvas.height; y++) for (let x = 696; x < canvas.width; x++) {
          const k = (y * canvas.width + x) * 4;
          for (let channel = 0; channel < 3; channel++) image.data[k + channel] *= test.shadow;
        }
        let globalThresholdBaseline = null;
        if (test.name === 'uneven light') {
          const adaptive = OMRCore.inkMask;
          // Reproduce the prior marker segmentation on the identical pixels.
          OMRCore.inkMask = (gray, width, height, threshold) => Uint8Array.from(gray, value => value < threshold ? 1 : 0);
          try { const old = OMR.detect(image.data, image.width, image.height); globalThresholdBaseline = { ok: old.ok, stage: old.diagnostics.stage }; }
          finally { OMRCore.inkMask = adaptive; }
        }
        const result = OMR.detect(image.data, image.width, image.height);
        const grade = result.ok ? OMR.grade(OMR.classify(result.values), key) : null;
        return { ...test, ok: result.ok, count: result.count, message: result.message, diagnostics: result.diagnostics, globalThresholdBaseline, correct: grade?.correct, review: grade?.review, wrong: grade?.wrong, blank: grade?.blank, multiple: grade?.multiple };
      });
    });
    for (const name of ['clear', 'moderate blur']) {
      const result = cases.find(test => test.name === name);
      assert.equal(result.ok, true, JSON.stringify(result));
      assert.equal(result.diagnostics.stage, 'verified');
      assert.equal(result.count, 40); assert.equal(result.correct, 40); assert.equal(result.review, 0);
    }
    const small = cases.find(test => test.name === 'too small');
    assert.equal(small.ok, false); assert.equal(small.diagnostics.stage, 'too-small');
    assert.match(small.message, /move closer/i); assert.ok(small.diagnostics.bubblePixels < 11);
    const blurred = cases.find(test => test.name === 'strong blur');
    assert.equal(blurred.ok, false, JSON.stringify(blurred));
    assert.equal(blurred.diagnostics.stage, 'bubble-quality');
    const shadow = cases.find(test => test.name === 'uneven light');
    assert.deepEqual(shadow.globalThresholdBaseline, { ok: false, stage: 'alignment' });
    assert.equal(shadow.ok, true, JSON.stringify(shadow)); assert.equal(shadow.correct, 40); assert.equal(shadow.review, 0);
    const mixed = cases.find(test => test.name === 'mixed marks in shadow');
    assert.equal(mixed.ok, true, JSON.stringify(mixed));
    assert.deepEqual([mixed.correct,mixed.wrong,mixed.blank,mixed.multiple,mixed.review], [36,1,1,1,1]);
    for (const name of ['too dark','missing fifth in shadow','damaged code in shadow']) {
      const result = cases.find(test => test.name === name); assert.equal(result.ok, false, JSON.stringify(result));
    }
    console.log('Printed 40-question sheet: clear/moderately blurred reads 40/40; small and strongly blurred sheets are refused with actionable diagnostics.');
    console.log('Same uneven-light frame: old global segmentation fails alignment; local segmentation reads40/40. Shadowed wrong/blank/multiple/faint marks retain correct classifications; darkness, missing fifth and damaged code remain refused.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
