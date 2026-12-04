/* Scan-cycle state and pixel-change helpers, independent of the UI. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScanCycle = api;
})(globalThis, function () {
  'use strict';
  const COLS = 128, ROWS = 96;
  function describe(rgba, w, h, candidates = []) {
    const pixels = new Uint8Array(COLS * ROWS * 3);
    for (let row = 0; row < ROWS; row++) for (let col = 0; col < COLS; col++) {
      const x = Math.min(w - 1, Math.floor((col + .5) * w / COLS));
      const y = Math.min(h - 1, Math.floor((row + .5) * h / ROWS));
      const src = (y * w + x) * 4, dst = (row * COLS + col) * 3;
      pixels[dst] = rgba[src]; pixels[dst + 1] = rgba[src + 1]; pixels[dst + 2] = rgba[src + 2];
    }
    return { pixels, width: w, height: h, aspect: w / h, candidates: candidates.map(c => ({ p: [c.p[0] / w, c.p[1] / h], area: c.area / (w * h) })) };
  }
  function matches(a, b) {
    if (!a || !b || Math.abs(a.aspect / b.aspect - 1) > .005) return false;
    // Permit small exposure changes, but require almost every desk pixel to match.
    const hist = Array.from({ length: 3 }, () => new Uint32Array(511));
    for (let i = 0; i < a.pixels.length; i++) hist[i % 3][a.pixels[i] - b.pixels[i] + 255]++;
    const shift = hist.map(channel => {
      let sum = 0;
      for (let i = 0; i < 511; i++) { sum += channel[i]; if (sum >= COLS * ROWS / 2) return i - 255; }
      return 0;
    });
    if (shift.some(s => Math.abs(s) > 12)) return false;
    let bad = 0, error = 0;
    for (let i = 0; i < a.pixels.length; i += 3) {
      let worst = 0;
      for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(a.pixels[i + c] - b.pixels[i + c] - shift[c]));
      if (worst > 22) bad++;
      error += worst;
    }
    return bad / (COLS * ROWS) < .012 && error / (COLS * ROWS) < 5;
  }
  function extraMarker(scene, baseline, markerAreas) {
    if (!markerAreas.length) return false;
    const min = Math.min(...markerAreas) * .4, max = Math.max(...markerAreas) * 2.5;
    return scene.candidates.some(candidate => candidate.area >= min && candidate.area <= max && !baseline.candidates.some(old =>
      Math.hypot(candidate.p[0] - old.p[0], candidate.p[1] - old.p[1]) < .012 && candidate.area / old.area > .6 && candidate.area / old.area < 1.7));
  }
  function suitableBackground(scene) {
    let dark = 0, sum = 0, n = 0;
    for (let y = 14; y < ROWS - 14; y++) for (let x = 18; x < COLS - 18; x++) {
      const i = (y * COLS + x) * 3, lum = .299 * scene.pixels[i] + .587 * scene.pixels[i + 1] + .114 * scene.pixels[i + 2];
      n++; sum += lum; if (lum < 190) dark++;
    }
    return dark / n >= .85 && sum / n < 180;
  }
  function paperContrast(scene, baseline) {
    if (!baseline) return false;
    let changed = 0;
    for (let i = 0; i < scene.pixels.length; i += 3) {
      if (Math.max(...[0, 1, 2].map(c => Math.abs(scene.pixels[i + c] - baseline.pixels[i + c]))) > 45) changed++;
    }
    return changed / (COLS * ROWS) >= .08;
  }
  class Cycle {
    constructor({ dwellMs = 1100, minFrames = 5, maxGapMs = 800 } = {}) {
      this.dwellMs = dwellMs; this.minFrames = minFrames; this.maxGapMs = maxGapMs; this.reset();
    }
    reset() {
      this.phase = 'setup'; this.baseline = null; this.markerAreas = []; this.lastAt = null; this.capturedAt = null; this.pause();
    }
    pause() { this.since = null; this.frames = 0; this.reference = null; }
    beginCalibration() { this.reset(); this.phase = 'calibrating'; }
    capture(scene, markerAreas, now) {
      this.phase = 'held'; this.markerAreas = markerAreas; this.capturedAt = now; this.lastAt = now; this.pause();
    }
    manualNext() { if (this.baseline) { this.phase = 'ready'; this.pause(); } }
    observe(scene, evidence, now) {
      if (this.lastAt !== null && (now - this.lastAt > this.maxGapMs || now < this.lastAt)) this.pause();
      this.lastAt = now;
      if (this.baseline && Math.abs(scene.aspect / this.baseline.aspect - 1) > .005) {
        this.reset(); return 'setup';
      }
      if (this.phase === 'setup' || this.phase === 'ready') return this.phase;
      if (evidence.ok || evidence.sheetFound) { this.pause(); return this.phase === 'calibrating' ? 'remove-sheet' : 'held'; }
      const calibrating = this.phase === 'calibrating';
      if (calibrating && !suitableBackground(scene)) { this.pause(); return 'light-background'; }
      const clear = calibrating ? (!this.reference || matches(scene, this.reference)) : matches(scene, this.baseline) && !extraMarker(scene, this.baseline, this.markerAreas);
      if (!clear) { this.pause(); return calibrating ? 'hold-desk' : 'held'; }
      if (this.since === null) { this.since = now; this.reference = scene; }
      this.frames++;
      if (this.frames < this.minFrames || now - this.since < this.dwellMs) return calibrating ? 'calibrating' : 'clearing';
      if (!calibrating && now - this.capturedAt < this.dwellMs) return 'clearing';
      if (calibrating) this.baseline = scene;
      this.phase = 'ready'; this.pause();
      return calibrating ? 'calibrated' : 'cleared';
    }
  }
  function panelMask(points) {
    const mask = new Uint8Array(COLS * ROWS);
    if (!points?.length) { mask.fill(1); return mask; }
    const center = [points.reduce((s, p) => s + p[0], 0) / 4, points.reduce((s, p) => s + p[1], 0) / 4];
    const quad = points.map(p => [center[0] + (p[0] - center[0]) * 1.04, center[1] + (p[1] - center[1]) * 1.04]);
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      const p = [(x + .5) / COLS, (y + .5) / ROWS];
      const signs = quad.map((a, i) => { const b = quad[(i + 1) % 4]; return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]); });
      if (signs.every(s => s >= 0) || signs.every(s => s <= 0)) mask[y * COLS + x] = 1;
    }
    return mask;
  }
  function pixelMotion(a, b, mask) {
    if (!a || !b || Math.abs(a.aspect / b.aspect - 1) > .005) return { fraction: 1, error: 255 };
    const hist = Array.from({ length: 3 }, () => new Uint32Array(511));
    let n = 0;
    for (let p = 0; p < COLS * ROWS; p++) if (mask[p]) {
      n++; for (let c = 0; c < 3; c++) hist[c][a.pixels[p * 3 + c] - b.pixels[p * 3 + c] + 255]++;
    }
    if (!n) return { fraction: 1, error: 255 };
    // Remove global brightness/colour shifts so exposure changes alone do not rearm.
    const shift = hist.map(channel => {
      let sum = 0;
      for (let i = 0; i < 511; i++) { sum += channel[i]; if (sum >= n / 2) return i - 255; }
      return 0;
    });
    let changed = 0, error = 0;
    for (let p = 0; p < COLS * ROWS; p++) if (mask[p]) {
      let worst = 0;
      for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(a.pixels[p * 3 + c] - b.pixels[p * 3 + c] - shift[c]));
      if (worst > 22) changed++;
      error += worst;
    }
    return { fraction: changed / n, error: error / n };
  }
  function inkFocus(scene, panel) {
    const histogram = new Uint32Array(256);
    let n = 0, sum = 0, background = 255;
    const luminance = p => Math.round(.299 * scene.pixels[p * 3] + .587 * scene.pixels[p * 3 + 1] + .114 * scene.pixels[p * 3 + 2]);
    for (let p = 0; p < panel.length; p++) if (panel[p]) { histogram[luminance(p)]++; n++; }
    for (let i = 0; i < 256; i++) { sum += histogram[i]; if (sum >= n / 2) { background = i; break; } }
    const focus = new Uint8Array(panel.length), cutoff = Math.min(170, background - 45);
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      const p = y * COLS + x;
      if (!panel[p] || luminance(p) >= cutoff) continue;
      // Watch printed ink and a small halo, avoiding the large unused white areas.
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx, yy = y + dy, q = yy * COLS + xx;
        if (xx >= 0 && xx < COLS && yy >= 0 && yy < ROWS && panel[q]) focus[q] = 1;
      }
    }
    return focus.reduce((total, v) => total + v, 0) >= Math.max(40, n * .03) ? focus : panel;
  }
  class MotionCycle {
    constructor({ minMotionMs = 150, maxGapMs = 800 } = {}) {
      this.minMotionMs = minMotionMs; this.maxGapMs = maxGapMs; this.reset();
    }
    reset() {
      this.phase = 'ready'; this.reference = null; this.previous = null; this.stillReference = null;
      this.mask = panelMask(null); this.anchors = []; this.lastAt = null;
      this.motionFrames = 0; this.motionSince = null; this.reanchor = false;
      this.answers = null; this.answerSignature = ''; this.answerFrames = 0; this.lostFrames = 0;
    }
    pause() {
      this.motionFrames = 0; this.motionSince = null; this.previous = null; this.stillReference = null; this.reanchor = true;
      this.answerSignature = ''; this.answerFrames = 0; this.lostFrames = 0;
      if (this.reference) this.phase = 'held';
    }
    manualNext() { this.reset(); }
    capture(scene, markerAreas, now, points, rows = null) {
      this.reference = scene; this.previous = scene; this.stillReference = scene;
      const normalized = points.map(p => [p[0] / scene.width, p[1] / scene.height]);
      this.mask = inkFocus(scene, panelMask(normalized));
      this.anchors = normalized.map((p, i) => ({ p, area: markerAreas[i] }));
      this.phase = 'held'; this.lastAt = now; this.motionFrames = 0; this.motionSince = null; this.reanchor = false;
      this.answers = rows; this.answerSignature = ''; this.answerFrames = 0; this.lostFrames = 0;
    }
    observe(scene, evidence, now, rows = null) {
      if (this.lastAt !== null && (now - this.lastAt > this.maxGapMs || now < this.lastAt)) this.pause();
      this.lastAt = now;
      if (this.reference && Math.abs(scene.aspect / this.reference.aspect - 1) > .005) {
        this.reset(); this.previous = scene; return 'reposition';
      }
      if (this.reanchor) {
        // Resume from a verified view. Handling during a pause is deliberately
        // excluded from the next paper's observed movement.
        if (this.reference && evidence.ok) this.capture(scene, evidence.markerAreas.map(area => area / (scene.width * scene.height)), now, evidence.points, rows);
        else if (!this.reference) { this.previous = scene; this.stillReference = scene; this.reanchor = false; }
        return this.phase === 'held' ? 'held' : 'ready';
      }
      if (this.phase !== 'held') {
        // Verified marker positions and answer evidence are accumulated by the
        // controller. Sparse scene pixels must not continually reset that hold.
        if (evidence.ok) { this.previous = scene; this.stillReference = scene; return 'ready'; }
        const stats = this.previous ? pixelMotion(scene, this.previous, this.mask) : { fraction: 0, error: 0 };
        const drift = this.stillReference ? pixelMotion(scene, this.stillReference, this.mask) : stats;
        this.previous = scene;
        const moving = (stats.fraction > .035 && stats.error > 2) || (drift.fraction > .05 && drift.error > 3);
        if (moving || !this.stillReference) this.stillReference = scene;
        return moving ? 'moving' : 'ready';
      }
      const fromCapture = pixelMotion(scene, this.reference, this.mask);
      const missing = this.anchors.filter(anchor => !scene.candidates.some(c =>
        Math.hypot(c.p[0] - anchor.p[0], c.p[1] - anchor.p[1]) < .012 && c.area / anchor.area > .4 && c.area / anchor.area < 2.5)).length;
      const strong = fromCapture.fraction > .12 && fromCapture.error > 8;
      const shifted = evidence.ok && evidence.points.some((p, i) =>
        Math.hypot(p[0] / scene.width - this.anchors[i].p[0], p[1] / scene.height - this.anchors[i].p[1]) > .009);
      this.lostFrames = evidence.ok ? 0 : this.lostFrames + 1;
      // A direct swap can preserve every marker position and the final score.
      // Compare confident answers, not totals, and require repeated observations.
      const confident = row => row && row.type !== 'review' && (!row.fills || row.fills.every(fill => fill < .12 || fill >= .75));
      const different = rows && this.answers && (rows.length !== this.answers.length || rows.some((row, i) =>
        confident(row) && confident(this.answers[i]) && (row.type !== this.answers[i].type || row.answer !== this.answers[i].answer)));
      const sig = different ? rows.map(row => row.type + row.answer).join('|') : '';
      this.answerFrames = sig && sig === this.answerSignature ? this.answerFrames + 1 : sig ? 1 : 0;
      this.answerSignature = sig;
      const changedAnswers = this.answerFrames >= 3;
      // Loss of recognition alone can be focus or blur. Require visible panel
      // change as well before treating four unsuccessful reads as a paper swap.
      const occluded = !evidence.ok && ((missing >= 3 && fromCapture.fraction > .015) || strong);
      const covered = evidence.ok && fromCapture.fraction > .3 && fromCapture.error > 20;
      const changed = shifted || changedAnswers || occluded || covered;
      this.previous = scene;
      if (!changed) {
        if (this.motionSince !== null && now - this.motionSince > Math.max(750, this.maxGapMs)) { this.motionFrames = 0; this.motionSince = null; }
        return 'held';
      }
      // A moving sheet can briefly cross its original position between two changed frames.
      if (this.motionSince === null || now - this.motionSince > Math.max(1000, this.maxGapMs * 2)) { this.motionSince = now; this.motionFrames = 0; }
      this.motionFrames++;
      if (!changedAnswers && ((occluded && this.lostFrames < 4) || this.motionFrames < 2 || now - this.motionSince < this.minMotionMs)) return 'held';
      this.phase = 'settling'; this.motionFrames = 0; this.motionSince = null; this.stillReference = scene;
      return 'moved';
    }
  }
  return { Cycle, MotionCycle, describe, matches, extraMarker, suitableBackground, paperContrast, panelMask, pixelMotion, inkFocus };
});
