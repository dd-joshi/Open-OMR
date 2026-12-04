const assert = require('node:assert/strict');
const { chromium } = require(process.env.OMR_PLAYWRIGHT || 'playwright-core');
const fs = require('node:fs/promises'), os = require('node:os'), path = require('node:path');
const { upload } = require('./browser.test.cjs');
const url=process.env.OMR_TEST_URL || 'http://127.0.0.1:8000/OMR_Scanner_V1_1.html';
async function main(){
 const browser=await chromium.launch({headless:true,executablePath:process.env.OMR_CHROMIUM});
 try {
  const page=await browser.newPage({viewport:{width:844,height:390},acceptDownloads:true,reducedMotion:'reduce'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url);await page.locator('#manualkey').click();await page.locator('#keycount').fill('40');
  await page.locator('#keygrid select').evaluateAll(ss=>ss.forEach((s,i)=>{s.value='ABCD'[i%4];s.dispatchEvent(new Event('change'))}));
  await page.locator('#savekey').click();
  assert.equal(await page.locator('#keyheader').isHidden(),true);
  assert.match(await page.locator('#scankeycontext').textContent(),/Using saved answer key: 40 questions/);
  assert.doesNotMatch(await page.locator('#status').textContent(),/Answer key saved/);
  const camera=await page.locator('#view').boundingBox(),result=await page.locator('#resultpanel').boundingBox();
  assert.ok(result.x>camera.x+camera.width,'Landscape marks should be beside the camera');
  assert.ok(camera.width/result.width>1.3,'Camera should dominate landscape width');
  await page.screenshot({path:path.join(os.tmpdir(),'omr-browser-results','landscape-after.png'),fullPage:true});
  await page.locator('#scanfullscreen').click();
  await page.waitForFunction(()=>!!document.fullscreenElement);
  assert.equal(await page.locator('#scanworkspace').evaluate(el=>el.classList.contains('scan-fullscreen')),true);
  const answers = Array.from({length:40}, (_,i) => i <= 12 ? 'ABCD'[i%4] : i <= 28 ? 'ABCD'[(i+1)%4] : '-').join('');
  await upload(page,40,{kind:'mixed',answers});
  assert.equal(await page.locator('#score').textContent(),'9 correct');
  assert.equal(await page.locator('#summary').textContent(),'12 blank · 17 wrong');
  assert.equal(await page.locator('#reviewnote').textContent(),'Check Q4, Q5');
  await page.evaluate(async () => {
   const image=new Image(); image.src=document.getElementById('photo').src; await image.decode();
   const canvas=document.createElement('canvas'); canvas.width=1200; canvas.height=900;
   navigator.mediaDevices.getUserMedia=async()=>{
    const stream=canvas.captureStream(10);
    const track=stream.getVideoTracks()[0], settings=track.getSettings.bind(track);
    let light=false;
    track.getCapabilities=()=>({torch:true});
    track.getSettings=()=>({...settings(),torch:light});
    track.applyConstraints=async constraints=>{light=constraints.advanced[0].torch;};
    window.__fullscreenDraw=setInterval(()=>canvas.getContext('2d').drawImage(image,0,0,1200,900),100);
    return stream;
   };
  });
  await page.locator('#start').click();
  await page.waitForFunction(()=>document.getElementById('score').textContent==='9 correct');
  assert.equal(await page.locator('#pauseauto').isVisible(),true);
  assert.equal(await page.locator('#torch').isVisible(),true);
  await page.locator('#torch').click();
  assert.equal(await page.locator('#torch').getAttribute('aria-pressed'),'true');
  await page.waitForFunction(()=>document.getElementById('overlay').dataset.state==='approved' && !document.getElementById('overlay').hidden);
  for (const [width,height] of [[844,390],[1600,720],[667,375],[390,844]]) {
   await page.setViewportSize({width,height});
   const positions = await page.evaluate(() => {
    const rect = id => { const b=document.getElementById(id).getBoundingClientRect(); return {x:b.x,y:b.y,bottom:b.bottom,right:b.right,width:b.width,height:b.height}; };
    return {view:rect('view'),score:rect('score'),summary:rect('summary'),review:rect('reviewnote'),controls:rect('studentcontrols'),pause:rect('pauseauto'),torch:rect('torch'),key:rect('scankeycontext'),voice:rect('voice'),workspace:rect('scanworkspace'),overflow:document.getElementById('scanworkspace').scrollWidth>innerWidth};
   });
   assert.equal(positions.overflow,false,JSON.stringify({width,height,positions}));
   assert.ok(positions.score.bottom<=positions.summary.y && positions.summary.bottom<=positions.review.y,JSON.stringify({width,height,positions}));
   assert.ok(positions.controls.y>=positions.review.bottom,JSON.stringify({width,height,positions}));
   if(width>height) {
    assert.ok(positions.pause.bottom<height && positions.voice.bottom<height && positions.torch.bottom<height,JSON.stringify({width,height,positions}));
    assert.ok(positions.controls.x>positions.view.x+positions.view.width,JSON.stringify({width,height,positions}));
   }
   await page.screenshot({path:path.join(os.tmpdir(),'omr-browser-results',`fullscreen-review-${width}x${height}.png`)});
  }
  await page.setViewportSize({width:844,height:390});
  await page.screenshot({path:path.join(os.tmpdir(),'omr-browser-results','landscape-fullscreen.png')});
  await page.locator('#stop').click(); await page.evaluate(()=>clearInterval(__fullscreenDraw));
  await page.locator('#scanfullscreen').click(); await page.waitForFunction(()=>!document.fullscreenElement);
  await page.locator('#mode-sheet').click();
  assert.equal(await page.locator('#keyheader').isHidden(),true);
  assert.match(await page.locator('#sheetcontext').textContent(),/does not change your saved answer key/);
  assert.equal(await page.locator('#format').inputValue(),'pdf');
  assert.match(await page.locator('#downloadmsg').textContent(),/A4 portrait PDF, 210 × 297 mm/);
  const preview=await page.locator('#sheetpreview').boundingBox();
  assert.ok(Math.abs(preview.height/preview.width - 297/210)<.01,'PDF preview must show a portrait page');
  assert.equal(await page.locator('#sheetcount').inputValue(),'10','Generator must not inherit saved-key count');
  await page.locator('#sheetcount').fill('12');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('omr.v2.key')).count),40);
  const ready=page.waitForEvent('download');await page.locator('#download').click();const download=await ready;
  const target=path.join(os.tmpdir(),'omr-browser-results','ui-a4-12.pdf');await download.saveAs(target);
  const pdf=(await fs.readFile(target)).toString('latin1');
  assert.ok(pdf.startsWith('%PDF-1.4'));assert.match(pdf,/\/MediaBox \[0 0 595\.27559 841\.88976\]/);
  assert.match(pdf,/12 QUESTIONS/);
  await page.screenshot({path:path.join(os.tmpdir(),'omr-browser-results','blank-scope-after.png'),fullPage:true});
  await page.locator('#mode-student').click();
  assert.match(await page.locator('#scankeycontext').textContent(),/40 questions/);
  await page.setViewportSize({width:390,height:844});
  await page.locator('#landscape-hint').waitFor({state:'visible'});
  assert.equal(await page.locator('#landscape-hint').isVisible(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.locator('#mode-sheet').click();assert.equal(await page.locator('#landscape-hint').isHidden(),true);
  await page.locator('#mode-key').click();assert.equal(await page.locator('#keyheader').isVisible(),true);
  assert.deepEqual(errors,[]);
  console.log('Landscape workstation/fullscreen, portrait fallback, key/generator scope and A4 PDF UI download: passed.');
 }finally{await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1});
