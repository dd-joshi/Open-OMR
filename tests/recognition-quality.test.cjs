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
      const template = SheetExport.render(40, 2), ctx = template.getContext('2d');
      const layout = SheetLayout.create(40), key = 'ABCD'.repeat(10);
      layout.bubbles.forEach((row, question) => {
        ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(...row[question % 4], 10.7, 0, Math.PI * 2); ctx.fill();
      });
      return [
        { name: 'clear', sheetWidth: 650, blur: 0 },
        { name: 'moderate blur', sheetWidth: 650, blur: 1.5 },
        { name: 'too small', sheetWidth: 500, blur: 0 },
        { name: 'strong blur', sheetWidth: 650, blur: 2 },
      ].map(test => {
        const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = 720;
        const camera = canvas.getContext('2d'); camera.fillStyle = '#566066'; camera.fillRect(0, 0, canvas.width, canvas.height);
        camera.filter = `blur(${test.blur}px)`;
        const sheetHeight = test.sheetWidth * layout.height / layout.width;
        camera.drawImage(template, (canvas.width - test.sheetWidth) / 2, (canvas.height - sheetHeight) / 2, test.sheetWidth, sheetHeight);
        const image = camera.getImageData(0, 0, canvas.width, canvas.height);
        const result = OMR.detect(image.data, image.width, image.height);
        const grade = result.ok ? OMR.grade(OMR.classify(result.values), key) : null;
        return { ...test, ok: result.ok, count: result.count, message: result.message, diagnostics: result.diagnostics, correct: grade?.correct, review: grade?.review };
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
    console.log('Printed 40-question sheet: clear/moderately blurred reads 40/40; small and strongly blurred sheets are refused with actionable diagnostics.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
