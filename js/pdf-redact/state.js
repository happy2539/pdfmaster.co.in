/**
 * PDFMaster - Redact PDF: Shared Application State & Utilities
 */
(function () {
  "use strict";

  window.PDFRedact = window.PDFRedact || {};
  const R = window.PDFRedact;

  R.DB_NAME = "PDFMasterRedactDB";
  R.DB_VERSION = 1;
  R.MAX_HISTORY = 50;
  R.MAX_TEXT_CACHE_PAGES = 40;

  R.state = {
    fileName: "",
    fileSize: 0,
    fileBlob: null,
    pdfObjectUrl: null,
    pdfJsDoc: null,
    pdfPassword: "",
    totalPages: 0,
    currentPage: 1,
    zoom: 1.0,
    mode: "box", // "box" | "text" | "pan"
    previewSolid: false,

    marks: [], // [{ id, pageNum, xPct, yPct, wPct, hPct, color, label, source, snippet, matchId }]
    selectedMarkId: null,
    spotlightMarkId: null,
    focusedMatchId: null,
    history: [],
    future: [],

    settings: {
      dpi: 200,
      format: "png", // "png" | "jpeg"
      fillColor: "#000000",
      labelText: "",
      applyLabelToAll: false,
      stripMetadata: true,
    },

    hardware: null,
    pageMeta: new Map(), // pageNum -> { widthPt, heightPt, hasText }
    pageTextCache: new Map(), // bounded LRU cache of extracted spatial text spans
    searchMatches: [], // [{ id, pageNum, tag, snippet, rects: [{xPct,yPct,wPct,hPct}], applied }]
    activePiiTypes: new Set(["email", "phone"]),

    isScanning: false,
    scanAbort: false,
    isExporting: false,

    lastExportBlob: null,
    lastExportName: "",
    lastAudit: null,
  };

  let idSeq = 1;
  R.uid = function (prefix) {
    return (prefix || "rm") + "_" + Date.now().toString(36) + "_" + (idSeq++);
  };

  R.clamp = function (val, min, max) {
    return Math.min(max, Math.max(min, val));
  };

  R.fmtBytes = function (bytes) {
    if (!bytes || bytes <= 0) return "0 B";
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / 1048576).toFixed(2) + " MB";
  };

  R.yieldFrame = function () {
    return new Promise(function (resolve) {
      setTimeout(resolve, 0);
    });
  };

  R.contrastColor = function (hex) {
    const clean = (hex || "#000000").replace("#", "");
    if (clean.length !== 6) return "#ffffff";
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return lum > 0.6 ? "#111110" : "#ffffff";
  };

  let toastTimer = null;
  R.showToast = function (msg, durationMs) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove("show");
    }, durationMs || 3200);
  };
})();
