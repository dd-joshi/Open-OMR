/* A slow but stable camera must still produce a verified result. */
const assert = require('node:assert/strict');
const { chromium } = require(process.env.OMR_PLAYWRIGHT || 'playwright-core');
const { fixture } = require('./browser.test.cjs');
const url = process.env.OMR_TEST_URL || 'http://127.0.0.1:8000/OMR_Scanner_V1_1.html';
async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.OMR_CHROMIUM });
  try {
    const page = await browser.newPage();
    if (process.env.OMR_TEST_NO_WORKER === '1') await page.addInitScript(() => { window.Worker = undefined; });
    if (process.env.OMR_TEST_NO_FRAME_CALLBACK === '1') await page.addInitScript(() => { HTMLVideoElement.prototype.requestVideoFrameCallback = undefined; });
    await page.goto(url);
    await page.locator('#manualkey').click(); await page.locator('#keycount').fill('10');
    await page.locator('#keygrid select').evaluateAll(ss => ss.forEach((s,i) => { s.value='ABCD'[i%4]; s.dispatchEvent(new Event('change')); }));
    await page.locator('#savekey').click();
    const image = await fixture(page,10,{});
    await page.evaluate(async data => {
      const img = new Image(); img.src='data:image/png;base64,'+data; await img.decode();
      const canvas=document.createElement('canvas'); canvas.width=1200; canvas.height=900;
      const draw=()=>canvas.getContext('2d').drawImage(img,0,0,1200,900);
      navigator.mediaDevices.getUserMedia=async()=>{const stream=canvas.captureStream(window.__cameraRate || 10); window.__paint=setInterval(draw,100); return stream;};
      window.__frames=[];
      if (window.FrameProcessor) {
        const read=FrameProcessor.read.bind(FrameProcessor);
        window.__baseRead=read;
        FrameProcessor.read=async(...args)=>{await new Promise(resolve=>setTimeout(resolve,900));const result=await read(...args);__frames.push({ok:result.result.ok,at:performance.now()});return result;};
      } else {
        const detect=OMR.detect;
        OMR.detect=(...args)=>{const t=performance.now();while(performance.now()-t<650){}const result=detect(...args);__frames.push({ok:result.ok,at:performance.now()});return result;};
      }
    },image.buffer.toString('base64'));
    await page.locator('#voice').uncheck(); await page.locator('#start').click();
    await page.waitForTimeout(6500);
    const evidence=await page.evaluate(()=>({score:document.getElementById('score').textContent,status:document.getElementById('status').textContent,frames:__frames.map((f,i)=>({ok:f.ok,gap:i?Math.round(f.at-__frames[i-1].at):0}))}));
    console.log(JSON.stringify(evidence));
    assert.ok(evidence.frames.some(frame=>frame.gap>800), 'Exercise the slow-camera frame gap');
    assert.equal(evidence.score,'10 correct','Stable frames over 800 ms apart must not reset forever');
    await page.locator('#stop').click(); await page.evaluate(()=>clearInterval(__paint));
    await page.evaluate(()=>{
      let n=0;
      FrameProcessor.read=async(...args)=>{
        const response=await __baseRead(...args);
        if(response.result.ok) response.result.values[0][0].fill=(++n%2)? .61 : .64;
        return response;
      };
    });
    await page.locator('#start').click();
    await page.waitForFunction(()=>document.getElementById('score').textContent==='9 correct');
    assert.equal(await page.locator('#reviewnote').textContent(),'Check Q1');
    await page.locator('#stop').click(); await page.evaluate(()=>clearInterval(__paint));
    console.log('Borderline marks across valid steady frames finish as review, not an endless wait: passed.');
    await page.evaluate(()=>{window.__cameraRate=1; FrameProcessor.read=__baseRead;});
    await page.locator('#start').click();
    await page.waitForFunction(()=>document.getElementById('score').textContent==='10 correct',null,{timeout:8000});
    await page.locator('#stop').click(); await page.evaluate(()=>clearInterval(__paint));
    console.log('A one-frame-per-second camera with fast processing can verify a stationary sheet.');
  } finally { await browser.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
