const assert = require('node:assert/strict');
const { chromium } = require(process.env.OMR_PLAYWRIGHT || 'playwright-core');
const { fixture } = require('./browser.test.cjs');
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
    assert.equal(await page.locator('#mode-key').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#keyempty').isVisible(), true);
    assert.equal(await page.locator('#keyeditor').isHidden(), true);
    assert.deepEqual(await page.locator('#keygrid select').evaluateAll(selects => selects.map(select => select.value)), Array(10).fill(''));
    assert.equal(await page.locator('#continuous, #cyclemode, #settletime, #calibrate').count(), 0);
    assert.equal(await page.locator('#mode-student').isEnabled(), true);
    await page.locator('#mode-student').click();
    console.log('Saved key remains available for grading; startup shows a fresh, empty answer-key draft: passed');
    const images = {};
    for (const [name, count, options] of [['paper',10,{angle:37}], ['wrongCount',11,{}], ['review',10,{kind:'mixed'}], ['blank',10,{kind:'blank'}], ['sevenA',10,{answers:'BCDDABCDAB'}], ['sevenB',10,{answers:'ABCDABCABC'}]]) {
      images[name] = (await fixture(page, count, options)).buffer.toString('base64');
    }
    await page.evaluate(async encoded => {
      window.__images = {};
      for (const [name, data] of Object.entries(encoded)) { const img = new Image(); img.src = 'data:image/png;base64,' + data; await img.decode(); __images[name] = img; }
      const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 900;
      window.__cameraCanvas = canvas; window.__scene = 'paper'; window.__drawTick = 0;
      const draw = () => {
        window.__drawTick++;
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
          // Change geometry on every camera frame, including across the fast
          // 300 ms hold. A sine-wave pause at its peak would not test motion.
          const dx = window.__scene === 'moving' ? 50 + (window.__drawTick % 2 ? 35 : -35) : 0;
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

    async function expectScore(correct, total, blank = 0, wrong = 0) {
      assert.equal(await page.locator('#score').textContent(), `${correct} correct`);
      assert.equal(await page.locator('#scoretotal').textContent(), `of ${total}`);
      assert.equal(await page.locator('#summary').textContent(), `${blank} blank · ${wrong} wrong`);
    }
    async function stopCamera() {
      await page.locator('#stop').click();
      await page.evaluate(() => clearInterval(__timer));
      assert.equal(await page.evaluate(() => __stream.getTracks().every(track => track.readyState === 'ended')), true);
      assert.equal(await page.evaluate(() => __locks.every(lock => lock.released)), true);
    }
    async function swapWithVisibleChange(name, expected) {
      // Four failed reads plus sustained pixel change distinguish removal from
      // one noisy/blurred frame. The identical answers can then be read again.
      await setScene('hand'); await page.waitForTimeout(1200);
      assert.equal(await spoken(), expected - 1, 'A covered or missing sheet must not be graded.');
      assert.equal(await page.locator('#overlay').isHidden(), true, 'An invalid current view must not retain the approved outline.');
      await setScene(name); await expectNextRead(expected);
      assert.equal(await page.locator('#overlay').getAttribute('data-state'), 'approved');
    }

    // Student scanning is automatic, with no setup choices or empty-desk step.
    const initialStarted = Date.now();
    await page.locator('#start').click();
    await expectNextRead(1, 2600);
    await expectScore(10, 10);
    assert.equal(await page.locator('#scanner').getAttribute('data-cycle-phase'), 'held');
    assert.equal(await page.evaluate(() => __spoken[0]), '10');
    await page.waitForTimeout(1400); assert.equal(await spoken(), 1);
    assert.equal(await page.locator('#overlay').getAttribute('data-state'), 'approved');
    assert.equal(await page.locator('#overlay').isVisible(), true);
    console.log(`Automatic first read (${Date.now()-initialStarted-1400} ms), short result wording, and untouched-paper silence: passed`);

    // These papers have identical geometry and different answer vectors, but
    // exactly the same score. A final-score deduplication would miss the swap.
    await setScene('sevenA'); await expectNextRead(2); await expectScore(7, 10, 0, 3);
    await setScene('sevenB'); await expectNextRead(3); await expectScore(7, 10, 0, 3);
    assert.deepEqual(await page.evaluate(() => __spoken.slice(1,3)), ['7','7']);
    await page.waitForTimeout(1300); assert.equal(await spoken(), 3);
    console.log('Same-position answer changes with equal scores each announce once: passed');

    await swapWithVisibleChange('sevenB', 4);
    assert.equal(await page.evaluate(() => __spoken[3]), '7');

    // Native speech may go idle without firing onend. It must not block the
    // following aligned paper forever; true long speech is tested below.
    await page.evaluate(() => { window.__dropSpeechEnd = true; });
    await page.locator('#next').click(); await expectNextRead(5);
    await page.waitForFunction(() => !speechSynthesis.speaking);
    await page.evaluate(() => { window.__dropSpeechEnd = false; });
    await setScene('sevenA'); await expectNextRead(6, 3000);
    assert.equal(await page.evaluate(() => __spoken[5]), '7');
    console.log('A dropped speech-end callback recovers when the voice engine is idle: passed');

    const manualStarted = Date.now();
    await page.locator('#next').click(); await expectNextRead(7, 1800);
    await expectScore(7, 10, 0, 3);
    await page.waitForTimeout(650); assert.equal(await spoken(), 7);
    console.log(`Manual Next reads the held paper promptly (${Date.now()-manualStarted-650} ms) and only once: passed`);
    await stopCamera();
    if (process.env.OMR_TEST_QUICK_ONLY === '1') {
      assert.deepEqual(errors, []);
      console.log('Focused automatic-cycle regressions and resource cleanup: passed');
      return;
    }

    await page.evaluate(() => { window.__speechDelay = 50; window.__spoken = []; window.__scene = 'paper'; });
    await page.locator('#start').click(); await expectNextRead(1, 2600);
    for (const name of ['paper', 'outside', 'exposure', 'paper']) {
      await setScene(name); await page.waitForTimeout(1200); assert.equal(await spoken(), 1);
      assert.equal(await page.locator('#overlay').getAttribute('data-state'), 'approved', 'The accepted paper stays green on subsequent live frames.');
    }
    console.log('Stationary paper, movement outside the grid, and small exposure changes stay silent: passed');

    await setScene('moving'); await page.waitForTimeout(1800);
    assert.equal(await spoken(), 1, 'Sustained marker movement must never pass the 300 ms steady hold.');
    await setScene('paper'); await expectNextRead(2);
    assert.equal(await page.evaluate(() => __spoken[1]), '10');
    console.log('Sustained real motion is rejected; a steady view of the same paper is read again: passed');

    await setScene('stacking'); await page.waitForTimeout(1800);
    await setScene('paper'); await expectNextRead(3);
    await expectScore(10, 10);
    console.log('An overlapping sheet change with old markers still visible rearms scanning: passed');

    await setScene('sevenA'); await expectNextRead(4); await expectScore(7, 10, 0, 3);
    await setScene('sevenB'); await expectNextRead(5); await expectScore(7, 10, 0, 3);
    await setScene('blank'); await expectNextRead(6); await expectScore(0, 10, 10, 0);
    await swapWithVisibleChange('blank', 7); await expectScore(0, 10, 10, 0);
    assert.deepEqual(await page.evaluate(() => __spoken.slice(5,7)), ['0','0']);
    console.log('Repeated equal scores, including zero, are announced for each verified paper change: passed');

    await page.locator('#pauseauto').click(); await waitPhase('paused');
    assert.equal(await page.locator('#pauseauto').getAttribute('aria-pressed'), 'true');
    await page.evaluate(() => { window.__movingImage = 'paper'; window.__scene = 'moving'; });
    await page.waitForTimeout(1600); await setScene('paper'); await page.waitForTimeout(1300);
    assert.equal(await spoken(), 7);
    await page.locator('#pauseauto').click(); await page.waitForTimeout(1300);
    assert.equal(await spoken(), 7, 'Resume must not infer a paper change that happened while paused.');
    await page.locator('#next').click(); await expectNextRead(8, 1800); await expectScore(10, 10);
    console.log('Pause ignores handling, Resume retains the lock, and Next paper permits a deliberate reread: passed');

    await page.evaluate(() => { window.__movingImage = 'wrongCount'; window.__scene = 'moving'; });
    await page.waitForTimeout(1000); await setScene('wrongCount');
    await page.waitForFunction(() => document.getElementById('status').textContent.includes('paper has 11 questions'));
    assert.equal(await spoken(), 8);
    assert.match(await page.locator('#status').textContent(), /answer key has 10/);
    await setScene('review'); await expectNextRead(9);
    await expectScore(6, 10, 1, 1);
    assert.equal(await page.locator('#reviewnote').textContent(), 'Check Q4, Q5');
    assert.equal(await page.locator('#answerbreakdown').evaluate(el => el.open), false);
    assert.equal(await page.evaluate(() => __spoken[8]), 'Review needed. 6 confirmed marks.');
    assert.equal(await page.locator('#resultstate').getAttribute('data-state'), 'review');
    console.log('Question-count mismatches stay ungraded; faint and multiple answers show concise review guidance without opening details: passed');

    await page.evaluate(() => { window.__speechDelay = 6000; });
    await setScene('blank'); await expectNextRead(10); await expectScore(0, 10, 10, 0);
    assert.equal(await page.evaluate(() => speechSynthesis.speaking), true);
    await page.evaluate(() => { window.__speechDelay = 50; });
    await setScene('hand'); await page.waitForTimeout(1200); await setScene('paper');
    await page.waitForTimeout(1500);
    assert.equal(await spoken(), 10, 'The next paper must wait while the previous mark is still being spoken.');
    assert.equal(await page.evaluate(() => speechSynthesis.speaking), true);
    await expectNextRead(11, 6000); await expectScore(10, 10);
    assert.equal(await page.evaluate(() => __spoken[10]), '10');
    console.log('Real six-second speech gates the next paper, then scanning resumes automatically: passed');
    await stopCamera();

    for (const count of [1,40]) {
      await page.locator('#mode-key').click();
      if (await page.locator('#keyeditor').isHidden()) await page.locator('#manualkey').click();
      await page.locator('#keycount').fill(String(count));
      await page.locator('#keygrid select').evaluateAll(selects => selects.forEach((select,i) => {
        select.value = 'ABCD'[i%4]; select.dispatchEvent(new Event('change'));
      }));
      await page.locator('#savekey').click();
      assert.equal(await page.locator('#mode-student').getAttribute('aria-pressed'), 'true');
      const data = (await fixture(page,count,{angle:count===1?0:143})).buffer.toString('base64');
      await page.evaluate(async data => {
        const img = new Image(); img.src='data:image/png;base64,'+data; await img.decode();
        __images.extreme=img; window.__spoken=[]; window.__scene='extreme'; window.__movingImage='extreme';
      }, data);
      await page.locator('#start').click(); await expectNextRead(1, 4000); await expectScore(count, count);
      await swapWithVisibleChange('extreme', 2); await expectScore(count, count);
      assert.deepEqual(await page.evaluate(() => __spoken), [String(count), String(count)]);
      await stopCamera();
      console.log(`${count}-question sheet, repeated identical marks, rotation, and camera cleanup: passed`);
    }
    assert.deepEqual(errors, []);
    console.log('Automatic camera flow, screen wake-lock release, and uncaught-error checks: passed');
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
