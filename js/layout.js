/* Shared geometry for printing and recognition. No DOM dependencies. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SheetLayout = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const MAX_QUESTIONS = 40;
  const OPTIONS = 'ABCD';
  const BASE = Object.freeze({
    version: 2, width: 1200, height: 860, markerSize: 28,
    corners: [[48, 160], [1152, 160], [1152, 800], [48, 800]],
    orientation: [302, 160], bubbleRadius: 12,
    code: { x: 368, y: 211, pitch: 24, size: 18 },
  });
  function validCount(value) {
    const n = Number(value);
    return Number.isInteger(n) && n >= 1 && n <= MAX_QUESTIONS;
  }
  function codeBits(count) {
    if (!validCount(count)) throw new RangeError('Use 1 to 40 questions.');
    const bits = Array.from({ length: 6 }, (_, i) => (count >> (5 - i)) & 1);
    return [1, 0, 1, 1, ...bits, ...bits.map(b => 1 - b), 0, 1, 0, 1];
  }
  function readCode(bits) {
    if (bits.length !== 20 || bits.some(b => b !== 0 && b !== 1)) return null;
    if (bits.slice(0, 4).join('') !== '1011' || bits.slice(16).join('') !== '0101') return null;
    if (bits.slice(4, 10).some((b, i) => b === bits[i + 10])) return null;
    const count = bits.slice(4, 10).reduce((n, b) => n * 2 + b, 0);
    return validCount(count) ? count : null;
  }
  function create(count) {
    count = Number(count);
    if (!validCount(count)) throw new RangeError('Use 1 to 40 questions.');
    return {
      ...BASE, count, options: OPTIONS,
      markers: [...BASE.corners, BASE.orientation],
      bubbles: Array.from({ length: count }, (_, q) =>
        Array.from(OPTIONS, (_, o) => [132 + Math.floor(q / 10) * 270 + o * 48, 300 + (q % 10) * 44])),
      bits: codeBits(count),
    };
  }
  return { MAX_QUESTIONS, OPTIONS, BASE, validCount, codeBits, readCode, create };
});
