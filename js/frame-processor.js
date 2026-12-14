/* Run image recognition off the UI thread; local-file browsers can fall back. */
(() => {
  'use strict';
  const url = new URL('scan-worker.js', document.currentScript.src);
  let worker = null, unavailable = location.protocol === 'file:', sequence = 0;
  const pending = new Map();
  function cancel() {
    if (worker) worker.terminate(); worker = null;
    for (const task of pending.values()) task.reject(new DOMException('Scan cancelled', 'AbortError'));
    pending.clear();
  }
  function connect() {
    if (unavailable || !window.Worker) return null;
    if (worker) return worker;
    try {
      worker = new Worker(url);
      worker.onmessage = ({ data }) => {
        const task = pending.get(data.id); if (!task) return;
        pending.delete(data.id);
        if (data.error) task.reject(new Error(data.error)); else task.resolve(data);
      };
      worker.onerror = () => { unavailable = true; cancel(); };
    } catch { unavailable = true; worker = null; }
    return worker;
  }
  async function read(image, options = {}) {
    const target = connect();
    if (!target) {
      // Yield to UI thread before heavy main-thread OCR fallback.
      await new Promise(r => setTimeout(r, 0));
      const result = OMR.detect(image.data, image.width, image.height, options);
      const scene = options.describeScene ? ScanCycle.describe(image.data, image.width, image.height, result.markerCandidates) : null;
      return { result, scene };
    }
    return new Promise((resolve, reject) => {
      const id = ++sequence; pending.set(id, { resolve, reject });
      target.postMessage({ id, rgba: image.data, width: image.width, height: image.height, options }, [image.data.buffer]);
    });
  }
  window.FrameProcessor = { read, cancel };
})();
