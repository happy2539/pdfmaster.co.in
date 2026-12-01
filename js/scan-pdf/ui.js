/**
 * PDFMaster - Scan PDF (Doc Scanner & Shadow Removal Studio)
 * Module: ui.js
 * Studio orchestration, multi-page filmstrip management, filter/adjustment controls,
 * Before/After shadow comparison slider, and file ingestion pipeline.
 */
(function () {
  "use strict";

  window.PDFScan = window.PDFScan || {};
  const PDFScan = window.PDFScan;
  const CONSTANTS = PDFScan.CONSTANTS;
  const state = PDFScan.state;
  const cache = PDFScan.cache;
  const DOM = PDFScan.DOM;

  const MAX_HISTORY = 20;
  let sliderDebounceTimer = null;
  let dragSrcPageId = null;
  let pageSwitchSeq = 0;
  let bgCropQueue = Promise.resolve();
  let bgCropEpoch = 0;
  const pendingBgCropIds = new Set();
  let historyChain = Promise.resolve();
  let rotateChain = Promise.resolve();

  /* ==========================================================================
     THEME & NAVIGATION
     ========================================================================== */
  function applyTheme(theme) {
    const root = document.documentElement;
    root.setAttribute("data-theme", theme);
    try {
      localStorage.setItem(CONSTANTS.THEME_KEY, theme);
    } catch (_) {}
    if (DOM.sunIcon && DOM.moonIcon) {
      if (theme === "dark") {
        DOM.sunIcon.style.display = "block";
        DOM.moonIcon.style.display = "none";
      } else {
        DOM.sunIcon.style.display = "none";
        DOM.moonIcon.style.display = "block";
      }
    }
  }

  window.PDFMasterApplyTheme = applyTheme;

  function initThemeAndNav() {
    let initialTheme = "light";
    try {
      const festRaw = localStorage.getItem("pdfmaster_festival_theme");
      const fest = festRaw ? JSON.parse(festRaw) : null;
      const userToggled = sessionStorage.getItem("pdfmaster_user_toggled_theme");
      const now = Date.now();
      let festActive = Boolean(fest && fest.active && fest.theme && fest.theme !== "none");
      if (festActive && fest.startDate && new Date(fest.startDate).getTime() > now) festActive = false;
      if (festActive && fest.endDate && new Date(fest.endDate).getTime() < now) festActive = false;

      if (!userToggled && festActive && (fest.initialThemeMode === "dark" || fest.initialThemeMode === "light")) {
        initialTheme = fest.initialThemeMode;
      } else {
        initialTheme = localStorage.getItem(CONSTANTS.THEME_KEY) || "light";
      }
    } catch (_) {
      initialTheme = localStorage.getItem(CONSTANTS.THEME_KEY) || "light";
    }
    applyTheme(initialTheme);

    DOM.themeBtn?.addEventListener("click", () => {
      try {
        sessionStorage.setItem("pdfmaster_user_toggled_theme", "true");
      } catch (_) {}
      const cur = document.documentElement.getAttribute("data-theme") || "light";
      applyTheme(cur === "dark" ? "light" : "dark");
    });

    // Mobile side menu
    const openMenu = () => {
      DOM.sideMenu?.classList.add("active");
      DOM.sideOverlay?.classList.add("active");
      DOM.hamburgerBtn?.setAttribute("aria-expanded", "true");
      document.body.style.overflow = "hidden";
    };
    const closeMenu = () => {
      DOM.sideMenu?.classList.remove("active");
      DOM.sideOverlay?.classList.remove("active");
      DOM.hamburgerBtn?.setAttribute("aria-expanded", "false");
      document.body.style.overflow = "";
    };
    DOM.hamburgerBtn?.addEventListener("click", openMenu);
    DOM.closeMenuBtn?.addEventListener("click", closeMenu);
    DOM.sideOverlay?.addEventListener("click", closeMenu);
    DOM.sideMenu?.querySelectorAll("a").forEach((a) => a.addEventListener("click", closeMenu));

    // Back to top
    if (DOM.b2t) {
      window.addEventListener("scroll", () => {
        DOM.b2t.classList.toggle("show", window.scrollY > 380);
      });
      DOM.b2t.addEventListener("click", () => {
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }

    // FAQ accordion (accessible click + keyboard toggle)
    const toggleFaqItem = (q) => {
      const item = q.parentElement;
      const wasOpen = item.classList.contains("open");
      document.querySelectorAll(".faq-item.open").forEach((el) => {
        el.classList.remove("open");
        el.querySelector(".faq-q")?.setAttribute("aria-expanded", "false");
      });
      if (!wasOpen) {
        item.classList.add("open");
        q.setAttribute("aria-expanded", "true");
      }
    };
    document.querySelectorAll(".faq-q").forEach((q) => {
      q.addEventListener("click", () => toggleFaqItem(q));
      q.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          toggleFaqItem(q);
        }
      });
    });

    // Global download completion listener (clears incomplete recovery state)
    window.addEventListener("pdfmaster:file-downloaded", () => {
      PDFScan.storage.clearSessionFromDB();
    });
  }

  /* ==========================================================================
     SOURCE / WARPED / ENHANCED CANVAS CACHE HELPERS
     ========================================================================== */
  function lruGetCanvas(map, key) {
    if (!map.has(key)) return null;
    const val = map.get(key);
    if (!val || !val.width || !val.height) {
      map.delete(key);
      return null;
    }
    // Promote on hit for true LRU recency
    map.delete(key);
    map.set(key, val);
    return val;
  }

  async function getRotatedSourceCanvas(page) {
    const key = `${page.id}:${page.rotation || 0}`;
    const hit = lruGetCanvas(cache.sourceMap, key);
    if (hit) return hit;
    const { canvas } = await PDFScan.imageProcessor.decodeBlobToCanvas(
      page.rawBlob,
      page.rotation || 0,
      CONSTANTS.MAX_INGEST_DIM,
    );
    PDFScan.lruSet(cache.sourceMap, key, canvas);
    return canvas;
  }

  async function getWarpedPreviewCanvas(page) {
    const quadSig = PDFScan.getQuadSignature(page.quad);
    const key = `${page.id}:${page.rotation || 0}:${quadSig}`;
    const hit = lruGetCanvas(cache.warpedMap, key);
    if (hit) return hit;
    let srcCanvas = await getRotatedSourceCanvas(page);
    if (!srcCanvas || !srcCanvas.width || !srcCanvas.height) {
      srcCanvas = await getRotatedSourceCanvas(page);
    }
    const warped = PDFScan.imageProcessor.warpPerspective(
      srcCanvas,
      page.quad,
      PDFScan.getPreviewMaxDim ? PDFScan.getPreviewMaxDim() : CONSTANTS.PREVIEW_MAX_DIM,
    );
    PDFScan.lruSet(cache.warpedMap, key, warped);
    return warped;
  }

  async function getEnhancedPreviewCanvas(page) {
    const sig = PDFScan.getFilterSignature(page);
    const key = `${page.id}:${sig}`;
    const hit = lruGetCanvas(cache.previewMap, key);
    if (hit) return hit;
    const warped = await getWarpedPreviewCanvas(page);
    const enhanced = PDFScan.imageProcessor.enhanceScannedCanvas(
      warped,
      page.filter,
      page.adjustments,
    );
    PDFScan.lruSet(cache.previewMap, key, enhanced);
    return enhanced;
  }

  function applyPageThumbResult(page, thumbUrl, sig) {
    if (!page || !thumbUrl) return;
    page.thumbUrl = thumbUrl;
    page.appliedSig = sig;
    const thumbImg = DOM.pagesRailList?.querySelector(`.rail-item[data-id="${page.id}"] img`);
    if (thumbImg) {
      thumbImg.src = thumbUrl;
      thumbImg.dataset.thumbSig = sig || "";
    }
  }

  function updateThumbnailFromWarped(page, warpedCanvas, maxDim = 260) {
    if (!warpedCanvas || !warpedCanvas.width || !warpedCanvas.height) return;
    let thumbInput = warpedCanvas;
    let scaledCanvas = null;
    const maxSide = Math.max(warpedCanvas.width, warpedCanvas.height);
    if (maxDim && maxSide > maxDim) {
      const s = maxDim / maxSide;
      scaledCanvas = document.createElement("canvas");
      scaledCanvas.width = Math.max(16, Math.round(warpedCanvas.width * s));
      scaledCanvas.height = Math.max(16, Math.round(warpedCanvas.height * s));
      const sCtx = scaledCanvas.getContext("2d", { willReadFrequently: true });
      sCtx.imageSmoothingEnabled = true;
      sCtx.imageSmoothingQuality = "low";
      sCtx.drawImage(warpedCanvas, 0, 0, scaledCanvas.width, scaledCanvas.height);
      thumbInput = scaledCanvas;
    }
    const enh = PDFScan.imageProcessor.enhanceScannedCanvas(thumbInput, page.filter, page.adjustments);
    const thumbUrl = PDFScan.imageProcessor.generateThumbnailDataUrl(enh, 220);
    if (scaledCanvas) PDFScan.releaseCanvas(scaledCanvas);
    PDFScan.releaseCanvas(enh);
    if (thumbUrl) {
      applyPageThumbResult(page, thumbUrl, PDFScan.getFilterSignature(page));
    }
  }

  /** Compute and store a refined thumbnail + signature from a rotated source canvas. */
  function updateThumbnailFromSource(page, srcCanvas, maxDim = 260) {
    const warped = PDFScan.imageProcessor.warpPerspective(srcCanvas, page.quad, maxDim);
    try {
      updateThumbnailFromWarped(page, warped, maxDim);
    } finally {
      PDFScan.releaseCanvas(warped);
    }
  }

  function resetBackgroundCropQueue() {
    bgCropEpoch++;
    pendingBgCropIds.clear();
  }

  /** Apply current crop/filter edits on `page` into preview cache & rail thumbnail. */
  async function applyCropAndUpdateThumbnail(page) {
    if (!page || !state.pages.some((p) => p.id === page.id)) return;
    const sig = PDFScan.getFilterSignature(page);
    if (page.appliedSig === sig && page.thumbUrl) return;
    try {
      const enhanced = await getEnhancedPreviewCanvas(page);
      if (!state.pages.some((p) => p.id === page.id) || !enhanced || !enhanced.width || !enhanced.height) {
        return;
      }
      if (PDFScan.getFilterSignature(page) !== sig) return;
      const thumbUrl = PDFScan.imageProcessor.generateThumbnailDataUrl(enhanced, 220);
      if (thumbUrl) {
        applyPageThumbResult(page, thumbUrl, sig);
      }
    } catch (err) {
      console.warn("[PDFScan] Failed to apply crop on page switch:", err);
    }
  }

  /** Queue background crop/shadow processing after the newly selected page paints. */
  function enqueueBackgroundCropApply(page) {
    if (!page || pendingBgCropIds.has(page.id)) return;
    const enqueuedSig = PDFScan.getFilterSignature(page);
    if (page.appliedSig === enqueuedSig && page.thumbUrl) return;

    const enqueuedEpoch = bgCropEpoch;
    pendingBgCropIds.add(page.id);

    const scheduleAfterPaint = (fn) => {
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(() => {
          if (typeof requestIdleCallback === "function") {
            requestIdleCallback(() => fn(), { timeout: 220 });
          } else {
            setTimeout(fn, 0);
          }
        });
      } else {
        setTimeout(fn, 0);
      }
    };

    bgCropQueue = bgCropQueue
      .then(
        () =>
          new Promise((resolve) => {
            let deferCount = 0;
            const runTask = async () => {
              if (
                bgCropEpoch !== enqueuedEpoch ||
                !state.pages.some((p) => p.id === page.id) ||
                PDFScan.getFilterSignature(page) !== enqueuedSig
              ) {
                pendingBgCropIds.delete(page.id);
                resolve();
                return;
              }
              if (
                (PDFScan.cropEditor && typeof PDFScan.cropEditor.isDragging === "function" && PDFScan.cropEditor.isDragging()) &&
                deferCount < 6
              ) {
                deferCount++;
                setTimeout(runTask, 80);
                return;
              }
              try {
                if (!state.isExporting) {
                  await applyCropAndUpdateThumbnail(page);
                  PDFScan.storage.scheduleDBSave();
                }
              } finally {
                pendingBgCropIds.delete(page.id);
                resolve();
              }
            };
            scheduleAfterPaint(runTask);
          }),
      )
      .catch(() => {
        pendingBgCropIds.delete(page.id);
      });
  }

  function syncRailActiveCard() {
    const list = DOM.pagesRailList;
    if (!list) return false;
    const items = list.querySelectorAll(".rail-item");
    if (items.length !== state.pages.length) return false;
    for (let i = 0; i < items.length; i++) {
      const el = items[i];
      el.classList.toggle("active", el.dataset.id === state.activePageId);
    }
    return true;
  }

  /** Switch active page immediately, then process any pending crop/shadow edits in background. */
  async function switchActivePage(nextPageId) {
    if (!nextPageId || state.activePageId === nextPageId) return;
    const seq = ++pageSwitchSeq;
    const prevPage = PDFScan.getActivePage();

    state.activePageId = nextPageId;
    if (!syncRailActiveCard()) {
      renderPagesRail();
    }
    try {
      await renderActivePageStage();
    } finally {
      if (prevPage && prevPage.id !== nextPageId) {
        enqueueBackgroundCropApply(prevPage);
      }
    }
    if (seq !== pageSwitchSeq) return;
    PDFScan.storage.scheduleDBSave();
  }

  /* ==========================================================================
     UNDO / REDO HISTORY
     ========================================================================== */
  function updateHistoryButtons() {
    if (DOM.undoBtn) DOM.undoBtn.disabled = !state.history.length;
    if (DOM.redoBtn) DOM.redoBtn.disabled = !state.future.length;
  }

  function captureHistorySnapshot() {
    return {
      activePageId: state.activePageId,
      stageMode: state.stageMode,
      defaultFilter: state.defaultFilter,
      defaultAdjustments: { ...state.defaultAdjustments },
      pages: state.pages.map((p) => ({
        id: p.id,
        name: p.name,
        size: p.size,
        mimeType: p.mimeType,
        rawBlob: p.rawBlob,
        width: p.width,
        height: p.height,
        rotation: p.rotation || 0,
        quad: PDFScan.cloneQuad(p.quad),
        autoQuad: p.autoQuad ? PDFScan.cloneQuad(p.autoQuad) : PDFScan.cloneQuad(p.quad),
        edgeConfidence: p.edgeConfidence || 0,
        edgeMethod: p.edgeMethod || "auto",
        filter: p.filter || CONSTANTS.DEFAULT_FILTER,
        adjustments: { ...(p.adjustments || CONSTANTS.DEFAULT_ADJUSTMENTS) },
        thumbUrl: p.thumbUrl || null,
        appliedSig: p.appliedSig || "",
        createdAt: p.createdAt || Date.now(),
      })),
    };
  }

  function pushHistorySnapshot(snapshot = null) {
    const snap = snapshot || captureHistorySnapshot();
    state.history.push(snap);
    if (state.history.length > MAX_HISTORY) {
      state.history.shift();
    }
    state.future.length = 0;
    updateHistoryButtons();
  }

  function clearHistory() {
    resetBackgroundCropQueue();
    state.history.length = 0;
    state.future.length = 0;
    updateHistoryButtons();
  }

  async function refreshPageThumbnailFast(page) {
    const warpKey = `${page.id}:${page.rotation || 0}:${PDFScan.getQuadSignature(page.quad)}`;
    const cachedWarp = lruGetCanvas(cache.warpedMap, warpKey);
    if (cachedWarp) {
      updateThumbnailFromWarped(page, cachedWarp, 260);
      return;
    }
    const src = await getRotatedSourceCanvas(page);
    updateThumbnailFromSource(page, src, 260);
  }

  async function restoreHistorySnapshot(snap) {
    if (!snap || !Array.isArray(snap.pages)) return;
    resetBackgroundCropQueue();
    state.pages = snap.pages.map((p) => ({
      ...p,
      quad: PDFScan.cloneQuad(p.quad),
      autoQuad: p.autoQuad ? PDFScan.cloneQuad(p.autoQuad) : PDFScan.cloneQuad(p.quad),
      adjustments: { ...(p.adjustments || CONSTANTS.DEFAULT_ADJUSTMENTS) },
    }));
    state.activePageId = snap.activePageId;
    state.stageMode = snap.stageMode === "preview" ? "preview" : "crop";
    state.defaultFilter = snap.defaultFilter || CONSTANTS.DEFAULT_FILTER;
    state.defaultAdjustments = { ...(snap.defaultAdjustments || CONSTANTS.DEFAULT_ADJUSTMENTS) };

    for (const p of state.pages) {
      if (p.appliedSig !== PDFScan.getFilterSignature(p) || !p.thumbUrl) {
        try {
          await refreshPageThumbnailFast(p);
        } catch (_) {}
      }
    }

    invalidateExport();
    updateHistoryButtons();
    renderPagesRail();
    await renderActivePageStage();
    PDFScan.storage.scheduleDBSave();
  }

  function runHistoryOp(isRedo) {
    historyChain = historyChain
      .then(async () => {
        const srcArr = isRedo ? state.future : state.history;
        const dstArr = isRedo ? state.history : state.future;
        if (!srcArr.length) return;
        const target = srcArr.pop();
        dstArr.push(captureHistorySnapshot());
        updateHistoryButtons();
        await restoreHistorySnapshot(target);
      })
      .catch((err) => {
        console.warn("[PDFScan] History op failed:", err);
      })
      .finally(() => {
        updateHistoryButtons();
      });
    return historyChain;
  }

  function undo() {
    return runHistoryOp(false);
  }

  function redo() {
    return runHistoryOp(true);
  }

  /* ==========================================================================
     PAGE INGESTION & AUTO EDGE GUESSING
     ========================================================================== */
  const IMAGE_EXT_RE = /\.(jpe?g|png|webp|bmp|gif|avif|tiff?)$/i;

  function isValidImageFile(file) {
    if (!file) return false;
    return (
      (file.type && file.type.startsWith("image/")) ||
      IMAGE_EXT_RE.test(file.name || "")
    );
  }

  async function ingestFiles(fileList, opts = {}) {
    const validFiles = Array.from(fileList || []).filter(isValidImageFile);
    if (!validFiles.length) {
      PDFScan.storage.showToast("Please select valid photo files (JPG, PNG, WEBP, etc.).", "error");
      return;
    }

    const hadPagesBefore = state.pages.length > 0;
    const preIngestSnap = hadPagesBefore ? captureHistorySnapshot() : null;
    const total = validFiles.length;
    if (total > 1 && DOM.loadingModalOverlay) {
      DOM.loadingModalOverlay.classList.add("active");
      if (DOM.loadingModalTitle) DOM.loadingModalTitle.textContent = "Analyzing Document Edges";
    }

    const addedIds = [];

    for (let i = 0; i < total; i++) {
      const file = validFiles[i];
      if (total > 1 && DOM.loadingModalOverlay) {
        if (DOM.loadingModalSub) DOM.loadingModalSub.textContent = `Detecting page corners (${i + 1}/${total})…`;
        const pct = Math.round(((i + 0.3) / total) * 100);
        if (DOM.progressFill) DOM.progressFill.style.width = `${pct}%`;
        if (DOM.loadingPct) DOM.loadingPct.textContent = `${pct}%`;
      }

      try {
        const ingested = await PDFScan.imageProcessor.ingestImageFile(file);
        const det = PDFScan.edgeDetector.detectDocumentQuad(ingested.canvas, 260);

        const pageId = `pg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const page = {
          id: pageId,
          name: file.name || `Page_${state.pages.length + 1}.jpg`,
          size: ingested.rawBlob.size || file.size,
          mimeType: ingested.mimeType || "image/jpeg",
          rawBlob: ingested.rawBlob,
          width: ingested.width,
          height: ingested.height,
          rotation: 0,
          quad: PDFScan.cloneQuad(det.quad),
          autoQuad: PDFScan.cloneQuad(det.quad),
          edgeConfidence: det.confidence,
          edgeMethod: det.method,
          filter: state.defaultFilter || CONSTANTS.DEFAULT_FILTER,
          adjustments: { ...state.defaultAdjustments },
          thumbUrl: null,
          createdAt: Date.now(),
        };

        // Cache initial source & compute refined preview thumbnail
        PDFScan.lruSet(cache.sourceMap, `${pageId}:0`, ingested.canvas);
        updateThumbnailFromSource(page, ingested.canvas, 260);

        state.pages.push(page);
        addedIds.push(pageId);
      } catch (err) {
        console.error("[PDFScan] Failed to ingest file:", file.name, err);
        PDFScan.storage.showToast(`Could not load "${file.name || "image"}".`, "error");
      }
    }

    if (total > 1 && DOM.loadingModalOverlay) {
      DOM.loadingModalOverlay.classList.remove("active");
    }

    if (!addedIds.length) return;

    if (hadPagesBefore && preIngestSnap) {
      pushHistorySnapshot(preIngestSnap);
    } else {
      clearHistory();
    }

    state.activePageId = addedIds[0];
    if (!opts.keepCurrentStage) {
      // Open directly in interactive edge-adjustment mode so user can review/overwrite guessed corners!
      state.stageMode = "crop";
    }
    invalidateExport();
    showStudio();
    renderPagesRail();
    await renderActivePageStage();
    PDFScan.storage.scheduleDBSave();

    const firstAdded = state.pages.find((p) => p.id === addedIds[0]);
    if (firstAdded && !opts.silent) {
      const msg =
        firstAdded.edgeMethod === "inset-fallback"
          ? "Photo loaded — drag any corner handle to mark the page edges."
          : `Detected page edges automatically! Drag corners to fine-tune or click Apply Crop.`;
      PDFScan.storage.showToast(msg, "info", 3800);
    }
  }

  /* ==========================================================================
     STUDIO VISIBILITY & MODE SWITCHING
     ========================================================================== */
  function showStudio() {
    if (DOM.uploadZone) DOM.uploadZone.style.display = "none";
    if (DOM.scannerStudio) DOM.scannerStudio.classList.add("active");
    updateStudioCounts();
    syncExportControlsFromState();
  }

  function showUploadScreen() {
    if (DOM.scannerStudio) DOM.scannerStudio.classList.remove("active");
    if (DOM.uploadZone) DOM.uploadZone.style.display = "block";
    if (DOM.directDownloadBar) DOM.directDownloadBar.style.display = "none";
  }

  function updateStudioCounts() {
    const count = state.pages.length;
    if (DOM.studioPageCountPill) {
      DOM.studioPageCountPill.textContent = `${count} Page${count === 1 ? "" : "s"}`;
    }
    const idx = state.pages.findIndex((p) => p.id === state.activePageId);
    if (DOM.pageNavIndicator) {
      DOM.pageNavIndicator.textContent = count ? `Page ${idx + 1} of ${count}` : "Page 0 of 0";
    }
    if (DOM.prevPageBtn) DOM.prevPageBtn.disabled = idx <= 0;
    if (DOM.nextPageBtn) DOM.nextPageBtn.disabled = idx < 0 || idx >= count - 1;
  }

  function invalidateExport() {
    state.isConversionComplete = false;
    state.lastPdfBlob = null;
    if (state.lastPdfUrl) {
      try {
        URL.revokeObjectURL(state.lastPdfUrl);
      } catch (_) {}
      state.lastPdfUrl = null;
    }
    if (DOM.directDownloadBar) DOM.directDownloadBar.style.display = "none";
    if (DOM.exportPdfBtnText) DOM.exportPdfBtnText.textContent = "Save & Download PDF";
  }

  async function setStageMode(mode) {
    state.stageMode = mode === "preview" ? "preview" : "crop";
    await renderActivePageStage();
    PDFScan.storage.scheduleDBSave();
  }

  async function renderActivePageStage() {
    const page = PDFScan.getActivePage();
    if (!page) return;

    updateStudioCounts();
    syncFilterControlsFromPage(page);

    const isCrop = state.stageMode === "crop";
    DOM.modeCropBtn?.classList.toggle("active", isCrop);
    DOM.modePreviewBtn?.classList.toggle("active", !isCrop);
    DOM.modeCropBtn?.setAttribute("aria-selected", String(isCrop));
    DOM.modePreviewBtn?.setAttribute("aria-selected", String(!isCrop));

    if (DOM.cropStageWrap) DOM.cropStageWrap.style.display = isCrop ? "flex" : "none";
    if (DOM.cropToolbar) DOM.cropToolbar.style.display = isCrop ? "flex" : "none";
    if (DOM.previewStageWrap) DOM.previewStageWrap.style.display = isCrop ? "none" : "flex";

    if (isCrop) {
      PDFScan.releaseCanvas(DOM.previewCanvas);
      PDFScan.releaseCanvas(DOM.compareOriginalCanvas);
      await PDFScan.cropEditor.loadPageIntoCropEditor(page);
    } else {
      if (PDFScan.cropEditor && typeof PDFScan.cropEditor.releaseDisplayCache === "function") {
        PDFScan.cropEditor.releaseDisplayCache();
      }
      await renderPreviewStage(page);
    }
  }

  async function renderPreviewStage(page) {
    if (!page || !DOM.previewCanvas) return;
    state.isProcessingPage = true;
    try {
      const enhanced = await getEnhancedPreviewCanvas(page);
      if (!state.pages.some((p) => p.id === page.id) || !enhanced || !enhanced.width || !enhanced.height) {
        return;
      }
      const wrap = DOM.previewCanvasWrap;
      const stageRect = DOM.previewStageWrap
        ? DOM.previewStageWrap.getBoundingClientRect()
        : { width: 700, height: 520 };

      const isCompact = window.innerWidth <= 640;
      const availW = Math.max(220, Math.floor(stageRect.width - (isCompact ? 20 : 40)));
      const maxH = isCompact
        ? Math.max(240, Math.min(480, Math.floor(window.innerHeight * 0.56)))
        : Math.max(320, Math.min(620, Math.floor(window.innerHeight * 0.62)));
      const baseScale = Math.min(availW / enhanced.width, maxH / enhanced.height, 1.4);
      const cssW = Math.max(80, Math.round(enhanced.width * baseScale));
      const cssH = Math.max(80, Math.round(enhanced.height * baseScale));
      const dpr = Math.min(2, window.devicePixelRatio || 1);

      const pCanvas = DOM.previewCanvas;
      pCanvas.style.width = cssW + "px";
      pCanvas.style.height = cssH + "px";
      pCanvas.width = Math.round(cssW * dpr);
      pCanvas.height = Math.round(cssH * dpr);
      const pCtx = pCanvas.getContext("2d");
      pCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      pCtx.imageSmoothingEnabled = true;
      pCtx.imageSmoothingQuality = "high";
      pCtx.drawImage(enhanced, 0, 0, cssW, cssH);

      if (wrap) {
        wrap.style.width = cssW + "px";
        wrap.style.height = cssH + "px";
      }

      // Update active page rail thumbnail only if signature changed or thumbnail is missing
      const currentSig = PDFScan.getFilterSignature(page);
      if (page.appliedSig !== currentSig || !page.thumbUrl) {
        const thumbUrl = PDFScan.imageProcessor.generateThumbnailDataUrl(enhanced, 220);
        if (thumbUrl) {
          applyPageThumbResult(page, thumbUrl, currentSig);
        }
      }

      // Render Before/After original comparison overlay if toggled on
      await renderCompareOverlay(page, cssW, cssH, dpr);
    } catch (err) {
      console.error("[PDFScan] Preview render error:", err);
      PDFScan.storage.showToast("Could not render scan preview.", "error");
    } finally {
      state.isProcessingPage = false;
    }
  }

  async function renderCompareOverlay(page, cssW, cssH, dpr) {
    const origCanvas = DOM.compareOriginalCanvas;
    const line = DOM.compareSplitLine;
    const btn = DOM.compareSplitBtn;
    if (!origCanvas || !line) return;

    const active = Boolean(state.compareSplitActive);
    btn?.classList.toggle("active", active);
    origCanvas.style.display = active ? "block" : "none";
    line.style.display = active ? "flex" : "none";
    if (!active) {
      PDFScan.releaseCanvas(origCanvas);
      origCanvas.style.clipPath = "";
      return;
    }

    const warped = await getWarpedPreviewCanvas(page);
    origCanvas.style.width = cssW + "px";
    origCanvas.style.height = cssH + "px";
    origCanvas.width = Math.round(cssW * dpr);
    origCanvas.height = Math.round(cssH * dpr);
    const ctx = origCanvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.drawImage(warped, 0, 0, cssW, cssH);

    updateCompareSplitClip();
  }

  function updateCompareSplitClip() {
    const origCanvas = DOM.compareOriginalCanvas;
    const line = DOM.compareSplitLine;
    if (!origCanvas || !line || !state.compareSplitActive) return;
    const pct = Math.max(5, Math.min(95, Math.round(state.compareSplitPos * 1000) / 10));
    // Left side shows Original (before shadow removal), Right side shows Refined Output
    origCanvas.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
    line.style.left = `${pct}%`;
  }

  /* ==========================================================================
     FILMSTRIP / PAGES RAIL
     ========================================================================== */
  function renderPagesRail() {
    const list = DOM.pagesRailList;
    if (!list) return;

    const existing = list.children;
    if (existing.length === state.pages.length && state.pages.length > 0) {
      let sameOrder = true;
      for (let i = 0; i < state.pages.length; i++) {
        if (existing[i].dataset.id !== state.pages[i].id) {
          sameOrder = false;
          break;
        }
      }
      if (sameOrder) {
        const lastIdx = state.pages.length - 1;
        for (let i = 0; i < state.pages.length; i++) {
          const page = state.pages[i];
          const card = existing[i];
          card.classList.toggle("active", page.id === state.activePageId);
          const numEl = card.querySelector(".rail-num");
          if (numEl) numEl.textContent = String(i + 1);
          const upBtn = card.querySelector(".move-up");
          if (upBtn) upBtn.disabled = i === 0;
          const dnBtn = card.querySelector(".move-down");
          if (dnBtn) dnBtn.disabled = i === lastIdx;
          const img = card.querySelector("img");
          const sigKey = page.appliedSig || page.thumbUrl || "";
          if (img && page.thumbUrl && img.dataset.thumbSig !== sigKey) {
            img.src = page.thumbUrl;
            img.dataset.thumbSig = sigKey;
          }
        }
        return;
      }
    }

    list.innerHTML = "";

    state.pages.forEach((page, idx) => {
      const card = document.createElement("div");
      card.className = `rail-item${page.id === state.activePageId ? " active" : ""}`;
      card.dataset.id = page.id;
      card.setAttribute("draggable", "true");

      const imgWrap = document.createElement("div");
      imgWrap.className = "rail-thumb-wrap";
      const img = document.createElement("img");
      img.alt = `Scanned Page ${idx + 1}`;
      img.loading = "lazy";
      if (page.thumbUrl) {
        img.src = page.thumbUrl;
        img.dataset.thumbSig = page.appliedSig || page.thumbUrl;
      }
      imgWrap.appendChild(img);

      const badge = document.createElement("span");
      badge.className = "rail-num";
      badge.textContent = String(idx + 1);
      imgWrap.appendChild(badge);

      const meta = document.createElement("div");
      meta.className = "rail-actions";

      const mkBtn = (cls, title, svg, onClick, disabled = false) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `rail-act-btn ${cls}`;
        b.title = title;
        b.setAttribute("aria-label", title);
        b.disabled = disabled;
        b.innerHTML = svg;
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          onClick();
        });
        return b;
      };

      meta.appendChild(
        mkBtn(
          "move-up",
          "Move page earlier",
          `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="15 18 9 12 15 6"/></svg>`,
          () => movePage(page.id, -1),
          idx === 0,
        ),
      );
      meta.appendChild(
        mkBtn(
          "move-down",
          "Move page later",
          `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="9 18 15 12 9 6"/></svg>`,
          () => movePage(page.id, 1),
          idx === state.pages.length - 1,
        ),
      );
      meta.appendChild(
        mkBtn(
          "rotate",
          "Rotate page 90°",
          `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>`,
          () => rotatePage(page.id, 90),
        ),
      );
      meta.appendChild(
        mkBtn(
          "delete",
          "Delete page",
          `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
          () => deletePage(page.id),
        ),
      );

      card.appendChild(imgWrap);
      card.appendChild(meta);

      card.addEventListener("click", () => {
        switchActivePage(page.id);
      });

      // Drag and drop reordering
      card.addEventListener("dragstart", (e) => {
        dragSrcPageId = page.id;
        card.classList.add("dragging");
        if (e.dataTransfer) e.dataTransfer.setData("text/plain", page.id);
      });
      card.addEventListener("dragend", () => {
        dragSrcPageId = null;
        card.classList.remove("dragging");
        list.querySelectorAll(".rail-item").forEach((el) => el.classList.remove("drop-target"));
      });
      card.addEventListener("dragover", (e) => e.preventDefault());
      card.addEventListener("dragenter", (e) => {
        e.preventDefault();
        if (dragSrcPageId && dragSrcPageId !== page.id) card.classList.add("drop-target");
      });
      card.addEventListener("dragleave", () => card.classList.remove("drop-target"));
      card.addEventListener("drop", (e) => {
        e.preventDefault();
        card.classList.remove("drop-target");
        const srcId = dragSrcPageId || e.dataTransfer?.getData("text/plain");
        if (srcId && srcId !== page.id) {
          reorderPages(srcId, page.id);
        }
      });

      list.appendChild(card);
    });
  }

  function reorderPages(srcId, targetId) {
    const fromIdx = state.pages.findIndex((p) => p.id === srcId);
    const toIdx = state.pages.findIndex((p) => p.id === targetId);
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
    pushHistorySnapshot();
    const [moved] = state.pages.splice(fromIdx, 1);
    state.pages.splice(toIdx, 0, moved);
    invalidateExport();
    renderPagesRail();
    updateStudioCounts();
    PDFScan.storage.scheduleDBSave();
  }

  function movePage(pageId, delta) {
    const idx = state.pages.findIndex((p) => p.id === pageId);
    const next = idx + delta;
    if (idx < 0 || next < 0 || next >= state.pages.length) return;
    pushHistorySnapshot();
    const [moved] = state.pages.splice(idx, 1);
    state.pages.splice(next, 0, moved);
    invalidateExport();
    renderPagesRail();
    updateStudioCounts();
    PDFScan.storage.scheduleDBSave();
  }

  function rotatePage(pageId, deltaDeg) {
    rotateChain = rotateChain
      .then(async () => {
        const page = state.pages.find((p) => p.id === pageId);
        if (!page) return;
        pushHistorySnapshot();

        const prevRot = page.rotation || 0;
        const nextRot = ((prevRot + deltaDeg) % 360 + 360) % 360;
        const prevKey = `${page.id}:${prevRot}`;
        const nextKey = `${page.id}:${nextRot}`;
        const prevCanvas = lruGetCanvas(cache.sourceMap, prevKey);
        const existingNext = lruGetCanvas(cache.sourceMap, nextKey);

        page.rotation = nextRot;
        page.quad = PDFScan.imageProcessor.rotateNormalizedQuad(page.quad, deltaDeg);
        if (page.autoQuad) {
          page.autoQuad = PDFScan.imageProcessor.rotateNormalizedQuad(page.autoQuad, deltaDeg);
        }

        if (existingNext) {
          // Drop stale rotations so each page occupies at most one slot in sourceMap
          PDFScan.clearDerivedPageCache(page.id);
          for (const [k, v] of Array.from(cache.sourceMap.entries())) {
            if (k.startsWith(page.id + ":") && k !== nextKey) {
              cache.sourceMap.delete(k);
              PDFScan.releaseCanvas(v);
            }
          }
        } else if (prevCanvas) {
          const rotated = PDFScan.imageProcessor.rotateCanvas(prevCanvas, deltaDeg);
          PDFScan.clearPageCache(page.id);
          PDFScan.lruSet(cache.sourceMap, nextKey, rotated);
        } else {
          PDFScan.clearPageCache(page.id);
        }

        invalidateExport();

        // Update thumbnail cleanly (and refresh rail in-place without rebuilding DOM)
        try {
          const src = await getRotatedSourceCanvas(page);
          updateThumbnailFromSource(page, src, 260);
        } catch (_) {}

        renderPagesRail();
        if (state.activePageId === page.id) {
          await renderActivePageStage();
        }
        PDFScan.storage.scheduleDBSave();
      })
      .catch((err) => {
        console.warn("[PDFScan] Rotate op failed:", err);
      });
    return rotateChain;
  }

  async function deletePage(pageId) {
    const idx = state.pages.findIndex((p) => p.id === pageId);
    if (idx < 0) return;
    if (state.pages.length > 1) {
      pushHistorySnapshot();
    } else {
      clearHistory();
    }
    pendingBgCropIds.delete(pageId);
    state.pages.splice(idx, 1);
    PDFScan.clearPageCache(pageId);
    invalidateExport();

    if (!state.pages.length) {
      state.activePageId = null;
      resetBackgroundCropQueue();
      PDFScan.clearAllCaches();
      PDFScan.releaseCanvas(DOM.previewCanvas);
      PDFScan.releaseCanvas(DOM.compareOriginalCanvas);
      showUploadScreen();
      await PDFScan.storage.clearSessionFromDB();
      PDFScan.storage.showToast("All pages cleared.", "info");
      return;
    }

    if (state.activePageId === pageId) {
      state.activePageId = state.pages[Math.min(idx, state.pages.length - 1)].id;
    }
    renderPagesRail();
    await renderActivePageStage();
    PDFScan.storage.scheduleDBSave();
  }

  /* ==========================================================================
     FILTER & EXPORT SETTINGS BINDING
     ========================================================================== */
  const FILTER_PRESETS = {
    magic: { shadowRemoval: 88, contrast: 12, brightness: 4, sharpness: 35 },
    crisp: { shadowRemoval: 95, contrast: 22, brightness: 8, sharpness: 50 },
    grayscale: { shadowRemoval: 90, contrast: 16, brightness: 5, sharpness: 35 },
    bw: { shadowRemoval: 92, contrast: 18, brightness: 4, sharpness: 30 },
    original: { shadowRemoval: 0, contrast: 0, brightness: 0, sharpness: 0 },
  };

  function syncFilterControlsFromPage(page) {
    if (!page) return;
    const adj = page.adjustments || CONSTANTS.DEFAULT_ADJUSTMENTS;

    DOM.filterChipsGrid?.querySelectorAll(".filter-chip").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.filter === page.filter);
    });

    if (DOM.shadowSlider) {
      DOM.shadowSlider.value = adj.shadowRemoval;
      DOM.shadowSlider.disabled = page.filter === "original";
    }
    if (DOM.shadowVal) DOM.shadowVal.textContent = `${adj.shadowRemoval}%`;

    if (DOM.contrastSlider) DOM.contrastSlider.value = adj.contrast;
    if (DOM.contrastVal) DOM.contrastVal.textContent = `${adj.contrast > 0 ? "+" : ""}${adj.contrast}`;

    if (DOM.brightnessSlider) DOM.brightnessSlider.value = adj.brightness;
    if (DOM.brightnessVal) DOM.brightnessVal.textContent = `${adj.brightness > 0 ? "+" : ""}${adj.brightness}`;

    if (DOM.sharpnessSlider) DOM.sharpnessSlider.value = adj.sharpness;
    if (DOM.sharpnessVal) DOM.sharpnessVal.textContent = `${adj.sharpness}%`;
  }

  function syncExportControlsFromState() {
    if (DOM.pdfFileName) DOM.pdfFileName.value = state.exportOptions.fileName;
  }

  function schedulePreviewRefresh() {
    clearTimeout(sliderDebounceTimer);
    sliderDebounceTimer = setTimeout(async () => {
      const page = PDFScan.getActivePage();
      if (!page) return;
      invalidateExport();
      if (state.stageMode === "crop") {
        // Switch automatically to preview if user tweaks enhancement filters while inspecting
        state.stageMode = "preview";
      }
      await renderActivePageStage();
      PDFScan.storage.scheduleDBSave();
    }, 110);
  }

  async function restoreWorkspaceFromState() {
    if (!state.pages.length) return;
    // Rebuild thumbnails cleanly
    for (const page of state.pages) {
      try {
        const src = await getRotatedSourceCanvas(page);
        updateThumbnailFromSource(page, src, 260);
      } catch (_) {}
    }
    clearHistory();
    showStudio();
    renderPagesRail();
    await renderActivePageStage();
  }

  function initControlEvents() {
    // Upload & Drag/Drop & Paste
    const triggerUpload = () => {
      if (DOM.fileInput) {
        DOM.fileInput.value = "";
        DOM.fileInput.click();
      }
    };

    if (DOM.uploadZone) {
      DOM.uploadZone.addEventListener("click", (e) => {
        if (
          e.target.closest("button") ||
          e.target.closest("label") ||
          e.target.closest("input")
        ) {
          return;
        }
        triggerUpload();
      });
      DOM.uploadZone.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          triggerUpload();
        }
      });
      ["dragenter", "dragover"].forEach((ev) => {
        DOM.uploadZone.addEventListener(ev, (e) => {
          e.preventDefault();
          e.stopPropagation();
          DOM.uploadZone.classList.add("is-dragover");
        });
      });
      ["dragleave", "drop"].forEach((ev) => {
        DOM.uploadZone.addEventListener(ev, (e) => {
          e.preventDefault();
          e.stopPropagation();
          DOM.uploadZone.classList.remove("is-dragover");
        });
      });
      DOM.uploadZone.addEventListener("drop", (e) => {
        e.preventDefault();
        if (e.dataTransfer?.files?.length) {
          ingestFiles(e.dataTransfer.files);
        }
      });
    }

    // Also allow dropping anywhere inside studio to append pages
    if (DOM.scannerStudio) {
      DOM.scannerStudio.addEventListener("dragover", (e) => e.preventDefault());
      DOM.scannerStudio.addEventListener("drop", (e) => {
        if (e.dataTransfer?.files?.length) {
          e.preventDefault();
          ingestFiles(e.dataTransfer.files);
        }
      });
    }

    DOM.fileInput?.addEventListener("change", (e) => {
      if (e.target.files?.length) ingestFiles(e.target.files);
    });
    DOM.cameraInput?.addEventListener("change", (e) => {
      if (e.target.files?.length) ingestFiles(e.target.files);
    });
    DOM.addMoreUploadBtn?.addEventListener("click", triggerUpload);
    DOM.railAddPageBtn?.addEventListener("click", triggerUpload);

    document.addEventListener("paste", (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const files = [];
      for (const item of items) {
        if (item.kind === "file") {
          const f = item.getAsFile();
          if (isValidImageFile(f)) files.push(f);
        }
      }
      if (files.length) ingestFiles(files);
    });

    // Mode Tabs, History & Crop Quick Actions
    DOM.modeCropBtn?.addEventListener("click", () => setStageMode("crop"));
    DOM.modePreviewBtn?.addEventListener("click", () => setStageMode("preview"));
    DOM.editCornersBtn?.addEventListener("click", () => setStageMode("crop"));
    DOM.applyCropBtn?.addEventListener("click", () => setStageMode("preview"));
    DOM.undoBtn?.addEventListener("click", undo);
    DOM.redoBtn?.addEventListener("click", redo);

    document.addEventListener("keydown", (e) => {
      if (!DOM.scannerStudio?.classList.contains("active")) return;
      if (DOM.cameraModal?.classList.contains("active")) return;
      if (document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) {
        if (DOM.undoBtn && !DOM.undoBtn.disabled) {
          e.preventDefault();
          undo();
        }
      } else if (k === "y" || (k === "z" && e.shiftKey)) {
        if (DOM.redoBtn && !DOM.redoBtn.disabled) {
          e.preventDefault();
          redo();
        }
      }
    });

    DOM.autoDetectBtn?.addEventListener("click", async () => {
      const page = PDFScan.getActivePage();
      if (!page) return;
      const src = await getRotatedSourceCanvas(page);
      const det = PDFScan.edgeDetector.detectDocumentQuad(src, 260);
      if (PDFScan.getQuadSignature(det.quad) !== PDFScan.getQuadSignature(page.quad)) {
        pushHistorySnapshot();
      }
      page.quad = PDFScan.cloneQuad(det.quad);
      page.autoQuad = PDFScan.cloneQuad(det.quad);
      page.edgeConfidence = det.confidence;
      page.edgeMethod = det.method;
      PDFScan.clearDerivedPageCache(page.id);
      invalidateExport();
      PDFScan.cropEditor.render();
      PDFScan.storage.scheduleDBSave();
      PDFScan.storage.showToast("Re-detected document edges!", "success", 2000);
    });

    DOM.fullPageBtn?.addEventListener("click", () => {
      const page = PDFScan.getActivePage();
      if (!page) return;
      const nextQuad = PDFScan.edgeDetector.defaultInsetQuad(0.0);
      if (PDFScan.getQuadSignature(nextQuad) !== PDFScan.getQuadSignature(page.quad)) {
        pushHistorySnapshot();
      }
      page.quad = nextQuad;
      page.edgeMethod = "manual";
      PDFScan.clearDerivedPageCache(page.id);
      invalidateExport();
      PDFScan.cropEditor.render();
      PDFScan.storage.scheduleDBSave();
    });

    DOM.rotateLeftBtn?.addEventListener("click", () => {
      const page = PDFScan.getActivePage();
      if (page) rotatePage(page.id, -90);
    });
    DOM.rotateRightBtn?.addEventListener("click", () => {
      const page = PDFScan.getActivePage();
      if (page) rotatePage(page.id, 90);
    });

    // Page Navigation
    const stepActivePage = (delta) => {
      const idx = state.pages.findIndex((p) => p.id === state.activePageId);
      const nextIdx = idx + delta;
      if (idx < 0 || nextIdx < 0 || nextIdx >= state.pages.length) return false;
      switchActivePage(state.pages[nextIdx].id);
      return true;
    };

    DOM.prevPageBtn?.addEventListener("click", () => stepActivePage(-1));
    DOM.nextPageBtn?.addEventListener("click", () => stepActivePage(1));

    DOM.previewRotateBtn?.addEventListener("click", () => {
      const page = PDFScan.getActivePage();
      if (page) rotatePage(page.id, 90);
    });
    DOM.previewDeleteBtn?.addEventListener("click", () => {
      const page = PDFScan.getActivePage();
      if (page) deletePage(page.id);
    });

    // Before/After Shadow Comparison Split Slider
    DOM.compareSplitBtn?.addEventListener("click", async () => {
      state.compareSplitActive = !state.compareSplitActive;
      const page = PDFScan.getActivePage();
      if (page && state.stageMode === "preview") {
        await renderActivePageStage();
      }
    });

    if (DOM.compareSplitLine) {
      let draggingSplit = false;
      let splitWrapRect = null;
      let splitRafId = 0;
      let pendingClientX = 0;

      const applyClientX = (clientX) => {
        const rect = splitWrapRect && splitWrapRect.width > 0 ? splitWrapRect : DOM.previewCanvasWrap?.getBoundingClientRect();
        if (!rect) return;
        state.compareSplitPos = Math.max(
          0.05,
          Math.min(0.95, (clientX - rect.left) / Math.max(1, rect.width)),
        );
        updateCompareSplitClip();
      };

      DOM.compareSplitLine.addEventListener("pointerdown", (e) => {
        draggingSplit = true;
        splitWrapRect = DOM.previewCanvasWrap ? DOM.previewCanvasWrap.getBoundingClientRect() : null;
        DOM.compareSplitLine.setPointerCapture(e.pointerId);
        e.preventDefault();
      });
      DOM.compareSplitLine.addEventListener("pointermove", (e) => {
        if (!draggingSplit) return;
        pendingClientX = e.clientX;
        if (splitRafId) return;
        splitRafId = requestAnimationFrame(() => {
          splitRafId = 0;
          if (draggingSplit) applyClientX(pendingClientX);
        });
      });
      const stopSplit = () => {
        draggingSplit = false;
        splitWrapRect = null;
        if (splitRafId) {
          cancelAnimationFrame(splitRafId);
          splitRafId = 0;
        }
      };
      DOM.compareSplitLine.addEventListener("pointerup", stopSplit);
      DOM.compareSplitLine.addEventListener("pointercancel", stopSplit);
    }

    // Horizontal Swipe Left / Right on Image Preview Canvas to Navigate Next / Previous Photo
    const previewViewport =
      DOM.previewStageWrap?.querySelector(".preview-scroll-viewport") || DOM.previewCanvasWrap;
    if (previewViewport) {
      let swipeSnapTimer = null;
      const swipe = {
        active: false,
        id: null,
        startX: 0,
        startY: 0,
        startAt: 0,
        dx: 0,
        dy: 0,
        locked: null,
      };

      const clearWrapStyles = () => {
        const wrap = DOM.previewCanvasWrap;
        if (!wrap) return;
        wrap.style.transition = "";
        wrap.style.transform = "";
        wrap.style.opacity = "";
      };

      const resetSwipeVisual = (instant) => {
        const wrap = DOM.previewCanvasWrap;
        if (!wrap) return;
        if (swipeSnapTimer) {
          clearTimeout(swipeSnapTimer);
          swipeSnapTimer = null;
        }
        if (instant || !wrap.style.transform) {
          clearWrapStyles();
          return;
        }
        wrap.style.transition = "transform 0.18s ease-out, opacity 0.18s ease-out";
        wrap.style.transform = "translate3d(0, 0, 0)";
        wrap.style.opacity = "";
        swipeSnapTimer = setTimeout(clearWrapStyles, 200);
      };

      previewViewport.addEventListener("pointerdown", (e) => {
        if (e.isPrimary === false) {
          // Second finger touched (pinch/zoom): cancel any single-finger swipe
          if (swipe.active) {
            swipe.active = false;
            resetSwipeVisual(false);
          }
          return;
        }
        if (state.stageMode !== "preview" || state.pages.length < 2) return;
        if (e.button !== undefined && e.button !== 0) return;
        if (e.target && e.target.closest && e.target.closest("#compareSplitLine")) return;
        if (previewViewport.scrollWidth > previewViewport.clientWidth + 4) return;

        if (swipeSnapTimer) {
          clearTimeout(swipeSnapTimer);
          swipeSnapTimer = null;
        }
        clearWrapStyles();

        swipe.active = true;
        swipe.id = e.pointerId;
        swipe.startX = e.clientX;
        swipe.startY = e.clientY;
        swipe.startAt = performance.now();
        swipe.dx = 0;
        swipe.dy = 0;
        swipe.locked = null;
      });

      window.addEventListener("pointermove", (e) => {
        if (!swipe.active || e.pointerId !== swipe.id) return;
        const dx = e.clientX - swipe.startX;
        const dy = e.clientY - swipe.startY;
        swipe.dx = dx;
        swipe.dy = dy;

        if (!swipe.locked) {
          if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
          if (Math.abs(dy) > Math.abs(dx) * 1.1) {
            swipe.active = false;
            resetSwipeVisual(true);
            return;
          }
          swipe.locked = "x";
        }

        const wrap = DOM.previewCanvasWrap;
        if (!wrap) return;
        const idx = state.pages.findIndex((p) => p.id === state.activePageId);
        const atEdge = (dx > 0 && idx <= 0) || (dx < 0 && idx >= state.pages.length - 1);
        const shift = atEdge
          ? Math.max(-28, Math.min(28, dx * 0.25))
          : Math.max(-72, Math.min(72, dx * 0.45));

        wrap.style.transition = "none";
        wrap.style.transform = `translate3d(${shift}px, 0, 0)`;
        wrap.style.opacity = atEdge ? "" : String(Math.max(0.78, 1 - Math.abs(shift) * 0.0025));
      });

      const finishSwipe = (e) => {
        if (!swipe.active || e.pointerId !== swipe.id) return;
        const { dx, locked, startAt } = swipe;
        swipe.active = false;
        swipe.id = null;

        let didSwitch = false;
        if (e.type === "pointerup" && locked === "x" && state.stageMode === "preview") {
          const threshold = performance.now() - startAt < 260 ? 34 : 52;
          if (Math.abs(dx) >= threshold) {
            didSwitch = stepActivePage(dx < 0 ? 1 : -1);
          }
        }
        resetSwipeVisual(didSwitch);
      };

      window.addEventListener("pointerup", finishSwipe);
      window.addEventListener("pointercancel", finishSwipe);
    }

    // Filter Chips
    DOM.filterChipsGrid?.addEventListener("click", async (e) => {
      const chip = e.target.closest(".filter-chip");
      if (!chip) return;
      const filterName = chip.dataset.filter;
      const page = PDFScan.getActivePage();
      if (!page || !FILTER_PRESETS[filterName]) return;

      const preset = FILTER_PRESETS[filterName];
      const changed =
        page.filter !== filterName ||
        JSON.stringify(page.adjustments) !== JSON.stringify(preset);
      if (changed) pushHistorySnapshot();

      page.filter = filterName;
      page.adjustments = { ...preset };
      state.defaultFilter = filterName;
      state.defaultAdjustments = { ...preset };

      syncFilterControlsFromPage(page);
      invalidateExport();
      if (state.stageMode === "crop") state.stageMode = "preview";
      await renderActivePageStage();
      PDFScan.storage.scheduleDBSave();
    });

    // Fine-Tune Sliders
    let sliderStartSnapshot = null;
    let sliderStartSig = "";
    const commitSliderHistory = () => {
      if (!sliderStartSnapshot) return;
      const page = PDFScan.getActivePage();
      if (page && PDFScan.getFilterSignature(page) !== sliderStartSig) {
        pushHistorySnapshot(sliderStartSnapshot);
      }
      sliderStartSnapshot = null;
      sliderStartSig = "";
    };
    const bindSlider = (el, key) => {
      if (!el) return;
      const captureStart = () => {
        if (sliderStartSnapshot) return;
        const page = PDFScan.getActivePage();
        if (!page) return;
        sliderStartSnapshot = captureHistorySnapshot();
        sliderStartSig = PDFScan.getFilterSignature(page);
      };
      el.addEventListener("pointerdown", captureStart);
      el.addEventListener("keydown", captureStart);
      el.addEventListener("input", () => {
        captureStart();
        const page = PDFScan.getActivePage();
        if (!page) return;
        page.adjustments[key] = parseInt(el.value, 10) || 0;
        syncFilterControlsFromPage(page);
        schedulePreviewRefresh();
      });
      el.addEventListener("change", commitSliderHistory);
    };
    bindSlider(DOM.shadowSlider, "shadowRemoval");
    bindSlider(DOM.contrastSlider, "contrast");
    bindSlider(DOM.brightnessSlider, "brightness");
    bindSlider(DOM.sharpnessSlider, "sharpness");

    DOM.applyAllFiltersBtn?.addEventListener("click", async () => {
      const btn = DOM.applyAllFiltersBtn;
      const active = PDFScan.getActivePage();
      if (!active || !btn || btn.disabled) return;
      pushHistorySnapshot();

      const labelEl = btn.querySelector(".btn-label");
      const defaultLabel = labelEl ? labelEl.textContent : "Apply to All Pages";
      const setLabel = (txt) => {
        if (labelEl) labelEl.textContent = txt;
      };
      const yieldToPaint = () =>
        new Promise((resolve) => {
          if (typeof requestAnimationFrame === "function") {
            requestAnimationFrame(() => setTimeout(resolve, 0));
          } else {
            setTimeout(resolve, 0);
          }
        });

      btn.disabled = true;
      btn.classList.add("is-loading");
      btn.setAttribute("aria-busy", "true");
      setLabel(state.pages.length > 1 ? `Applying 1/${state.pages.length}…` : "Applying…");

      try {
        await yieldToPaint();
        const total = state.pages.length;
        const validPreviewKeys = new Set();
        for (let i = 0; i < total; i++) {
          const p = state.pages[i];
          if (total > 1) setLabel(`Applying ${i + 1}/${total}…`);
          p.filter = active.filter;
          p.adjustments = { ...active.adjustments };
          validPreviewKeys.add(`${p.id}:${PDFScan.getFilterSignature(p)}`);
          try {
            await refreshPageThumbnailFast(p);
          } catch (_) {}
          if (i < total - 1) await yieldToPaint();
        }
        for (const [k, v] of Array.from(cache.previewMap.entries())) {
          if (!validPreviewKeys.has(k)) {
            cache.previewMap.delete(k);
            PDFScan.releaseCanvas(v);
          }
        }
        invalidateExport();
        renderPagesRail();
        if (state.stageMode === "preview") await renderActivePageStage();
        PDFScan.storage.scheduleDBSave();
        PDFScan.storage.showToast(`Applied "${active.filter}" look to all ${state.pages.length} page(s)!`, "success");
      } finally {
        btn.disabled = false;
        btn.classList.remove("is-loading");
        btn.removeAttribute("aria-busy");
        setLabel(defaultLabel);
      }
    });

    DOM.resetFiltersBtn?.addEventListener("click", async () => {
      const page = PDFScan.getActivePage();
      if (!page) return;
      const changed =
        page.filter !== CONSTANTS.DEFAULT_FILTER ||
        JSON.stringify(page.adjustments) !== JSON.stringify(CONSTANTS.DEFAULT_ADJUSTMENTS);
      if (changed) pushHistorySnapshot();
      page.filter = CONSTANTS.DEFAULT_FILTER;
      page.adjustments = { ...CONSTANTS.DEFAULT_ADJUSTMENTS };
      syncFilterControlsFromPage(page);
      invalidateExport();
      if (state.stageMode === "preview") await renderActivePageStage();
      PDFScan.storage.scheduleDBSave();
    });

    // Export Options & Actions
    DOM.pdfFileName?.addEventListener("input", () => {
      state.exportOptions.fileName = DOM.pdfFileName.value;
      invalidateExport();
      PDFScan.storage.scheduleDBSave();
    });

    DOM.exportPdfBtn?.addEventListener("click", () => PDFScan.exporter.exportToPdf());

    DOM.directDownloadBtn?.addEventListener("click", () => {
      if (state.lastPdfBlob) {
        PDFScan.exporter.triggerBlobDownload(state.lastPdfBlob, state.lastPdfFileName);
        PDFScan.storage.clearSessionFromDB();
      }
    });
    DOM.reopenPopupBtn?.addEventListener("click", () => {
      if (state.lastPdfBlob && window.PDFMasterPopup && window.PDFMasterPopup.show) {
        window.PDFMasterPopup.show({
          blob: state.lastPdfBlob,
          pdfUrl: state.lastPdfUrl,
          fileName: state.lastPdfFileName,
          fileExtension: "PDF",
          pageCount: state.pages.length,
          photoCount: state.pages.length,
          durationMs: state.lastConversionDurationMs,
          toolName: "Scan PDF",
          verb: "Scanned",
          skipTracking: true,
        });
      }
    });

    DOM.resetAllBtn?.addEventListener("click", async () => {
      state.pages = [];
      state.activePageId = null;
      state.compareSplitActive = false;
      clearHistory();
      PDFScan.clearAllCaches();
      PDFScan.releaseCanvas(DOM.previewCanvas);
      PDFScan.releaseCanvas(DOM.compareOriginalCanvas);
      invalidateExport();
      showUploadScreen();
      await PDFScan.storage.clearSessionFromDB();
      PDFScan.storage.showToast("Scanner workspace reset.", "info");
    });

    let resizePreviewTimer = null;
    window.addEventListener("resize", () => {
      if (state.stageMode !== "preview" || !state.pages.length) return;
      if (resizePreviewTimer) clearTimeout(resizePreviewTimer);
      resizePreviewTimer = setTimeout(() => {
        resizePreviewTimer = null;
        if (state.stageMode === "preview" && state.pages.length) {
          renderActivePageStage();
        }
      }, 120);
    });
  }

  PDFScan.ui = {
    initThemeAndNav,
    initControlEvents,
    ingestFiles,
    getRotatedSourceCanvas,
    getWarpedPreviewCanvas,
    getEnhancedPreviewCanvas,
    renderPagesRail,
    renderActivePageStage,
    setStageMode,
    invalidateExport,
    restoreWorkspaceFromState,
    captureHistorySnapshot,
    pushHistorySnapshot,
    undo,
    redo,
  };
})();
