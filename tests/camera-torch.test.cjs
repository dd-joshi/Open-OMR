/* Real video frames with a simulated camera driver exercise torch lifecycle. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.OMR_PLAYWRIGHT || 'playwright-core');
const { fixture } = require('./browser.test.cjs');
const url = process.env.OMR_TEST_URL || 'http://127.0.0.1:8000/OMR_Scanner_V1_1.html';

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.OMR_CHROMIUM });
  try {
    const page = await browser.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('omr.v2.key', JSON.stringify({ version: 2, count: 10, answers: 'ABCDABCDAB' }));
      window.__spoken = [];
      speechSynthesis.speak = utterance => { __spoken.push(utterance.text); setTimeout(() => utterance.onend?.(), 30); };
      speechSynthesis.cancel = () => {};
    });
    await page.goto(url);
    await page.locator('#mode-student').click();
    const sheet = await fixture(page, 10);
    await page.evaluate(async data => {
      const image = new Image(); image.src = 'data:image/png;base64,' + data; await image.decode();
      const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 900;
      const draw = () => canvas.getContext('2d').drawImage(image, 0, 0, 1200, 900);
      draw(); window.__draw = setInterval(draw, 100);
      window.__capability = 'boolean'; window.__calls = []; window.__tracks = [];
      navigator.mediaDevices.getUserMedia = async () => {
        const stream = canvas.captureStream(10), track = stream.getVideoTracks()[0];
        const settings = track.getSettings.bind(track), stop = track.stop.bind(track);
        track.__light = false;
        track.getCapabilities = () => {
          if (__capability === 'throws') throw new Error('Driver unavailable');
          if (__capability === 'missing') return {};
          return { torch: __capability === 'array' ? [false, true] : __capability !== 'unsupported' };
        };
        track.getSettings = () => ({ ...settings(), torch: track.__light });
        track.applyConstraints = async constraints => {
          const enabled = constraints.advanced[0].torch;
          __calls.push({ id: track.id, enabled });
          if (window.__failNext) { window.__failNext = false; throw new Error('Driver failure'); }
          if (window.__delayNext) {
            window.__delayNext = false;
            await new Promise(resolve => { window.__releaseTorch = resolve; });
          }
          if (track.readyState === 'ended') throw new DOMException('Track ended', 'InvalidStateError');
          if (!window.__ignoreTorch) track.__light = enabled;
        };
        track.stop = () => { track.__light = false; stop(); };
        __tracks.push(track); return stream;
      };
    }, sheet.buffer.toString('base64'));

    const expectLight = enabled => page.waitForFunction(enabled =>
      document.getElementById('torch').getAttribute('aria-pressed') === String(enabled) &&
      !document.getElementById('torch').disabled, enabled);
    async function start(capability = 'boolean') {
      await page.evaluate(capability => { window.__capability = capability; }, capability);
      await page.locator('#start').click();
      await page.waitForFunction(() => document.getElementById('score').textContent === '10 correct');
    }
    assert.equal(await page.locator('#next').count(), 0);
    assert.equal(await page.locator('#torch').isHidden(), true);
    await start();
    const originalTrack = await page.evaluate(() => __tracks.at(-1).id);
    await page.locator('#torch').click(); await expectLight(true);
    assert.equal(await page.locator('#torch').textContent(), 'Light on');
    await page.waitForTimeout(1300);
    assert.equal(await page.evaluate(() => __spoken.length), 1, 'A flashlight change must retain the graded-paper lock.');
    assert.equal(await page.evaluate(() => __tracks.at(-1).id), originalTrack);
    assert.equal(await page.locator('#overlay').getAttribute('data-state'), 'approved');
    await page.locator('#torch').click(); await expectLight(false);
    assert.equal(await page.locator('#torch').textContent(), 'Flashlight');
    assert.deepEqual(await page.evaluate(() => __calls.map(call => call.enabled)), [true, false]);
    console.log('Torch on/off preserves the live track, exposure settles, and a held paper stays silent.');

    await page.evaluate(() => { window.__failNext = true; });
    await page.locator('#torch').click();
    await page.locator('#torchstatus').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#torch').getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator('#torch').isEnabled(), true);
    await page.locator('#torch').click(); await expectLight(true);
    assert.equal(await page.locator('#torchstatus').isHidden(), true);
    await page.locator('#stop').click();
    assert.equal(await page.evaluate(() => __tracks.at(-1).readyState), 'ended');
    assert.equal(await page.evaluate(() => __tracks.at(-1).__light), false);
    assert.equal(await page.evaluate(() => __calls.at(-1).enabled), false);
    assert.equal(await page.locator('#torch').isHidden(), true);
    console.log('Driver failure is retryable and stopping explicitly turns off and releases the light.');

    for (const capability of ['unsupported', 'missing', 'throws']) {
      await start(capability);
      assert.equal(await page.locator('#torch').isHidden(), true, capability);
      await page.locator('#stop').click();
    }
    await start('array');
    assert.equal(await page.locator('#torch').isVisible(), true);
    await page.evaluate(() => { window.__ignoreTorch = true; });
    await page.locator('#torch').click();
    await page.locator('#torchstatus').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#torch').getAttribute('aria-pressed'), 'false');
    await page.evaluate(() => { window.__ignoreTorch = false; });
    await page.locator('#torch').click(); await expectLight(true);
    await page.locator('#mode-key').click();
    assert.equal(await page.locator('#torch').isHidden(), true);
    assert.equal(await page.evaluate(() => __tracks.at(-1).readyState), 'ended');
    assert.equal(await page.evaluate(() => __calls.at(-1).enabled), false);
    console.log('Boolean/array capabilities work, unsupported cameras keep scanning, and ignored settings are reported.');

    await page.locator('#mode-student').click(); await start();
    await page.evaluate(() => { window.__delayNext = true; });
    await page.locator('#torch').click();
    assert.equal(await page.locator('#torch').isDisabled(), true);
    const oldTrack = await page.evaluate(() => __tracks.at(-1).id);
    const oldOnCalls = await page.evaluate(id => __calls.filter(call => call.id === id && call.enabled).length, oldTrack);
    await page.evaluate(() => document.getElementById('torch').click());
    assert.equal(await page.evaluate(id => __calls.filter(call => call.id === id && call.enabled).length, oldTrack), oldOnCalls);
    await page.locator('#stop').click();
    await start();
    const newTrack = await page.evaluate(() => __tracks.at(-1).id);
    await page.evaluate(() => __releaseTorch());
    await page.waitForTimeout(200);
    assert.notEqual(newTrack, oldTrack);
    assert.equal(await page.locator('#torch').getAttribute('aria-pressed'), 'false');
    assert.equal(await page.locator('#torch').isEnabled(), true);
    assert.equal(await page.evaluate(() => __tracks.at(-1).__light), false);
    assert.equal(await page.evaluate(id => __calls.filter(call => call.id === id).length, newTrack), 0);
    await page.locator('#torch').click(); await expectLight(true);
    await page.locator('#file').setInputFiles(sheet);
    await page.waitForFunction(() => document.getElementById('score').textContent === '10 correct' && document.getElementById('torch').hidden);
    assert.equal(await page.evaluate(() => __tracks.every(track => track.readyState === 'ended' && !track.__light)), true);
    await page.evaluate(() => clearInterval(__draw));
    assert.deepEqual(errors, []);
    console.log('Repeated clicks, stop/restart during a pending toggle, tab changes and photo uploads release the correct camera.');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
