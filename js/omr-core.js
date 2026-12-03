/* Image sampling adapted from the user's working index.html.
 * Paper layout, marker validation and scan-cycle behaviour are separate.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OMRCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  function gray(rgba, width, height) {
    const pixels = new Uint8Array(width * height);
    for (let i = 0, j = 0; i < pixels.length; i++, j += 4) pixels[i] = Math.min(rgba[j], rgba[j + 1], rgba[j + 2]);
    return pixels;
  }
  function sample(pixels, width, height, x, y) {
    if (!Number.isFinite(x + y) || x < 0 || y < 0 || x >= width - 1 || y >= height - 1) return 255;
    const ix = Math.floor(x), iy = Math.floor(y), a = x - ix, b = y - iy, k = iy * width + ix;
    return (1 - b) * ((1 - a) * pixels[k] + a * pixels[k + 1]) + b * ((1 - a) * pixels[k + width] + a * pixels[k + width + 1]);
  }
  function ring(pixels, width, height, transform, point, radius) {
    const scale = radius / 7.5, background = [], edge = [];
    for (let i = 0; i < 16; i++) {
      const angle = i * Math.PI / 8, cs = Math.cos(angle), sn = Math.sin(angle);
      const at = r => sample(pixels, width, height, ...transform(point[0] + cs * r * scale, point[1] + sn * r * scale));
      // Our printed rings need this wider white halo under camera blur.
      background.push(at(10));
      edge.push(Math.min(at(6.1), at(6.7), at(7.3), at(7.8)));
    }
    const bg = median(background), angularHits = edge.filter(value => bg - value > 18).length;
    // Preserve the five-marker detector's 20-direction confidence scale.
    return { bg, angularHits, hits: angularHits * 20 / 16, contrast: edge.reduce((sum, value) => sum + Math.max(0, bg - value), 0) / edge.length };
  }
  function measure(pixels, width, height, transform, point, radius) {
    const scale = radius / 7.5, inner = 4.7 * scale;
    const outline = ring(pixels, width, height, transform, point, radius), cutoff = Math.min(outline.bg - 30, outline.bg * .76);
    let total = 0, dark = 0;
    for (let y = -inner; y <= inner; y += .8 * scale) for (let x = -inner; x <= inner; x += .8 * scale) {
      if (x * x + y * y > inner * inner) continue;
      total++; if (sample(pixels, width, height, ...transform(point[0] + x, point[1] + y)) < cutoff) dark++;
    }
    return { ...outline, fill: dark / total };
  }
  return { gray, sample, median, ring, measure };
});
