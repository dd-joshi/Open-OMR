const assert = require('node:assert/strict');
const { create, PAGE } = require('../js/pdf-export.js');
const Layout = require('../js/layout.js');

assert.ok(Math.abs(PAGE.width - 841.88976378) < 1e-6);
assert.ok(Math.abs(PAGE.height - 595.27559055) < 1e-6);
assert.equal(PAGE.margin, 10 * 72 / 25.4);
for (const count of [1, 10, 17, 40]) {
  const bytes = create(count), pdf = new TextDecoder().decode(bytes);
  assert.ok(bytes instanceof Uint8Array);
  assert.ok(pdf.startsWith('%PDF-1.4\n'));
  assert.match(pdf, /\/MediaBox \[0 0 841\.88976 595\.27559\]/);
  assert.match(pdf, new RegExp(`\\(${count} ${count === 1 ? 'QUESTION' : 'QUESTIONS'} / ${count} ${count === 1 ? 'MARK' : 'MARKS'}\\)`));
  assert.match(pdf, /\/Type \/Pages \/Kids \[3 0 R\] \/Count 1/);
  assert.equal((pdf.match(/ c S\n/g) || []).length, count * Layout.OPTIONS.length);
  assert.ok(!pdf.includes('/Subtype /Image'), 'Bubbles and markers should remain vector geometry.');
  const content = pdf.match(/<< \/Length (\d+) >>\nstream\n([\s\S]*?)endstream/);
  assert.equal(Number(content[1]), content[2].length);
  const xref = Number(pdf.match(/startxref\n(\d+)/)[1]);
  assert.equal(pdf.slice(xref, xref + 4), 'xref');
  const lines = pdf.slice(xref).split('\n');
  lines.slice(3, 10).forEach((line, i) => assert.ok(pdf.slice(Number(line.slice(0, 10))).startsWith(`${i + 1} 0 obj\n`)));
  assert.deepEqual(bytes, create(count), 'Export should be deterministic and not depend on locale or time.');
}
for (const count of [0, 41, -1, 2.5, undefined, 'abc']) assert.throws(() => create(count), RangeError);
console.log('Vector A4 landscape PDF: page size, question counts, vector geometry, xref and stream integrity passed.');
