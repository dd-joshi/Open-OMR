/* Image recognition and grading. Independent of camera, storage and UI. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./layout.js'));
  else root.OMR = factory(root.SheetLayout);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Layout) {
  'use strict';
  const B = Layout.BASE;
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const median = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  function homography(src, dst) {
    const a = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      a.push([x, y, 1, 0, 0, 0, -x * u, -y * u, u], [0, 0, 0, x, y, 1, -x * v, -y * v, v]);
    }
    for (let i = 0; i < 8; i++) {
      let p = i;
      for (let j = i + 1; j < 8; j++) if (Math.abs(a[j][i]) > Math.abs(a[p][i])) p = j;
      [a[i], a[p]] = [a[p], a[i]];
      const d = a[i][i];
      if (Math.abs(d) < 1e-9) return null;
      for (let k = i; k < 9; k++) a[i][k] /= d;
      for (let j = 0; j < 8; j++) if (j !== i) {
        const m = a[j][i];
        for (let k = i; k < 9; k++) a[j][k] -= m * a[i][k];
      }
    }
    const v = a.map(row => row[8]);
    return (x, y) => {
      const t = v[6] * x + v[7] * y + 1;
      return [(v[0] * x + v[1] * y + v[2]) / t, (v[3] * x + v[4] * y + v[5]) / t];
    };
  }
  function sample(g, w, h, x, y) {
    if (!Number.isFinite(x + y) || x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return 255;
    const ix = Math.floor(x), iy = Math.floor(y), a = x - ix, b = y - iy, k = iy * w + ix;
    return (1 - b) * ((1 - a) * g[k] + a * g[k + 1]) + b * ((1 - a) * g[k + w] + a * g[k + w + 1]);
  }
  function components(g, w, h, threshold) {
    const seen = new Uint8Array(g.length), queue = new Int32Array(g.length), out = [];
    const maxSide = Math.min(w, h) * .15;
    for (let i = 0; i < g.length; i++) {
      if (seen[i] || g[i] >= threshold) continue;
      let head = 0, tail = 1, x0 = w, x1 = 0, y0 = h, y1 = 0, sx = 0, sy = 0;
      queue[0] = i; seen[i] = 1;
      while (head < tail) {
        const k = queue[head++], x = k % w, y = (k / w) | 0;
        sx += x; sy += y; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        if (x > 0 && !seen[k - 1] && g[k - 1] < threshold) { seen[k - 1] = 1; queue[tail++] = k - 1; }
        if (x < w - 1 && !seen[k + 1] && g[k + 1] < threshold) { seen[k + 1] = 1; queue[tail++] = k + 1; }
        if (y > 0 && !seen[k - w] && g[k - w] < threshold) { seen[k - w] = 1; queue[tail++] = k - w; }
        if (y < h - 1 && !seen[k + w] && g[k + w] < threshold) { seen[k + w] = 1; queue[tail++] = k + w; }
      }
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1, fill = tail / (bw * bh);
      // A rotated solid square can occupy only half of its axis-aligned box.
      if (bw >= 7 && bh >= 7 && bw <= maxSide && bh <= maxSide && bw / bh > .45 && bw / bh < 2.2 && fill > .44 && tail >= 40)
        out.push({ p: [sx / tail, sy / tail], area: tail });
    }
    return out.sort((a, b) => b.area - a.area).slice(0, 80);
  }
  function projectedArea(H, point) {
    const [x, y] = point, s = B.markerSize / 2;
    const pts = [[x - s, y - s], [x + s, y - s], [x + s, y + s], [x - s, y + s]].map(p => H(...p));
    return Math.abs(pts.reduce((a, p, i) => a + p[0] * pts[(i + 1) % 4][1] - p[1] * pts[(i + 1) % 4][0], 0)) / 2;
  }
  function readCount(g, w, h, H) {
    const bits = [];
    for (let i = 0; i < 20; i++) {
      const x = B.code.x + i * B.code.pitch, y = B.code.y;
      const bg = median([-14, 14].flatMap(d => [-5, 0, 5].map(dx => sample(g, w, h, ...H(x + dx, y + d)))));
      if (bg < 110) return null;
      const values = [-4, 0, 4].flatMap(dy => [-4, 0, 4].map(dx => sample(g, w, h, ...H(x + dx, y + dy))));
      const dark = values.filter(v => v < Math.min(bg - 45, bg * .65)).length;
      if (dark > 1 && dark < 8) return null;
      bits.push(dark >= 8 ? 1 : 0);
    }
    return Layout.readCode(bits);
  }
  function ring(g, w, h, H, point) {
    const bg = [], edge = [];
    for (let i = 0; i < 20; i++) {
      const t = i * Math.PI / 10, cs = Math.cos(t), sn = Math.sin(t);
      const at = r => sample(g, w, h, ...H(point[0] + cs * r, point[1] + sn * r));
      bg.push(at(16));
      edge.push(Math.min(at(10.5), at(11.5), at(12.5), at(13)));
    }
    const white = median(bg);
    return { bg: white, hits: edge.filter(v => white - v > 25).length, contrast: edge.reduce((s, v) => s + Math.max(0, white - v), 0) / edge.length };
  }
  function measure(g, w, h, H, point) {
    const r = ring(g, w, h, H, point), cutoff = Math.min(r.bg - 35, r.bg * .74);
    let n = 0, dark = 0;
    for (let y = -7; y <= 7; y += 1.4) for (let x = -7; x <= 7; x += 1.4) {
      if (x * x + y * y > 49) continue;
      n++; if (sample(g, w, h, ...H(point[0] + x, point[1] + y)) < cutoff) dark++;
    }
    return { ...r, fill: dark / n };
  }
  function detect(rgba, w, h, { markersOnly = false } = {}) {
    const g = new Uint8Array(w * h), hist = new Uint32Array(256);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) { g[i] = Math.round(.299 * rgba[j] + .587 * rgba[j + 1] + .114 * rgba[j + 2]); if (i % 4 === 0) hist[g[i]]++; }
    let sum = 0, white = 255;
    for (let i = 0; i < 256; i++) { sum += hist[i]; if (sum >= Math.ceil(g.length / 4) * .85) { white = i; break; } }
    const candidates = components(g, w, h, Math.max(45, Math.min(160, white * .6)));
    let sheetFound = false, geometryFound = false, largestBubble = 0;
    const fail = (message, stage = 'alignment') => ({ ok: false, message, markerCandidates: candidates, sheetFound, diagnostics: { stage, candidates: candidates.length, bubblePixels: largestBubble } });
    if (markersOnly) return fail('');
    if (candidates.length < 5) return fail('Show all five black squares.');
    const sameSize = (a, b) => a.area / b.area > .48 && a.area / b.area < 2.05;
    const found = [];
    // The off-centre fifth marker anchors the top edge at every rotation.
    for (const a of candidates) for (const b of candidates) {
      if (a === b || !sameSize(a, b)) continue;
      const dx = b.p[0] - a.p[0], dy = b.p[1] - a.p[1], len2 = dx * dx + dy * dy, len = Math.sqrt(len2);
      if (len < Math.min(w, h) * .35) continue;
      const project = p => ((p[0] - a.p[0]) * dx + (p[1] - a.p[1]) * dy) / len2;
      const height = p => cross(a.p, b.p, p) / len2;
      const fifths = candidates.filter(c => c !== a && c !== b && sameSize(a, c) && project(c.p) > .13 && project(c.p) < .35 && Math.abs(height(c.p)) < .018);
      if (!fifths.length) continue;
      const left = candidates.filter(c => c !== a && c !== b && sameSize(a, c) && project(c.p) > -.3 && project(c.p) < .3 && height(c.p) > .28 && height(c.p) < 1.05);
      const right = candidates.filter(c => c !== a && c !== b && sameSize(b, c) && project(c.p) > .7 && project(c.p) < 1.3 && height(c.p) > .28 && height(c.p) < 1.05);
      for (const d of left) for (const e of right) {
        if (d === e) continue;
        const points = [a.p, b.p, e.p, d.p];
        if (points.some((p, i) => cross(p, points[(i + 1) % 4], points[(i + 2) % 4]) <= 0)) continue;
        const bottom = distance(d.p, e.p) / len;
        if (bottom < .58 || bottom > 1.55) continue;
        const H = homography(B.corners, points);
        if (!H) continue;
        const anchor = H(...B.orientation), fifth = fifths.find(c => distance(c.p, anchor) < Math.max(3, len * .009));
        if (!fifth || [a, b, d, e].includes(fifth)) continue;
        const markers = [a, b, e, d, fifth];
        const ratios = [...B.corners, B.orientation].map((p, i) => markers[i].area / projectedArea(H, p));
        if (ratios.some(r => !Number.isFinite(r) || r < .55 || r > 1.55)) continue;
        geometryFound = true;
        const count = readCount(g, w, h, H);
        if (!count) continue;
        sheetFound = true;
        const layout = Layout.create(count);
        // Both axes need enough pixels to distinguish bubble fill reliably.
        const p = layout.bubbles[0][0];
        const bubblePixels = Math.min(distance(H(...p), H(p[0] + 24, p[1])), distance(H(...p), H(p[0], p[1] + 24)));
        largestBubble = Math.max(largestBubble, bubblePixels);
        if (bubblePixels < 11) continue;
        const checks = layout.bubbles.flat().map(p => ring(g, w, h, H, p));
        const ringMean = checks.reduce((s, r) => s + r.contrast, 0) / checks.length;
        if (ringMean < 40 || checks.filter(r => r.hits >= 13 && r.contrast > 30).length < Math.ceil(checks.length * .9)) continue;
        const error = ratios.reduce((s, r) => s + Math.abs(Math.log(r)), 0);
        found.push({ H, points, fifth: fifth.p, markerAreas: markers.map(m => m.area), layout, ringMean, rank: ringMean - error * 10 });
      }
    }
    found.sort((a, b) => b.rank - a.rank);
    if (!found.length) {
      if (sheetFound && largestBubble < 11) return fail('Sheet found. Move closer so the bubbles are larger and easier to read.', 'too-small');
      if (sheetFound) return fail('Sheet found. Hold it flat and improve the light or camera focus.', 'bubble-quality');
      if (geometryFound) return fail('Keep the small sheet code clear. Use a sheet downloaded from this app.', 'sheet-code');
      return fail('Keep the full answer sheet in view. Move closer or improve the light.');
    }
    const best = found[0], values = best.layout.bubbles.map(row => row.map(p => measure(g, w, h, best.H, p)));
    if (values.flat().some(r => r.bg < 110)) return fail('Too much shadow. Use even lighting.', 'shadow');
    return { ok: true, count: best.layout.count, points: best.points, fifth: best.fifth, markerAreas: best.markerAreas, markerCandidates: candidates, sheetFound: true, values, ringMean: best.ringMean, diagnostics: { stage: 'verified', bubblePixels: largestBubble } };
  }
  function classify(values, options = Layout.OPTIONS) {
    return values.map(row => {
      const fills = row.map(v => typeof v === 'number' ? v : v.fill);
      const full = fills.map((v, i) => v >= .62 ? i : -1).filter(i => i >= 0);
      const uncertain = fills.some(v => v >= .18 && v < .62) || row.some(v => typeof v === 'object' && (v.hits < 12 || v.contrast < 30));
      if (full.length > 1) return { type: 'multiple', answer: '', fills };
      if (uncertain) return { type: 'review', answer: full.length === 1 ? options[full[0]] : '', fills };
      if (full.length === 1) return { type: 'marked', answer: options[full[0]], fills };
      return { type: 'blank', answer: '', fills };
    });
  }
  function grade(rows, answers) {
    if (rows.length !== answers.length || !/^[ABCD]{1,40}$/.test(answers)) throw new Error('Student sheet must match the saved answer key.');
    const result = { correct: 0, wrong: 0, blank: 0, multiple: 0, review: 0, total: answers.length, detail: [] };
    rows.forEach((row, i) => {
      const status = row.type === 'marked' ? (row.answer === answers[i] ? 'correct' : 'wrong') : row.type;
      result[status]++;
      result.detail.push({ ...row, status, key: answers[i] });
    });
    return result;
  }
  return { detect, classify, grade, homography };
});
