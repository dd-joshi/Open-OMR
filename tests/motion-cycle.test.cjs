const assert = require('node:assert/strict');
const { MotionCycle, describe, panelMask, pixelMotion } = require('../js/scan-cycle.js');
const width = 256, height = 192;
const points = [[51,38], [205,38], [205,154], [51,154]];
const areas = Array(4).fill(100 / (width * height));
function scene({ offset = 0, cover = false, outside = false, exposure = 0 } = {}) {
  const pixels = new Uint8ClampedArray(width * height * 4); pixels.fill(240);
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
  const rect = (x, y, w, h, color) => {
    for (let dy = y; dy < y + h; dy++) for (let dx = x; dx < x + w; dx++) {
      const k = (dy * width + dx) * 4; for (let c = 0; c < 3; c++) pixels[k + c] = color;
    }
  };
  const candidates = points.map(([x,y]) => ({ p:[x + offset,y], area:100 }));
  candidates.forEach(c => rect(Math.round(c.p[0] - 5), Math.round(c.p[1] - 5), 10, 10, 10));
  // Printed answer rings stand in for textured ink within the answer panel.
  for (let y = 60; y < 140; y += 18) for (let x = 65; x < 195; x += 24) rect(x + offset,y,5,8,10);
  if (cover) { rect(70,50,100,90,130); candidates.length = 0; }
  if (outside) rect(0,0,25,25,90);
  if (exposure) for (let i = 0; i < pixels.length; i++) if (i % 4 !== 3) pixels[i] += exposure;
  return describe(pixels, width, height, candidates);
}
const original = scene(), mask = panelMask(points.map(p => [p[0]/width,p[1]/height]));
assert.equal(pixelMotion(original, scene({outside:true}), mask).fraction, 0);
assert.equal(pixelMotion(original, scene({exposure:10}), mask).fraction, 0);
const cycle = new MotionCycle();
const answers = [...'ABCD'].map(answer => ({type:'marked', answer, fills:[1,0,0,0]}));
const evidence = (offset = 0) => ({ ok:true, points:points.map(([x,y])=>[x+offset,y]), markerAreas:Array(4).fill(100) });
cycle.capture(original, areas, 0, points, answers);
for (let t=300; t<=3000; t+=300) assert.equal(cycle.observe(original, evidence(), t, answers), 'held');
assert.equal(cycle.observe(scene({offset:18}), evidence(18), 3300, answers), 'held');
assert.equal(cycle.observe(original, evidence(), 3600, answers), 'held'); // Single-frame movement does not rearm.
assert.equal(cycle.observe(original, evidence(), 3900, answers), 'held');
assert.equal(cycle.observe(original, evidence(), 4200, answers), 'held');
assert.equal(cycle.observe(scene({offset:18}), evidence(18), 4500, answers), 'held');
assert.equal(cycle.observe(original, evidence(), 4800, answers), 'held');
assert.equal(cycle.observe(scene({offset:18}), evidence(18), 5100, answers), 'moved');
assert.equal(cycle.phase, 'settling');
assert.equal(cycle.observe(original, {}, 5400), 'moving');
assert.equal(cycle.observe(original, {}, 5700), 'ready');
// The same pixels after visible movement represent a fresh scan opportunity.
cycle.capture(original, areas, 6000, points, answers);
assert.equal(cycle.phase, 'held');
cycle.pause();
assert.equal(cycle.observe(scene({offset:18}), evidence(18), 6300, answers), 'held');
assert.equal(cycle.observe(scene({offset:18}), evidence(18), 6600, answers), 'held');
cycle.manualNext(); assert.equal(cycle.phase, 'ready');
assert.equal(cycle.observe(original, evidence(), 9000, answers), 'ready'); // Manual Next clears the old held reference.
cycle.capture(original, areas, 9300, points, answers);
for (let t = 9600; t <= 10200; t += 300) assert.equal(cycle.observe(original, evidence(), t, answers), 'held');
const sameScore = [...answers].reverse();
assert.equal(cycle.observe(original, evidence(), 10500, sameScore), 'held');
assert.equal(cycle.observe(original, evidence(), 10800, sameScore), 'held');
assert.equal(cycle.observe(original, evidence(), 11100, sameScore), 'moved');
cycle.capture(original, areas, 11400, points, answers);
const uncertain = answers.map(row => ({...row, type:'review', answer:''}));
for (let t = 11700; t <= 12300; t += 300) assert.equal(cycle.observe(original, evidence(), t, uncertain), 'held');
for (let t = 12600; t <= 13200; t += 300) assert.equal(cycle.observe(scene({cover:true}), {ok:false}, t), 'held');
assert.equal(cycle.observe(scene({cover:true}), {ok:false}, 13500), 'moved');
cycle.capture(original, areas, 13800, points, answers);
for (let t = 14100; t <= 15600; t += 300) assert.equal(cycle.observe(original, {ok:false, sheetFound:true}, t), 'held');
// One noisy frame after focus failures is insufficient.
assert.equal(cycle.observe(scene({cover:true}), {ok:false}, 15900), 'held');
assert.equal(cycle.observe(original, evidence(), 16200, answers), 'held');
for (let t = 16500; t <= 18000; t += 300) assert.equal(cycle.observe(scene({offset:1}), evidence(1), t, answers), 'held');
console.log('Panel-only motion, exposure normalization, single-frame noise, move/settle, identical sheets and pause/resume: passed.');
