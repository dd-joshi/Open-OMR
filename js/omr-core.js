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
  function inkMask(pixels, width, height, globalThreshold) {
    const tileSize = 64, columns = Math.ceil(width / tileSize), rows = Math.ceil(height / tileSize);
    const backgrounds = new Uint8Array(columns * rows), histogram = new Uint32Array(256);
    // Printed ink occupies a minority of each tile. Its bright percentile is a
    // local paper/desk estimate; a shadowed white region must not become ink.
    for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) {
      histogram.fill(0);
      let n = 0, sum = 0;
      const bottom = Math.min(height, (row + 1) * tileSize), right = Math.min(width, (col + 1) * tileSize);
      for (let y = row * tileSize; y < bottom; y += 4) for (let x = col * tileSize; x < right; x += 4) { histogram[pixels[y * width + x]]++; n++; }
      for (let value = 0; value < 256; value++) {
        sum += histogram[value];
        if (sum >= n * .85) { backgrounds[row * columns + col] = value; break; }
      }
    }
    const mask = new Uint8Array(pixels.length), ceiling = Math.ceil(globalThreshold);
    for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) {
      let paper = backgrounds[row * columns + col];
      // Use nearby readable paper to handle an abrupt shadow crossing a tile.
      // Very dark desk tiles are not allowed to erase neighbouring paper ink.
      if (paper >= 110) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = col + dx, yy = row + dy;
        if (xx < 0 || xx >= columns || yy < 0 || yy >= rows) continue;
        const neighbour = backgrounds[yy * columns + xx];
        if (neighbour >= 110) paper = Math.min(paper, neighbour);
      }
      // This can only remove pixels from the original global ink mask. Count,
      // outline, fill and minimum-light checks still inspect unmodified pixels.
      const threshold = Math.min(ceiling, Math.max(12, Math.ceil(paper * .58)));
      const bottom = Math.min(height, (row + 1) * tileSize), right = Math.min(width, (col + 1) * tileSize);
      for (let y = row * tileSize; y < bottom; y++) for (let x = col * tileSize; x < right; x++) {
        const k = y * width + x; mask[k] = pixels[k] < threshold ? 1 : 0;
      }
    }
    return mask;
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
  function measure(pixels, width, height, transform, point, radius, measuredOutline = null) {
    const scale = radius / 7.5, inner = 4.7 * scale;
    const outline = measuredOutline || ring(pixels, width, height, transform, point, radius), cutoff = Math.min(outline.bg - 30, outline.bg * .76);
    let total = 0, dark = 0;
    for (let y = -inner; y <= inner; y += .8 * scale) for (let x = -inner; x <= inner; x += .8 * scale) {
      if (x * x + y * y > inner * inner) continue;
      total++; if (sample(pixels, width, height, ...transform(point[0] + x, point[1] + y)) < cutoff) dark++;
    }
    return { ...outline, fill: dark / total };
  }
  return { gray, sample, median, inkMask, ring, measure };
});
