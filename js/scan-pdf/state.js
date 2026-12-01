/**
 * PDFMaster - Scan PDF (Doc Scanner & Shadow Removal Studio)
 * Module: state.js
 * Central state, constants, DOM registry, and bounded LRU canvas/image cache.
 */
(function () {
  "use strict";

  window.PDFScan = window.PDFScan || {};
  const PDFScan = window.PDFScan;

  const CONSTANTS = {
    DB_NAME: "pdfmaster_scan_pdf_db",
    DB_VERSION: 1,
    THEME_KEY: "pdfmaster-theme",
    MAX_INGEST_DIM: 2800,     // Cap ultra-high-MP camera photos safely for mobile RAM
    PREVIEW_MAX_DIM: 960,     // Crisp studio preview sized for stage viewport
    EXPORT_QUALITY_PRESETS: {
      high: { maxDim: 2400, jpegQuality: 0.90, label: "High Print (2400px)" },
      balanced: { maxDim: 1800, jpegQuality: 0.82, label: "Balanced (1800px)" },
      compact: { maxDim: 1300, jpegQuality: 0.68, label: "Compact (1300px)" },
    },
    DEFAULT_FILTER: "magic",
    DEFAULT_ADJUSTMENTS: {
      shadowRemoval: 88,
      contrast: 12,
      brightness: 4,
      sharpness: 35,
    },
    CACHE_LIMIT: 8,
  };

  const state = {
    pages: [],
    activePageId: null,
    stageMode: "crop", // "crop" (adjust corners) | "preview" (refined output)
    compareSplitActive: false,
    compareSplitPos: 0.5,
    defaultFilter: CONSTANTS.DEFAULT_FILTER,
    defaultAdjustments: { ...CONSTANTS.DEFAULT_ADJUSTMENTS },
    exportOptions: {
      fileName: "Scanned_Document",
      pageSize: "a4", // "auto" | "a4" | "letter" | "legal"
      orientation: "auto", // "auto" | "portrait" | "landscape"
      margin: "clean", // "clean" | "none"
      quality: "balanced", // "high" | "balanced" | "compact"
    },
    isExporting: false,
    isProcessingPage: false,
    lastPdfBlob: null,
    lastPdfUrl: null,
    lastPdfFileName: "Scanned_Document.pdf",
    lastConversionDurationMs: null,
    isConversionComplete: false,
    history: [],
    future: [],
  };

  // Bounded LRU cache for decoded rotated source canvases & refined preview canvases
  const cache = {
    sourceMap: new Map(), // key: `${pageId}:${rotation}` -> HTMLCanvasElement
    previewMap: new Map(), // key: `${pageId}:${signature}` -> HTMLCanvasElement
    warpedMap: new Map(), // key: `${pageId}:${rotation}:${quadSig}` -> HTMLCanvasElement (for instant filter switching!)
  };

  function releaseCanvas(canvas) {
    if (canvas && typeof canvas === "object") {
      try {
        canvas.width = 0;
        canvas.height = 0;
      } catch (_) {}
    }
  }

  function isMobileViewport() {
    return typeof window !== "undefined" && window.innerWidth <= 768;
  }

  function getPreviewMaxDim() {
    return isMobileViewport() ? 760 : CONSTANTS.PREVIEW_MAX_DIM;
  }

  function getCacheLimit() {
    return isMobileViewport() ? 4 : CONSTANTS.CACHE_LIMIT;
  }

  function lruSet(map, key, value, limit = getCacheLimit()) {
    if (map.has(key)) {
      map.delete(key);
    }
    map.set(key, value);
    while (map.size > limit) {
      const oldestKey = map.keys().next().value;
      const oldestVal = map.get(oldestKey);
      map.delete(oldestKey);
      releaseCanvas(oldestVal);
    }
  }

  function clearDerivedPageCache(pageId) {
    for (const map of [cache.previewMap, cache.warpedMap]) {
      for (const [k, v] of Array.from(map.entries())) {
        if (!pageId || k.startsWith(pageId + ":")) {
          map.delete(k);
          releaseCanvas(v);
        }
      }
    }
  }

  function clearPageCache(pageId) {
    clearDerivedPageCache(pageId);
    for (const [k, v] of Array.from(cache.sourceMap.entries())) {
      if (!pageId || k.startsWith(pageId + ":")) {
        cache.sourceMap.delete(k);
        releaseCanvas(v);
      }
    }
  }

  function clearAllCaches() {
    clearPageCache(null);
    if (PDFScan.cropEditor && typeof PDFScan.cropEditor.reset === "function") {
      PDFScan.cropEditor.reset();
    }
  }

  function getActivePage() {
    if (!state.pages.length) return null;
    const found = state.pages.find((p) => p.id === state.activePageId);
    if (found) return found;
    state.activePageId = state.pages[0].id;
    return state.pages[0];
  }

  function getQuadSignature(quad) {
    if (!quad) return "";
    return [quad.tl, quad.tr, quad.br, quad.bl]
      .map((pt) => `${Math.round(pt.x * 10000)},${Math.round(pt.y * 10000)}`)
      .join(";");
  }

  function getFilterSignature(page) {
    if (!page) return "";
    const a = page.adjustments || CONSTANTS.DEFAULT_ADJUSTMENTS;
    return `${page.rotation}|${getQuadSignature(page.quad)}|${page.filter}|${a.shadowRemoval}|${a.contrast}|${a.brightness}|${a.sharpness}`;
  }

  function cloneQuad(quad) {
    return {
      tl: { x: quad.tl.x, y: quad.tl.y },
      tr: { x: quad.tr.x, y: quad.tr.y },
      br: { x: quad.br.x, y: quad.br.y },
      bl: { x: quad.bl.x, y: quad.bl.y },
    };
  }

  const DOM = {};

  function initDOM() {
    const ids = [
      // Theme & Nav
      "themeBtn",
      "sunIcon",
      "moonIcon",
      "hamburgerBtn",
      "sideMenu",
      "sideOverlay",
      "closeMenuBtn",
      "recoveryBtn",
      "recoveryBadge",
      "b2t",
      // Upload Zone
      "uploadZone",
      "fileInput",
      "cameraInput",
      "openCameraBtn",
      "browseBtn",
      "nativeCamLabel",
      // Camera Modal
      "cameraModal",
      "closeCameraBtn",
      "cameraVideo",
      "cameraEdgeOverlay",
      "cameraGuideGrid",
      "cameraStatusPill",
      "cameraTorchBtn",
      "cameraGridBtn",
      "cameraAutoControl",
      "cameraAutoCaptureBtn",
      "cameraAutoDelaySwitch",
      "cameraShutterBtn",
      "cameraDoneBtn",
      "cameraDoneBadge",
      "cameraFallbackBox",
      "cameraFallbackUploadBtn",
      "cameraFallbackNativeBtn",
      // Studio
      "scannerStudio",
      "pdfFileName",
      "studioPageCountPill",
      "addMoreUploadBtn",
      "addMoreCameraBtn",
      "resetAllBtn",
      // Pages Rail
      "pagesRail",
      "pagesRailList",
      "railAddPageBtn",
      // Stage & Modes
      "modeCropBtn",
      "modePreviewBtn",
      "undoBtn",
      "redoBtn",
      "cropStageWrap",
      "cropCanvas",
      "magnifierLoupe",
      "magnifierCanvas",
      "cropToolbar",
      "autoDetectBtn",
      "fullPageBtn",
      "rotateLeftBtn",
      "rotateRightBtn",
      "applyCropBtn",
      // Preview Stage
      "previewStageWrap",
      "previewCanvasWrap",
      "previewCanvas",
      "compareOriginalCanvas",
      "compareSplitLine",
      "compareSplitHandle",
      "compareSplitBtn",
      "editCornersBtn",
      "prevPageBtn",
      "nextPageBtn",
      "pageNavIndicator",
      "previewRotateBtn",
      "previewDeleteBtn",
      // Sidebar Controls
      "filterChipsGrid",
      "shadowSlider",
      "shadowVal",
      "contrastSlider",
      "contrastVal",
      "brightnessSlider",
      "brightnessVal",
      "sharpnessSlider",
      "sharpnessVal",
      "applyAllFiltersBtn",
      "resetFiltersBtn",
      "exportPdfBtn",
      "exportPdfBtnText",
      "directDownloadBar",
      "directDownloadBtn",
      "reopenPopupBtn",
      // Progress & Feedback
      "loadingModalOverlay",
      "loadingModalTitle",
      "loadingModalSub",
      "progressFill",
      "loadingPct",
      "toastContainer",
    ];
    for (const id of ids) {
      DOM[id] = document.getElementById(id);
    }
  }

  PDFScan.CONSTANTS = CONSTANTS;
  PDFScan.state = state;
  PDFScan.cache = cache;
  PDFScan.DOM = DOM;
  PDFScan.initDOM = initDOM;
  PDFScan.getActivePage = getActivePage;
  PDFScan.getQuadSignature = getQuadSignature;
  PDFScan.getFilterSignature = getFilterSignature;
  PDFScan.cloneQuad = cloneQuad;
  PDFScan.lruSet = lruSet;
  PDFScan.clearDerivedPageCache = clearDerivedPageCache;
  PDFScan.clearPageCache = clearPageCache;
  PDFScan.clearAllCaches = clearAllCaches;
  PDFScan.releaseCanvas = releaseCanvas;
  PDFScan.isMobileViewport = isMobileViewport;
  PDFScan.getPreviewMaxDim = getPreviewMaxDim;
  PDFScan.getCacheLimit = getCacheLimit;
})();
