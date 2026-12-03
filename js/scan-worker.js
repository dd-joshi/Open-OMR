/* No images leave the browser. Only measurements return to the page. */
importScripts('layout.js', 'omr-core.js', 'omr.js', 'scan-cycle.js');
self.onmessage = ({ data }) => {
  try {
    const { id, rgba, width, height, options } = data;
    const result = OMR.detect(rgba, width, height, options);
    const scene = options.describeScene ? ScanCycle.describe(rgba, width, height, result.markerCandidates) : null;
    self.postMessage({ id, result, scene });
  } catch (error) { self.postMessage({ id: data.id, error: error.message }); }
};
