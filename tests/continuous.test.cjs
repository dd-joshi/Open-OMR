const assert = require('node:assert/strict');
const { chromium } = require(process.env.OMR_PLAYWRIGHT || 'playwright-core');
const { fixture } = require('./browser.test.cjs');
const path = require('node:path'), os = require('node:os');
const url = process.env.OMR_TEST_URL || 'http://127.0.0.1:8000/OMR_Scanner_V1_1.html';

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.OMR_CHROMIUM });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
    await context.addInitScript(() => {
      localStorage.setItem('omr.v2.key', JSON.stringify({ version: 2, count: 10, answers: 'ABCDABCDAB' }));
      window.__spoken = [];
      window.__speechToken = 0; window.__synthSpeaking = false;
      Object.defineProperty(speechSynthesis, 'speaking', { configurable: true, get: () => window.__synthSpeaking });
      Object.defineProperty(speechSynthesis, 'pending', { configurable: true, get: () => false });
      speechSynthesis.speak = utterance => {
        const token = ++window.__speechToken, dropEnd = !!window.__dropSpeechEnd;
        window.__synthSpeaking = true; window.__spoken.push(utterance.text);
        setTimeout(() => {
          if (token !== window.__speechToken) return;
          window.__synthSpeaking = false;
          if (!dropEnd) utterance.onend?.();
        }, window.__speechDelay || 50);
      };
      speechSynthesis.cancel = () => { window.__speechToken++; window.__synthSpeaking = false; };
      window.__locks = [];
      Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => {
        const lock = new EventTarget(); lock.released = false;
        lock.release = async () => { lock.released = true; lock.dispatchEvent(new Event('release')); };
        window.__locks.push(lock); return lock;
      } } });
    });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url); await page.locator('#sheetpreview canvas').waitFor({ state: 'attached' });
    assert.equal(await page.locator('#continuous').isChecked(), true);
    assert.equal(await page.locator('#cyclemode').inputValue(), 'motion');
    assert.equal(await page.locator('#settletime').inputValue(), '300');
    const images = {};
    for (const [name, count, options] of [['paper',10,{angle:37}], ['wrongCount',11,{}], ['review',10,{kind:'mixed'}], ['blank',10,{kind:'blank'}], ['sevenA',10,{answers:'BCDDABCDAB'}], ['sevenB',10,{answers:'ABCDABCABC'}]]) {
      images[name] = (await fixture(page, count, options)).buffer.toString('base64');
    }
    await page.evaluate(async encoded => {
      window.__images = {};
      for (const [name, data] of Object.entries(encoded)) { const img = new Image(); img.src = 'data:image/png;base64,' + data; await img.decode(); __images[name] = img; }
      const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 900;
      window.__cameraCanvas = canvas; window.__scene = 'paper';
      const draw = () => {
        const ctx = canvas.getContext('2d'); ctx.fillStyle = '#203044'; ctx.fillRect(0,0,1200,900);
        ctx.fillStyle = '#29394D';
        for (let x = 0; x < 1200; x += 80) ctx.fillRect(x,0,6,900);
        for (let y = 0; y < 900; y += 80) ctx.fillRect(0,y,1200,6);
        if (window.__scene === 'light') { ctx.fillStyle = '#f2f2f2'; ctx.fillRect(0,0,1200,900); }
        if (__images[window.__scene]) {
          const img = __images[window.__scene], scale = Math.min(1200 / img.width, 900 / img.height);
          ctx.drawImage(img, (1200 - img.width * scale) / 2, (900 - img.height * scale) / 2, img.width * scale, img.height * scale);
        }
        if (['outside','moving','exposure','stacking'].includes(window.__scene)) {
          const img = __images[window.__scene === 'moving' ? (window.__movingImage || 'paper') : 'paper'];
          const scale = Math.min(1200 / img.width, 900 / img.height);
          const dx = window.__scene === 'moving' ? 65 + Math.sin(performance.now() / 137) * 25 : 0;
          ctx.drawImage(img, (1200 - img.width * scale) / 2 + dx, (900 - img.height * scale) / 2, img.width * scale, img.height * scale);
          if (window.__scene === 'outside') { ctx.fillStyle = '#bd8b6b'; ctx.fillRect(0,0,65,45); }
          if (window.__scene === 'exposure') { ctx.fillStyle = '#ffffff0c'; ctx.fillRect(0,0,1200,900); }
          if (window.__scene === 'stacking') {
            // The top of the old sheet and its markers remain visible during the swap.
            ctx.save(); ctx.beginPath(); ctx.rect(0,400,1200,500); ctx.clip();
            ctx.fillStyle = '#f2f2f2'; ctx.fillRect(0,400,1200,500);
            const dy = 130 + Math.sin(performance.now()/137)*30;
            ctx.drawImage(img,(1200-img.width*scale)/2,(900-img.height*scale)/2+dy,img.width*scale,img.height*scale);
            ctx.restore();
          }
        }
        if (window.__scene === 'hand') { ctx.fillStyle = '#bd8b6b'; ctx.fillRect(80,70,1050,760); }
        if (window.__scene === 'partial') { ctx.drawImage(__images.paper, 150,100,1000,700); ctx.fillStyle = '#bd8b6b'; ctx.fillRect(100,100,900,450); }
        if (window.__scene === 'changedDesk') { ctx.fillStyle = '#405874'; ctx.fillRect(0,0,1200,900); }
      };
      navigator.mediaDevices.getUserMedia = async () => {
        const stream = canvas.captureStream(10); window.__stream = stream;
        window.__timer = setInterval(draw, 100); return stream;
      };
    }, images);
    const setScene = kind => page.evaluate(kind => { window.__scene = kind; }, kind);
    const waitPhase = phase => page.waitForFunction(phase => document.getElementById('scanner').dataset.cyclePhase === phase, phase);
    const spoken = () => page.evaluate(() => window.__spoken.length);
    async function expectNextRead(expected, maximumMs = 2200) {
      const started = Date.now();
      try { await page.waitForFunction(expected => __spoken.length >= expected, expected, { timeout: maximumMs + 1000 }); }
      catch (error) { console.error(await page.evaluate(() => ({ phase: document.getElementById('scanner').dataset.cyclePhase, status: document.getElementById('status').textContent, spoken: __spoken }))); throw error; }
      const elapsed = Date.now() - started;
      assert.equal(await spoken(), expected, 'A stable paper must produce exactly one announcement.');
      assert.ok(elapsed < maximumMs, `Read took ${elapsed} ms; expected < ${maximumMs} ms.`);
      return elapsed;
    }

    // Default stand mode must read without changing any options or pressing Next.
    const initialStarted = Date.now();
    await page.locator('#start').click();
    await expectNextRead(1, 2600);
    assert.equal(await page.locator('#score').textContent(), '10 / 10');
    assert.equal(await page.locator('#scanner').getAttribute('data-cycle-phase'), 'held');
    await page.waitForTimeout(1400); assert.equal(await spoken(), 1);
    console.log(`Default motion auto scan reads the first paper without setup (${Date.now()-initialStarted-1400} ms); untouched paper stays silent: passed`);

    // First align the paper, then swap only its answer vector at the exact same position.
    await setScene('sevenA'); await expectNextRead(2);
    assert.equal(await page.locator('#score').textContent(), '7 / 10');
    const identicalPositionStarted = Date.now();
    await setScene('sevenB'); await expectNextRead(3);
    assert.equal(await page.locator('#score').textContent(), '7 / 10');
    assert.deepEqual(await page.evaluate(() => __spoken.slice(1,3)), ['7','7']);
    assert.ok(Date.now()-identicalPositionStarted < 2500);
    await page.waitForTimeout(1300); assert.equal(await spoken(), 3);
    console.log('Instantaneous same-position different answer vectors with equal marks each announce once: passed');

    // Actual visible change still allows a fresh read of pixel-identical answers.
    await setScene('hand'); await page.waitForTimeout(1200); assert.equal(await spoken(), 3);
    await setScene('sevenB'); await expectNextRead(4);
    assert.equal(await page.evaluate(() => __spoken[3]), '7');
    // Some mobile speech engines stop speaking without delivering their end event.
    await page.evaluate(() => { window.__dropSpeechEnd = true; });
    await page.locator('#next').click(); await expectNextRead(5);
    await page.waitForFunction(() => !speechSynthesis.speaking);
    await page.evaluate(() => { window.__dropSpeechEnd = false; });
    await setScene('sevenA'); await expectNextRead(6, 3000);
    assert.equal(await page.evaluate(() => __spoken[5]), '7');
    console.log('Idle speech engine with missing end callback recovers for the next aligned paper: passed');
    const streamTrackId = await page.evaluate(() => __stream.getVideoTracks()[0].id);
    await page.locator('#continuous').uncheck();
    assert.equal(await page.locator('#stop').isVisible(), true);
    assert.equal(await page.evaluate(() => __stream.getVideoTracks()[0].readyState), 'live');
    await page.waitForTimeout(650); assert.equal(await spoken(), 6);
    const manualStarted = Date.now();
    await page.locator('#next').click(); await expectNextRead(7, 1800);
    assert.equal(await page.locator('#score').textContent(), '7 / 10');
    console.log(`Visible change with identical paper and manual Next fast read (${Date.now()-manualStarted} ms): passed`);
    await page.locator('#continuous').check();
    if (!await page.locator('#continuoussettings').evaluate(el => el.open)) await page.locator('#standsummary').click();
    await page.locator('#settletime').selectOption('1500');
    assert.equal(await page.locator('#stop').isVisible(), true);
    assert.equal(await page.evaluate(() => __stream.getVideoTracks()[0].id), streamTrackId);
    assert.equal(await page.evaluate(() => __stream.getVideoTracks()[0].readyState), 'live');
    await page.waitForTimeout(650); assert.equal(await spoken(), 7);
    console.log('Hot auto/manual and hold-time changes keep the same live camera and do not reread the held paper: passed');
    await page.locator('#stop').click(); await page.evaluate(() => { clearInterval(__timer); window.__spoken=[]; window.__scene='paper'; });
    if (process.env.OMR_TEST_QUICK_ONLY === '1') {
      assert.equal(await page.evaluate(() => __stream.getTracks().every(track => track.readyState === 'ended')), true);
      assert.equal(await page.evaluate(() => __locks.every(lock => lock.released)), true);
      assert.deepEqual(errors, []);
      console.log('Focused default fast-cycle regression and resource cleanup: passed');
      return;
    }

    // Keep the previous longer-hold regression coverage explicit, rather than
    // making its two-second timing assertions depend on today's faster default.
    await page.locator('#continuous').check();
    if (!await page.locator('#continuoussettings').evaluate(el => el.open)) await page.locator('#standsummary').click();
    await page.locator('#settletime').selectOption('2000');
    if (process.env.OMR_TEST_MOTION_ONLY !== '1') {
    await page.locator('#cyclemode').selectOption('empty'); await page.locator('#start').click();
    await waitPhase('setup'); await page.waitForTimeout(1300); assert.equal(await spoken(), 0);
    await page.locator('#calibrate').click();
    await page.waitForFunction(() => document.getElementById('status').textContent.includes('Remove the paper before'));
    assert.equal(await spoken(), 0);
    await setScene('light');
    await page.waitForFunction(() => document.getElementById('status').textContent.includes('Use a darker desk'));
    await setScene('desk'); await waitPhase('ready');
    assert.equal(await spoken(), 0);
    console.log('No capture during setup, sheet-in-calibration and light-desk rejection: passed');

    await setScene('paper'); await waitPhase('held');
    assert.equal(await spoken(), 1);
    assert.equal(await page.locator('#score').textContent(), '10 / 10');
    assert.equal(await page.evaluate(() => __spoken[0]), '10');
    await page.waitForTimeout(1500); assert.equal(await spoken(), 1);
    for (const scene of ['hand','partial','changedDesk']) { await setScene(scene); await page.waitForTimeout(1600); assert.equal(await spoken(), 1); assert.equal(await page.locator('#scanner').getAttribute('data-cycle-phase'), 'held'); }
    await setScene('desk'); await page.waitForTimeout(400); await setScene('paper'); await page.waitForTimeout(1400);
    assert.equal(await spoken(), 1); assert.equal(await page.locator('#scanner').getAttribute('data-cycle-phase'), 'held');
    console.log('Writing hold, hand, partially covered sheet, changed background and brief gaps do not reannounce: passed');

    await setScene('desk'); await waitPhase('ready'); await setScene('paper'); await waitPhase('held');
    assert.equal(await spoken(), 2);
    assert.equal(await page.evaluate(() => __spoken[1]), '10');
    // A direct paper replacement without a clear gap must stay locked.
    await setScene('review'); await page.waitForTimeout(1600); assert.equal(await spoken(), 2);
    await setScene('desk'); await waitPhase('ready'); await setScene('wrongCount');
    await page.waitForFunction(() => document.getElementById('status').textContent.includes('paper has 11 questions'));
    assert.equal(await spoken(), 2);
    await setScene('review'); await waitPhase('held'); assert.equal(await spoken(), 3);
    assert.match(await page.evaluate(() => __spoken[2]), /Review needed/);
    assert.equal(await page.locator('#score').textContent(), '6–7 / 10');
    console.log('Identical next sheet/score is announced again, direct swap stays locked, count mismatch is blocked, uncertain marks request review: passed');

    // The next paper waits for the previous utterance to finish.
    await setScene('desk'); await waitPhase('ready');
    await page.evaluate(() => { window.__speechDelay = 6000; });
    await setScene('blank'); await waitPhase('held'); assert.equal(await spoken(), 4);
    assert.equal(await page.locator('#score').textContent(), '0 / 10');
    await setScene('desk'); await waitPhase('ready'); await setScene('blank');
    await page.waitForTimeout(1500); assert.equal(await spoken(), 4);
    await page.waitForFunction(() => window.__spoken.length === 5);
    assert.equal(await page.evaluate(() => __spoken[4]), '0');
    console.log('Repeated zero score and speech completion gate: passed');
    await page.screenshot({ path: path.join(os.tmpdir(), 'omr-browser-results', 'continuous-result.png') });
    await page.locator('#stop').click();
    assert.equal(await page.evaluate(() => __stream.getTracks().every(track => track.readyState === 'ended')), true);
    assert.equal(await page.evaluate(() => __locks.every(lock => lock.released)), true);
    await page.evaluate(() => clearInterval(__timer));
    }
    // Motion mode: no baseline, dark desk or empty gap is required.
    if (!await page.locator('#continuoussettings').evaluate(el => el.open)) await page.locator('#standsummary').click();
    await page.locator('#cyclemode').selectOption('motion');
    await page.evaluate(() => { window.__speechDelay = 50; window.__spoken = []; window.__scene = 'paper'; });
    await page.locator('#start').click();
    await waitPhase('held'); assert.equal(await spoken(), 1);
    assert.equal(await page.locator('#calibrate').isHidden(), true);
    for (const name of ['paper', 'outside', 'exposure', 'paper']) { await setScene(name); await page.waitForTimeout(1200); assert.equal(await spoken(), 1); }
    console.log('Motion mode starts without calibration; stationary paper, activity outside the grid and small exposure changes remain locked: passed');

    await setScene('moving'); await page.waitForTimeout(2800); assert.equal(await spoken(), 1);
    const settledAt = Date.now(); await setScene('paper');
    await page.waitForFunction(() => __spoken.length === 2);
    assert.equal(Date.now() - settledAt >= 1900, true);
    assert.equal(await page.evaluate(() => __spoken[1]), '10');
    console.log('Visible movement → 2-second steady view → same answers and same score spoken again: passed');

    await setScene('stacking'); await page.waitForTimeout(1800); await setScene('paper');
    await page.waitForFunction(() => __spoken.length === 3);
    assert.equal(await page.locator('#score').textContent(), '10 / 10');
    console.log('Overlapping sheet swap with old markers still visible triggers a fresh read: passed');

    async function swapTo(name, expected) {
      await page.evaluate(name => { window.__movingImage = name; window.__scene = 'moving'; }, name);
      await page.waitForTimeout(1000); await setScene(name);
      try { await page.waitForFunction(expected => __spoken.length === expected, expected); }
      catch (error) { console.error(await page.evaluate(() => ({ phase: document.getElementById('scanner').dataset.cyclePhase, status: document.getElementById('status').textContent, spoken: __spoken }))); throw error; }
    }
    await swapTo('sevenA', 4); assert.equal(await page.locator('#score').textContent(), '7 / 10');
    await swapTo('sevenB', 5); assert.equal(await page.locator('#score').textContent(), '7 / 10');
    assert.equal(await page.evaluate(() => __spoken[4]), '7');
    await swapTo('blank', 6); assert.equal(await page.locator('#score').textContent(), '0 / 10');
    await swapTo('blank', 7); assert.equal(await page.locator('#score').textContent(), '0 / 10');
    console.log('Different responses with equal scores, and repeated zero scores, each announce once: passed');

    await page.locator('#pauseauto').click(); await waitPhase('paused');
    await page.evaluate(() => { window.__movingImage = 'paper'; window.__scene = 'moving'; });
    await page.waitForTimeout(1600); await setScene('paper'); await page.waitForTimeout(2300);
    assert.equal(await spoken(), 7);
    await page.locator('#pauseauto').click(); await page.waitForTimeout(2300); assert.equal(await spoken(), 7);
    await page.locator('#next').click(); await page.waitForFunction(() => __spoken.length === 8);
    console.log('Pause ignores writing/handling; resume does not count unseen motion; manual Next remains available: passed');

    await page.evaluate(() => { window.__movingImage = 'wrongCount'; window.__scene = 'moving'; });
    await page.waitForTimeout(1000); await setScene('wrongCount');
    await page.waitForFunction(() => document.getElementById('status').textContent.includes('paper has 11 questions'));
    assert.equal(await spoken(), 8);
    await setScene('review'); await page.waitForFunction(() => __spoken.length === 9);
    assert.match(await page.evaluate(() => __spoken[8]), /Review needed/);
    assert.equal(await page.locator('#score').textContent(), '6–7 / 10');
    console.log('Motion never bypasses count validation or uncertain-mark review: passed');
    await page.screenshot({ path: path.join(os.tmpdir(), 'omr-browser-results', 'motion-result.png') });
    await page.locator('#stop').click(); await page.evaluate(() => clearInterval(__timer));
    for (const count of [1,40]) {
      await page.locator('#mode-key').click(); await page.locator('#keycount').fill(String(count));
      await page.locator('#keygrid select').evaluateAll(selects => selects.forEach((select,i) => { select.value = 'ABCD'[i%4]; select.dispatchEvent(new Event('change')); }));
      await page.locator('#savekey').click();
      const data = (await fixture(page,count,{angle:count===1?0:143})).buffer.toString('base64');
      await page.evaluate(async data => { const img = new Image(); img.src='data:image/png;base64,'+data; await img.decode(); __images.extreme=img; window.__spoken=[]; window.__scene='extreme'; window.__movingImage='extreme'; }, data);
      await page.locator('#start').click(); await page.waitForFunction(() => __spoken.length === 1);
      assert.equal(await page.locator('#score').textContent(), `${count} / ${count}`);
      await swapTo('extreme',2);
      assert.equal(await page.locator('#score').textContent(), `${count} / ${count}`);
      await page.locator('#stop').click(); await page.evaluate(() => clearInterval(__timer));
      console.log(`${count}-question sheet: motion → same sheet/score again: passed`);
    }
    assert.deepEqual(errors, []);
    console.log('Camera and screen wake lock release: passed');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
