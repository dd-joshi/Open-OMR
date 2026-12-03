const assert = require('node:assert/strict');
const Layout = require('../js/layout.js');
const OMR = require('../js/omr.js');

// Rasterize known geometry through a projective transform, independently of detection.
function fixture(count, { angle = 0, perspective = false, missingMarker = false, corruptCode = false, answers, fillColor } = {}) {
  const layout = Layout.create(count), w = 1100, h = 1000;
  const rad = angle * Math.PI / 180, scale = .66;
  const rotate = ([x, y]) => [550 + ((x - 600) * Math.cos(rad) - (y - 430) * Math.sin(rad)) * scale,
    500 + ((x - 600) * Math.sin(rad) + (y - 430) * Math.cos(rad)) * scale];
  let corners = layout.corners.map(rotate);
  if (perspective) corners = corners.map(([x, y], i) => [x + [25, -35, 5, -20][i], y + [-20, 30, -10, 35][i]]);
  const inverse = OMR.homography(corners, layout.corners), data = new Uint8ClampedArray(w * h * 4);
  const marks = answers || Array.from({ length: count }, (_, q) => 'ABCD'[q % 4]).join('');
  for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
    const [x, y] = inverse(xx, yy);
    let filled = false;
    let ink = layout.markers.some(([mx, my], i) => !(missingMarker && i === 4) && Math.abs(x - mx) <= 14 && Math.abs(y - my) <= 14);
    if (Math.abs(y - layout.code.y) < 9) {
      const bit = Math.round((x - layout.code.x) / layout.code.pitch);
      if (bit >= 0 && bit < 20 && Math.abs(x - layout.code.x - bit * layout.code.pitch) < 9 && (corruptCode && bit === 4 ? !layout.bits[bit] : layout.bits[bit])) ink = true;
    }
    const col = Math.round((x - 204) / 270), row = Math.round((y - 300) / 44), q = col * 10 + row;
    if (col >= 0 && col < 4 && row >= 0 && row < 10 && q < count) {
      const option = Math.round((x - 132 - col * 270) / 48);
      if (option >= 0 && option < 4) {
        const d = Math.hypot(x - (132 + col * 270 + option * 48), y - (300 + row * 44));
        filled = marks[q] === 'ABCD'[option] && d < 10.9;
        if ((d >= 10.9 && d <= 13.1) || filled) ink = true;
      }
    }
    const k = (yy * w + xx) * 4, bg = 238 - Math.round(12 * xx / w);
    if (filled && fillColor) [data[k], data[k + 1], data[k + 2]] = fillColor;
    else data[k] = data[k + 1] = data[k + 2] = ink ? 15 : bg;
    data[k + 3] = 255;
  }
  return { data, w, h, marks };
}

for (let n = 1; n <= 40; n++) assert.equal(Layout.readCode(Layout.codeBits(n)), n);
assert.throws(() => Layout.create(0)); assert.throws(() => Layout.create(41));
assert.equal(Layout.readCode(Array(20).fill(1)), null);
const cases = [[1, 0], [9, 37], [10, 90], [17, 180], [25, 270], [40, 143]];
for (const [n, angle] of cases) {
  const f = fixture(n, { angle, perspective: n === 40 });
  const start = performance.now(), result = OMR.detect(f.data, f.w, f.h);
  assert.equal(result.ok, true, `${n} questions at ${angle}°: ${result.message}`);
  assert.equal(result.count, n);
  const grade = OMR.grade(OMR.classify(result.values), f.marks);
  assert.equal(grade.correct, n); assert.equal(grade.review, 0);
  console.log(`${n} questions at ${angle}°: ${grade.correct}/${n}, ${Math.round(performance.now() - start)} ms`);
}
for (const option of [{ missingMarker: true }, { corruptCode: true }]) {
  const f = fixture(12, option);
  assert.equal(OMR.detect(f.data, f.w, f.h).ok, false);
}
const coloured = fixture(40, { fillColor: [80, 200, 255] });
const colouredRead = OMR.detect(coloured.data, coloured.w, coloured.h);
assert.equal(colouredRead.ok, true);
const colouredGrade = OMR.grade(OMR.classify(colouredRead.values), coloured.marks);
assert.equal(colouredGrade.correct, 40); assert.equal(colouredGrade.review, 0);
console.log('Coloured pen under uneven illumination: 40/40 with five-marker/code verification.');
const types = OMR.classify([[.01, .01, .01, .01], [.9, .9, .01, .01], [.3, .01, .01, .01], [.9, .01, .01, .01]]);
assert.deepEqual(types.map(r => r.type), ['blank', 'multiple', 'review', 'marked']);
const grade = OMR.grade(types, 'ABCA');
assert.deepEqual([grade.correct, grade.blank, grade.multiple, grade.review], [1, 1, 1, 1]);
assert.throws(() => OMR.grade(types, 'AB'));
assert.equal(OMR.classify([[{ fill: 0, hits: 0, contrast: 0 }, 0, 0, .9]])[0].type, 'review');
console.log('Count codes, missing marker, damaged code, uncertain marks and mismatched key: passed.');
module.exports = { fixture };
