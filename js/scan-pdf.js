/**
 * PDFMaster - Scan PDF Modular Compatibility Loader
 * Dynamically loads modular scan-pdf scripts if not already included via HTML tags.
 */
(function () {
  "use strict";

  if (window.PDFScan && window.PDFScan.initialized) {
    return;
  }

  const scripts = [
    "/js/scan-pdf/state.js",
    "/js/scan-pdf/edge-detector.js",
    "/js/scan-pdf/image-processor.js",
    "/js/scan-pdf/storage.js",
    "/js/scan-pdf/crop-editor.js",
    "/js/scan-pdf/camera.js",
    "/js/scan-pdf/pdf-exporter.js",
    "/js/scan-pdf/ui.js",
    "/js/scan-pdf/main.js",
  ];

  function loadNext(idx) {
    if (idx >= scripts.length) return;
    const s = document.createElement("script");
    s.src = scripts[idx];
    s.async = false;
    s.onload = () => loadNext(idx + 1);
    s.onerror = () => console.error("Failed to load scan-pdf module:", scripts[idx]);
    document.head.appendChild(s);
  }

  loadNext(0);
})();
