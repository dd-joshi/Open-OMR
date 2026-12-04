/* Optional browser regression check: requires playwright-core and Chromium. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.OMR_PLAYWRIGHT || 'playwright-core');
const url = process.env.OMR_TEST_URL || 'http://127.0.0.1:8000/OMR_Scanner_V1_1.html';

async function fixture(page, count, { kind = 'key', angle = 0, format = 'png', answers } = {}) {
  const dataURL = await page.evaluate(({ count, kind, angle, format, answers }) => {
    const canvas = SheetExport.render(count), ctx = canvas.getContext('2d'), layout = SheetLayout.create(count);
    layout.bubbles.forEach((row, q) => {
      if (kind === 'blank' || (kind === 'mixed' && q === 2)) return;
      let option = answers ? 'ABCD'.indexOf(answers[q]) : q % 4;
      if (option < 0) return;
      if (kind === 'mixed' && q === 1) option = (option + 1) % 4;
      const fill = (o, radius = 10.7) => { ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(...row[o], radius, 0, 2 * Math.PI); ctx.fill(); };
      fill(option, kind === 'mixed' && q === 4 ? 4.8 : 10.7);
      if (['mixed', 'multiple'].includes(kind) && q === 3) fill((option + 1) % 4);
    });
    const rad = angle * Math.PI / 180, output = document.createElement('canvas');
    output.width = Math.ceil(Math.abs(canvas.width * Math.cos(rad)) + Math.abs(canvas.height * Math.sin(rad))) + 80;
    output.height = Math.ceil(Math.abs(canvas.width * Math.sin(rad)) + Math.abs(canvas.height * Math.cos(rad))) + 80;
    const out = output.getContext('2d'); out.fillStyle = '#f2f2f2'; out.fillRect(0, 0, output.width, output.height);
    out.translate(output.width / 2, output.height / 2); out.rotate(rad); out.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
    return output.toDataURL(format === 'jpg' ? 'image/jpeg' : 'image/png', .93);
  }, { count, kind, angle, format, answers });
  return { name: `fixture-${count}-${kind}.${format}`, mimeType: format === 'jpg' ? 'image/jpeg' : 'image/png', buffer: Buffer.from(dataURL.split(',')[1], 'base64') };
}
async function upload(page, count, options) {
  await page.locator('#file').setInputFiles(await fixture(page, count, options));
  await page.waitForFunction(() => !document.getElementById('status').textContent.includes('Reading photo'));
}
async function main() {
  const artifacts = path.join(os.tmpdir(), 'omr-browser-results'); await fs.mkdir(artifacts, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: process.env.OMR_CHROMIUM });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true });
    await context.addInitScript(() => {
      window.__spoken = [];
      window.speechSynthesis.speak = utterance => window.__spoken.push(utterance.text);
      window.speechSynthesis.cancel = () => {};
    });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url); await page.locator('#sheetpreview canvas').waitFor({ state: 'attached' });
    assert.equal(await page.locator('#mode-student').isDisabled(), true);
    assert.equal(await page.locator('#savekey').isDisabled(), true);
    assert.equal(await page.locator('#voice').isHidden(), true);
    assert.equal(await page.locator('#keyeditor').isHidden(), true);
    assert.equal(await page.locator('.mode-tabs button').count(), 3);
    await page.screenshot({ path: path.join(artifacts, 'desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(artifacts, 'mobile.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 1000 });

    await page.locator('#mode-sheet').click();
    assert.equal(await page.locator('#scanner').isHidden(), true);
    await page.locator('#sheetcount').fill('41'); assert.equal(await page.locator('#download').isDisabled(), true);
    await page.locator('#sheetcount').fill('17');
    for (const format of ['png', 'jpg']) {
      await page.locator('#mode-sheet').click();
      await page.locator('#format').selectOption(format);
      const ready = page.waitForEvent('download'); await page.locator('#download').click();
      const download = await ready, target = path.join(artifacts, download.suggestedFilename()); await download.saveAs(target);
      const bytes = await fs.readFile(target);
      assert.equal(format === 'png' ? bytes.subarray(1, 4).toString() : bytes.subarray(0, 2).toString('hex'), format === 'png' ? 'PNG' : 'ffd8');
      await page.locator('#mode-key').click();
      await page.locator('#file').setInputFiles(target);
      await page.waitForFunction(() => !document.getElementById('status').textContent.includes('Reading photo'));
      assert.equal(await page.locator('#keycount').inputValue(), '17');
      assert.equal(await page.locator('#savekey').isDisabled(), true);
    }
    console.log('PNG/JPG download → blank scan → exact question count: passed');

    await upload(page, 17, { angle: 90 });
    assert.match(await page.locator('#status').textContent(), /Answer key scanned/);
    assert.equal(await page.locator('#keygrid select').evaluateAll(elements => elements.map(e => e.value).join('')), 'ABCDABCDABCDABCDA');
    assert.equal(await page.locator('#savekey').isEnabled(), true);
    await page.locator('#savekey').click();
    assert.equal(await page.locator('#totalquestions').textContent(), '17');
    assert.equal(await page.locator('#totalmarks').textContent(), '17');
    assert.equal(await page.locator('#photo').isHidden(), true);
    assert.equal(await page.locator('#voice').isVisible(), true);
    assert.equal(await page.locator('#resultcontent').isHidden(), true);
    assert.equal(await page.locator('#resultempty').isVisible(), true);
    assert.equal(await page.evaluate(() => window.__spoken.length), 0);
    await upload(page, 17, { angle: 180, format: 'jpg' });
    assert.equal(await page.locator('#score').textContent(), '17 correct');
    assert.equal(await page.locator('#scoretotal').textContent(), 'of 17');
    assert.equal(await page.locator('#overlay').getAttribute('data-state'), 'approved');
    assert.equal(await page.locator('#overlay').evaluate(canvas => canvas.getContext('2d').strokeStyle), '#2f6f4f');
    assert.equal(await page.evaluate(() => window.__spoken.at(-1)), '17');
    await page.reload(); await page.locator('#sheetpreview canvas').waitFor({ state: 'attached' });
    assert.equal(await page.locator('#totalquestions').textContent(), '17');
    assert.equal(await page.locator('#score').textContent(), '—');
    assert.equal(await page.locator('#mode-key').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#keyeditor').isHidden(), true);
    await page.locator('#manualkey').click();
    assert.equal(await page.locator('#keygrid select').evaluateAll(selects => selects.every(select => select.value === '')), true);
    assert.equal(await page.locator('#savekey').isDisabled(), true);
    await page.locator('#mode-student').click();
    console.log('Rotated scanned key → save → student score/speech → reload persistence: passed');

    await upload(page, 17, { angle: 37, kind: 'mixed' });
    assert.equal(await page.locator('#score').textContent(), '13 correct');
    assert.equal(await page.locator('#summary').textContent(), '1 blank · 1 wrong');
    assert.equal(await page.evaluate(() => window.__spoken.at(-1)), 'Review needed. 13 confirmed marks.');
    assert.equal(await page.locator('#reviewnote').textContent(), 'Check Q4, Q5');
    assert.equal(await page.locator('#answerbreakdown').evaluate(el => el.open), false);
    await upload(page, 17, { kind: 'multiple' });
    assert.equal(await page.locator('#score').textContent(), '16 correct');
    assert.equal(await page.locator('#reviewnote').textContent(), 'Check Q4');
    assert.equal(await page.evaluate(() => window.__spoken.at(-1)), 'Review needed. 16 confirmed marks.');
    const spokenBeforeMismatch = await page.evaluate(() => window.__spoken.length);
    await upload(page, 16, {});
    assert.match(await page.locator('#status').textContent(), /paper has 16 questions. Your answer key has 17/);
    assert.equal(await page.locator('#score').textContent(), '—');
    assert.equal(await page.evaluate(() => window.__spoken.length), spokenBeforeMismatch);
    await page.locator('#file').setInputFiles({ name: 'broken.png', mimeType: 'image/png', buffer: Buffer.from('invalid image') });
    await page.waitForFunction(() => document.getElementById('status').textContent.includes('Could not read this photo'));
    assert.equal(await page.locator('#photo').isHidden(), true);
    assert.equal(await page.locator('#hint').isVisible(), true);
    console.log('Wrong/blank/multiple/faint answers, mismatched count and failed upload: passed');

    await page.locator('#mode-key').click(); await upload(page, 40, { angle: 270 });
    assert.match(await page.locator('#status').textContent(), /Answer key scanned/);
    await page.locator('#savekey').click(); await upload(page, 40, { angle: 143, kind: 'mixed' });
    assert.equal(await page.locator('#score').textContent(), '36 correct');
    await page.screenshot({ path: path.join(artifacts, 'graded-40.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.screenshot({ path: path.join(artifacts, 'graded-40-mobile.png'), fullPage: true });
    await page.setViewportSize({ width: 1280, height: 1000 });

    // A real MediaStream from a canvas verifies the video loop and its capture lock.
    const cameraInput = await fixture(page, 40, { angle: 90 });
    await page.evaluate(async data => {
      const img = new Image(); img.src = 'data:image/png;base64,' + data; await img.decode();
      const canvas = document.createElement('canvas'); canvas.width = img.width; canvas.height = img.height;
      canvas.getContext('2d').drawImage(img, 0, 0); window.__cameraCanvas = canvas;
      navigator.mediaDevices.getUserMedia = async () => {
        window.__testStream = canvas.captureStream(10);
        // Canvas streams emit new frames only after drawing, like a camera's continuous feed.
        window.__cameraTimer = setInterval(() => {
          const ctx=canvas.getContext('2d');
          if (window.__cameraCovered) { ctx.fillStyle='#957455'; ctx.fillRect(0,0,canvas.width,canvas.height); }
          else ctx.drawImage(img, 0, 0);
        }, 100);
        return window.__testStream;
      };
    }, cameraInput.buffer.toString('base64'));
    const beforeCamera = await page.evaluate(() => window.__spoken.length);
    await page.locator('#start').click();
    await page.waitForFunction(() => document.getElementById('score').textContent === '40 correct');
    await page.waitForTimeout(800);
    assert.equal(await page.evaluate(() => window.__spoken.length), beforeCamera + 1);
    await page.evaluate(() => {window.__cameraCovered=true;});
    await page.waitForTimeout(1200);
    await page.evaluate(() => {window.__cameraCovered=false;});
    await page.waitForFunction(n => window.__spoken.length === n + 2, beforeCamera);
    await page.locator('#stop').click();
    await page.evaluate(() => clearInterval(window.__cameraTimer));
    assert.equal(await page.evaluate(() => window.__testStream.getTracks().every(t => t.readyState === 'ended')), true);
    await page.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Denied', 'NotAllowedError'); }; });
    await page.locator('#start').click();
    await page.waitForFunction(() => document.getElementById('status').textContent.includes('access was denied'));
    assert.equal(await page.locator('#start').isEnabled(), true);
    console.log('40-question scan, live video stability, automatic next paper, stop and denied camera: passed');
    assert.deepEqual(errors, []);

    // Touch devices: narrow phones, larger phones, tablets and landscape.
    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, reducedMotion: 'reduce' });
    await mobile.addInitScript(() => {
      localStorage.setItem('omr.v2.key', JSON.stringify({ version: 2, count: 40, answers: 'ABCD'.repeat(10) }));
      window.speechSynthesis.speak = () => {};
      window.speechSynthesis.cancel = () => {};
    });
    const phone = await mobile.newPage(); await phone.goto(url); await phone.locator('#sheetpreview canvas').waitFor({ state: 'attached' });
    await phone.locator('#mode-student').click();
    for (const [width, height] of [[320,568], [360,800], [390,844], [430,932], [768,1024], [844,390]]) {
      await phone.setViewportSize({ width, height });
      const layout = await phone.evaluate(() => ({
        overflow: document.documentElement.scrollWidth > innerWidth,
        shortButtons: [...document.querySelectorAll('button, .mobile-nav a')].filter(el => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height < 44).length,
        smallInputs: [...document.querySelectorAll('input:not([type=checkbox]), select')].filter(el => el.getBoundingClientRect().width > 0 && parseFloat(getComputedStyle(el).fontSize) < 16).length,
      }));
      assert.deepEqual(layout, { overflow: false, shortButtons: 0, smallInputs: 0 }, `${width}×${height}`);
    }
    await phone.setViewportSize({ width: 390, height: 844 });
    await phone.screenshot({ path: path.join(artifacts, 'palette-mobile-start.png'), fullPage: true });
    await upload(phone, 40, { angle: 37, kind: 'mixed' });
    await phone.waitForFunction(() => {
      const result = document.getElementById('resultpanel').getBoundingClientRect();
      return result.top >= 60 && result.bottom <= innerHeight;
    });
    assert.equal(await phone.locator('#mode-student').getAttribute('aria-pressed'), 'true');
    const repeatBox = await phone.locator('#repeat').boundingBox();
    assert.equal(repeatBox.y > 0 && repeatBox.y + repeatBox.height < 780, true);
    await phone.screenshot({ path: path.join(artifacts, 'palette-mobile-result.png') });
    await phone.locator('#mode-sheet').click();
    await phone.locator('#downloadpanel').waitFor({ state: 'visible' });
    assert.equal(await phone.locator('#mode-sheet').getAttribute('aria-pressed'), 'true');
    assert.ok((await phone.locator('#downloadpanel').boundingBox()).y < 400);
    await phone.screenshot({ path: path.join(artifacts, 'palette-mobile-download.png') });
    await phone.locator('#mode-key').click();
    assert.equal(await phone.locator('#voice').isHidden(), true);
    await phone.locator('#manualkey').click();
    await phone.locator('#keycount').fill('40');
    assert.equal(await phone.locator('#keygrid select').count(), 40);
    console.log('Touch layouts 320–844 px, readable inputs, 44 px targets, result controls and download shortcut: passed');

    const blocked = await browser.newContext();
    await blocked.addInitScript(() => { Storage.prototype.getItem = Storage.prototype.setItem = () => { throw new Error('Storage blocked'); }; });
    const sessionPage = await blocked.newPage(); await sessionPage.goto(url);
    await sessionPage.locator('#manualkey').click();
    await sessionPage.locator('#keycount').fill('1'); await sessionPage.locator('#keygrid select').selectOption('A');
    await sessionPage.locator('#savekey').click();
    assert.equal(await sessionPage.locator('#savedstate').textContent(), 'Key ready · this session');
    console.log('Storage unavailable → session answer key: passed');
    console.log(`Browser checks passed. Screenshots and sample downloads: ${artifacts}`);
  } finally { await browser.close(); }
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { fixture, upload };
