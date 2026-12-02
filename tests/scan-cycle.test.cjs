const assert = require('node:assert/strict');
const { Cycle, describe, matches, extraMarker, suitableBackground, paperContrast } = require('../js/scan-cycle.js');

function scene({ bright = 0, white = false, hand = false, marker = false, aspect = 4 / 3 } = {}) {
  const w = 256, h = Math.round(w / aspect), rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = (y * w + x) * 4, grid = ((x / 24 | 0) + (y / 24 | 0)) % 2 ? 8 : 0;
    const color = white ? [245,245,245] : hand && x > 60 && x < 200 && y > 30 && y < 160 ? [170,100,70] : marker && x > 120 && x < 130 && y > 90 && y < 100 ? [0,0,0] : [40 + grid,55 + grid,65 + grid];
    for (let c = 0; c < 3; c++) rgba[k + c] = Math.min(255, color[c] + bright);
    rgba[k + 3] = 255;
  }
  return describe(rgba, w, h, marker ? [{ p: [125,95], area: 81 }] : []);
}
const desk = scene(), paper = scene({ white: true }), marker = scene({ marker: true });
assert.equal(suitableBackground(desk), true); assert.equal(suitableBackground(paper), false);
assert.equal(matches(desk, scene({ bright: 8 })), true);
assert.equal(matches(desk, scene({ bright: 20 })), false);
assert.equal(matches(desk, scene({ hand: true })), false);
assert.equal(matches(desk, marker), true); // Small remaining marker evades a global image threshold.
assert.equal(extraMarker(marker, desk, [.00165]), true); // Marker guard must still block removal.
assert.equal(paperContrast(paper, desk), true); assert.equal(paperContrast(desk, desk), false);

const noSheet = { ok: false, sheetFound: false }, sheet = { ok: true };
function calibrated() {
  const cycle = new Cycle(); cycle.beginCalibration();
  let result;
  for (let t = 0; t <= 1200; t += 300) result = cycle.observe(desk, noSheet, t);
  assert.equal(result, 'calibrated'); assert.equal(cycle.phase, 'ready');
  return cycle;
}
const setup = new Cycle();
assert.equal(setup.observe(desk, noSheet, 0), 'setup');
setup.beginCalibration();
assert.equal(setup.observe(paper, sheet, 0), 'remove-sheet');
assert.equal(setup.observe(paper, noSheet, 300), 'light-background');
assert.equal(setup.baseline, null);

const cycle = calibrated(); cycle.capture(paper, [.00165], 1500);
for (let t = 1800; t <= 9000; t += 300) assert.equal(cycle.observe(paper, sheet, t), 'held');
for (let t = 9300; t <= 12000; t += 300) assert.equal(cycle.observe(scene({ hand: true }), noSheet, t), 'held');
for (let t = 12300; t <= 15000; t += 300) assert.equal(cycle.observe(marker, noSheet, t), 'held');
assert.equal(cycle.phase, 'held');

// Brief removal followed by the same or a different sheet must not unlock.
for (let t = 15300; t <= 15900; t += 300) assert.equal(cycle.observe(desk, noSheet, t), 'clearing');
assert.equal(cycle.observe(paper, sheet, 16200), 'held');
assert.equal(cycle.phase, 'held');

// Tab suspension/time gaps cannot count as unseen clear frames.
assert.equal(cycle.observe(desk, noSheet, 16500), 'clearing');
assert.equal(cycle.observe(desk, noSheet, 21500), 'clearing');
assert.equal(cycle.phase, 'held');
for (let t = 21800; t <= 22700; t += 300) cycle.observe(desk, noSheet, t);
assert.equal(cycle.phase, 'ready');
// Identical paper/score can be captured again after a verified gap.
cycle.capture(paper, [.00165], 23000); assert.equal(cycle.phase, 'held');
cycle.manualNext(); assert.equal(cycle.phase, 'ready');
cycle.capture(paper, [.00165], 24000);
assert.equal(cycle.observe(scene({ aspect: 3 / 4 }), noSheet, 24300), 'setup');
assert.equal(cycle.baseline, null);
console.log('Calibration, light desk rejection, hand/marker guards, brief gaps, suspended timers, identical papers, manual override and orientation changes: passed.');
