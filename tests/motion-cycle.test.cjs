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
cycle.capture(original, areas, 0, points);
for (let t=300; t<=3000; t+=300) assert.equal(cycle.observe(original, {}, t), 'held');
assert.equal(cycle.observe(scene({offset:18}), {}, 3300), 'held');
assert.equal(cycle.observe(original, {}, 3600), 'held'); // Single-frame movement does not rearm.
assert.equal(cycle.observe(original, {}, 3900), 'held');
assert.equal(cycle.observe(original, {}, 4200), 'held');
assert.equal(cycle.observe(scene({offset:18}), {}, 4500), 'held');
assert.equal(cycle.observe(original, {}, 4800), 'held');
assert.equal(cycle.observe(scene({offset:18}), {}, 5100), 'moved');
assert.equal(cycle.phase, 'settling');
assert.equal(cycle.observe(original, {}, 5400), 'moving');
assert.equal(cycle.observe(original, {}, 5700), 'ready');
// The same pixels after visible movement represent a fresh scan opportunity.
cycle.capture(original, areas, 6000, points);
assert.equal(cycle.phase, 'held');
cycle.pause();
assert.equal(cycle.observe(scene({offset:18}), {}, 6300), 'held');
assert.equal(cycle.observe(scene({offset:18}), {}, 6600), 'held');
cycle.manualNext(); assert.equal(cycle.phase, 'ready');
assert.equal(cycle.observe(original, {}, 9000), 'held'); // A long frame gap reanchors a held result.
console.log('Panel-only motion, exposure normalization, single-frame noise, move/settle, identical sheets and pause/resume: passed.');
