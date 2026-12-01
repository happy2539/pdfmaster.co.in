/**
 * PDFMaster - Scan PDF (Doc Scanner & Shadow Removal Studio)
 * Module: main.js
 * Bootstrap & lifecycle orchestration.
 */
(function () {
  "use strict";

  window.PDFScan = window.PDFScan || {};
  const PDFScan = window.PDFScan;

  function initApp() {
    if (PDFScan.initialized) return;
    PDFScan.initialized = true;

    PDFScan.initDOM();
    PDFScan.ui.initThemeAndNav();
    PDFScan.ui.initControlEvents();
    PDFScan.cropEditor.initEvents();
    PDFScan.camera.initEvents();
    PDFScan.storage.initRecovery();

    window.pdfMasterScanReady = true;
  }

  PDFScan.initApp = initApp;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initApp);
  } else {
    initApp();
  }
})();
