/**
 * PDFMaster - Redact PDF: Streaming PDF.js Loader, Lazy Thumbnails & Stage Renderer
 */
(function () {
  "use strict";

  window.PDFRedact = window.PDFRedact || {};
  const R = window.PDFRedact;
  const state = R.state;

  const pdfjsLib = window.pdfjsLib || window["pdfjs-dist/build/pdf"];
  if (pdfjsLib && pdfjsLib.GlobalWorkerOptions) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = "/assets/vendor/pdf.worker.min.js";
  }

  let activeRenderTask = null;
  let activeLoadingTask = null;
  let currentLoadSeq = 0;
  let thumbObserver = null;
  let pendingPasswordBlob = null;
  let pendingPasswordName = "";

  function safeRevokeObjectUrl(url) {
    if (!url) return;
    try {
      URL.revokeObjectURL(url);
    } catch (_) {}
  }

  R.destroyDocument = function () {
    if (activeRenderTask && typeof activeRenderTask.cancel === "function") {
      try {
        activeRenderTask.cancel();
      } catch (_) {}
      activeRenderTask = null;
    }
    const oldLoadingTask = activeLoadingTask;
    activeLoadingTask = null;
    if (thumbObserver) {
      thumbObserver.disconnect();
      thumbObserver = null;
    }
    if (state.pdfJsDoc) {
      try {
        state.pdfJsDoc.destroy();
      } catch (_) {}
      state.pdfJsDoc = null;
    }
    const oldUrl = state.pdfObjectUrl;
    state.pdfObjectUrl = null;
    if (oldLoadingTask && typeof oldLoadingTask.destroy === "function") {
      Promise.resolve(oldLoadingTask.destroy()).catch(function () {}).finally(function () {
        safeRevokeObjectUrl(oldUrl);
      });
    } else {
      safeRevokeObjectUrl(oldUrl);
    }
    if (typeof R.terminateOcrWorker === "function") {
      R.terminateOcrWorker();
    }
    state.pageMeta.clear();
    state.pageTextCache.clear();
    R.purgeCanvasPool();
  };

  function openPdfViaBlobUrl(blob, password) {
    safeRevokeObjectUrl(state.pdfObjectUrl);
    state.pdfObjectUrl = URL.createObjectURL(blob);

    const opts = {
      url: state.pdfObjectUrl,
      disableAutoFetch: true,
      disableStream: false,
      rangeChunkSize: 1048576,
      cMapUrl: "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/cmaps/",
      cMapPacked: true,
    };
    if (password) opts.password = password;
    const task = pdfjsLib.getDocument(opts);
    activeLoadingTask = task;
    return task.promise.finally(function () {
      if (activeLoadingTask === task) activeLoadingTask = null;
    });
  }

  R.loadPdfFile = async function (blob, name, savedSession, password) {
    if (!blob) return;
    if (!pdfjsLib || !pdfjsLib.getDocument) {
      R.showToast("PDF renderer is still loading. Please try again.");
      return;
    }

    const loadSeq = ++currentLoadSeq;

    try {
      R.showLoading(true, "Opening PDF Securely", "Streaming document structure on-device…", 20);

      R.destroyDocument();

      state.fileBlob = blob;
      state.fileName = name || "document.pdf";
      state.fileSize = blob.size || 0;
      state.pdfPassword = password || "";
      state.currentPage = 1;
      state.searchMatches = [];
      state.selectedMarkId = null;
      state.spotlightMarkId = null;
      state.focusedMatchId = null;

      if (savedSession && Array.isArray(savedSession.marks)) {
        state.marks = savedSession.marks;
        if (savedSession.settings) {
          Object.assign(state.settings, savedSession.settings);
        }
        state.settings.dpi = 200;
        state.settings.format = "png";
      } else {
        state.marks = [];
      }
      state.history = [];
      state.future = [];
      R.updateUndoRedoBtns();

      const doc = await openPdfViaBlobUrl(blob, password);
      if (loadSeq !== currentLoadSeq) {
        try {
          doc.destroy();
        } catch (_) {}
        return;
      }
      state.pdfJsDoc = doc;
      state.totalPages = state.pdfJsDoc.numPages;

      // Switch to studio workspace
      const heroSec = document.getElementById("heroSection");
      const workspace = document.getElementById("workspace");
      const fileNameEl = document.getElementById("fileNameText");
      const pageCountEl = document.getElementById("sidebarPageCount");

      if (heroSec) heroSec.style.display = "none";
      if (workspace) workspace.classList.add("active");
      if (fileNameEl) fileNameEl.textContent = state.fileName;
      if (pageCountEl) pageCountEl.textContent = String(state.totalPages);

      if (R.syncControlsFromSettings) R.syncControlsFromSettings();
      if (R.renderMatchesList) R.renderMatchesList();
      if (R.renderMarksList) R.renderMarksList();

      R.setupThumbnails();
      await R.fitPageToViewport();
      await R.renderActivePage();
      if (loadSeq !== currentLoadSeq) return;

      R.showLoading(false);
      R.saveSession();
      R.showToast("PDF loaded locally (" + state.totalPages + " pages).");
    } catch (err) {
      if (loadSeq !== currentLoadSeq) return;
      R.showLoading(false);
      if (err && err.name === "PasswordException") {
        pendingPasswordBlob = blob;
        pendingPasswordName = name || "document.pdf";
        R.openPasswordModal(err.code === 2 ? "Incorrect password. Please try again." : "");
        return;
      }
      console.error("PDF load error:", err);
      R.showToast("Could not open PDF. The file may be corrupted or unsupported.");
    }
  };

  R.submitPasswordUnlock = async function (pwd) {
    if (!pendingPasswordBlob) return;
    const b = pendingPasswordBlob;
    const n = pendingPasswordName;
    pendingPasswordBlob = null;
    pendingPasswordName = "";
    R.closePasswordModal();
    await R.loadPdfFile(b, n, null, pwd);
  };

  R.openPasswordModal = function (errMsg) {
    const modal = document.getElementById("passwordModal");
    const input = document.getElementById("pdfPasswordInput");
    const errEl = document.getElementById("passwordErrorMsg");
    if (errEl) errEl.textContent = errMsg || "";
    if (input) {
      input.value = "";
      setTimeout(function () {
        input.focus();
      }, 60);
    }
    if (modal) modal.classList.add("active");
  };

  R.closePasswordModal = function () {
    const modal = document.getElementById("passwordModal");
    if (modal) modal.classList.remove("active");
  };

  // Lazy Thumbnail List via IntersectionObserver
  R.setupThumbnails = function () {
    const list = document.getElementById("thumbnailsList");
    if (!list) return;
    list.innerHTML = "";

    if (thumbObserver) thumbObserver.disconnect();

    thumbObserver = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            const pNum = parseInt(entry.target.getAttribute("data-page"), 10);
            thumbObserver.unobserve(entry.target);
            renderThumbnailImage(pNum, entry.target);
          }
        });
      },
      { root: list, rootMargin: "140px" }
    );

    const frag = document.createDocumentFragment();
    for (let i = 1; i <= state.totalPages; i++) {
      const card = document.createElement("div");
      card.className = "thumb-card" + (i === state.currentPage ? " active" : "");
      card.setAttribute("data-page", String(i));
      card.id = "thumbCard_" + i;

      const wrap = document.createElement("div");
      wrap.className = "thumb-canvas-wrap";
      const ph = document.createElement("span");
      ph.className = "thumb-placeholder";
      ph.textContent = "P. " + i;
      wrap.appendChild(ph);

      const meta = document.createElement("div");
      meta.className = "thumb-meta";
      const lbl = document.createElement("span");
      lbl.textContent = "Page " + i;
      const badge = document.createElement("span");
      badge.className = "thumb-redact-badge";
      badge.id = "thumbBadge_" + i;
      badge.style.display = "none";
      meta.appendChild(lbl);
      meta.appendChild(badge);

      card.appendChild(wrap);
      card.appendChild(meta);

      (function (pageNum) {
        card.addEventListener("click", function () {
          R.goToPage(pageNum);
        });
      })(i);

      frag.appendChild(card);
      thumbObserver.observe(card);
    }

    list.appendChild(frag);
    R.updateThumbBadges();
  };

  async function renderThumbnailImage(pageNum, cardEl) {
    if (!state.pdfJsDoc || !cardEl) return;
    const wrap = cardEl.querySelector(".thumb-canvas-wrap");
    if (!wrap || wrap.dataset.rendered === "1") return;
    wrap.dataset.rendered = "1";

    let page = null;
    let slot = null;
    try {
      page = await state.pdfJsDoc.getPage(pageNum);
      const vp1 = page.getViewport({ scale: 1.0 });
      const scale = Math.min(0.45, 160 / Math.max(1, vp1.width));
      const vp = page.getViewport({ scale: scale });

      slot = R.acquireCanvas(Math.round(vp.width), Math.round(vp.height));
      slot.ctx.fillStyle = "#ffffff";
      slot.ctx.fillRect(0, 0, slot.canvas.width, slot.canvas.height);

      await page.render({ canvasContext: slot.ctx, viewport: vp }).promise;

      const dataUrl = slot.canvas.toDataURL("image/jpeg", 0.72);
      const img = document.createElement("img");
      img.alt = "Page " + pageNum + " preview";
      img.src = dataUrl;
      wrap.innerHTML = "";
      wrap.appendChild(img);
    } catch (_) {
    } finally {
      if (slot) R.releaseCanvas(slot);
      if (page && typeof page.cleanup === "function") {
        try {
          page.cleanup();
        } catch (_) {}
      }
    }
  }

  R.updateThumbBadges = function () {
    const counts = new Map();
    state.marks.forEach(function (m) {
      counts.set(m.pageNum, (counts.get(m.pageNum) || 0) + 1);
    });

    for (let i = 1; i <= state.totalPages; i++) {
      const card = document.getElementById("thumbCard_" + i);
      if (card) {
        card.classList.toggle("active", i === state.currentPage);
      }
      const badge = document.getElementById("thumbBadge_" + i);
      if (badge) {
        const c = counts.get(i) || 0;
        if (c > 0) {
          badge.style.display = "inline-block";
          badge.textContent = c + (c === 1 ? " mark" : " marks");
        } else {
          badge.style.display = "none";
        }
      }
    }

    const totalTabCount = document.getElementById("marksTabCount");
    if (totalTabCount) totalTabCount.textContent = String(state.marks.length);

    const exportBtn = document.getElementById("exportPdfBtn");
    if (exportBtn) exportBtn.disabled = state.marks.length === 0;
  };

  R.fitPageToViewport = async function () {
    if (!state.pdfJsDoc) return;
    let page = null;
    try {
      page = await state.pdfJsDoc.getPage(state.currentPage);
      const vp1 = page.getViewport({ scale: 1.0 });
      const scrollEl = document.getElementById("stageScroll");
      const availW = Math.max(280, (scrollEl ? scrollEl.clientWidth : 760) - 56);
      const fitZoom = R.clamp(availW / Math.max(1, vp1.width), 0.45, 1.35);
      state.zoom = Math.round(fitZoom * 20) / 20;
    } catch (_) {
      state.zoom = 1.0;
    } finally {
      if (page && typeof page.cleanup === "function") {
        try {
          page.cleanup();
        } catch (_) {}
      }
    }
  };

  function waitNextPaint() {
    return new Promise(function (resolve) {
      let done = false;
      const finish = function () {
        if (!done) {
          done = true;
          resolve();
        }
      };
      setTimeout(finish, 32);
      if (typeof requestAnimationFrame === "function") {
        requestAnimationFrame(finish);
      }
    });
  }

  function scrollOverlayBoxIntoView(boxEl) {
    const stageScroll = document.getElementById("stageScroll");
    if (!stageScroll || !boxEl) return;

    // 1) Center target box inside the PDF stage scroll viewport
    const sRect = stageScroll.getBoundingClientRect();
    const bRect = boxEl.getBoundingClientRect();
    const maxTop = Math.max(0, stageScroll.scrollHeight - stageScroll.clientHeight);
    const maxLeft = Math.max(0, stageScroll.scrollWidth - stageScroll.clientWidth);

    const targetTop = R.clamp(
      stageScroll.scrollTop + (bRect.top - sRect.top) - (stageScroll.clientHeight - bRect.height) / 2,
      0,
      maxTop
    );
    const targetLeft = R.clamp(
      stageScroll.scrollLeft + (bRect.left - sRect.left) - (stageScroll.clientWidth - bRect.width) / 2,
      0,
      maxLeft
    );
    stageScroll.scrollTo({ left: targetLeft, top: targetTop, behavior: "auto" });

    // 2) Ensure the focused box is cleanly visible inside the browser viewport (neither above header nor clipped below)
    const navEl = document.getElementById("mainHeader");
    const navH = (navEl ? navEl.offsetHeight : 68) + 14;
    const bAfter = boxEl.getBoundingClientRect();
    const vh = window.innerHeight || document.documentElement.clientHeight;
    if (bAfter.top < navH || bAfter.bottom > vh - 16) {
      const targetViewTop = navH + Math.max(0, (vh - navH - bAfter.height) / 2);
      const nextWinY = Math.max(0, window.scrollY + (bAfter.top - targetViewTop));
      window.scrollTo({ top: nextWinY, behavior: "smooth" });
    }
  }

  R.goToPage = async function (pageNum, opts) {
    if (!state.pdfJsDoc) return;
    const keepSelection = Boolean(opts && opts.keepSelection);
    const keepFocusMatch = Boolean(opts && opts.keepFocusMatch);
    const target = R.clamp(Math.round(pageNum), 1, state.totalPages);
    if (target === state.currentPage && document.getElementById("stageCanvas")?.width > 10) {
      if (!keepSelection) {
        state.selectedMarkId = null;
        state.spotlightMarkId = null;
      }
      if (!keepFocusMatch) {
        state.focusedMatchId = null;
      }
      if (R.renderMarksOverlay) R.renderMarksOverlay();
      if (R.renderMarksList) R.renderMarksList();
      if (!keepFocusMatch && R.renderMatchesList) R.renderMatchesList();
      return;
    }
    state.currentPage = target;
    if (!keepSelection) {
      state.selectedMarkId = null;
      state.spotlightMarkId = null;
    }
    if (!keepFocusMatch) {
      state.focusedMatchId = null;
    }
    R.updateThumbBadges();
    await R.renderActivePage();
    if (R.renderMarksList) R.renderMarksList();
    if (!keepFocusMatch && R.renderMatchesList) R.renderMatchesList();
    const card = document.getElementById("thumbCard_" + target);
    if (card) card.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };

  R.focusMark = async function (markId) {
    const mark = state.marks.find(function (m) {
      return m.id === markId;
    });
    if (!mark || !state.pdfJsDoc) return;

    state.focusedMatchId = null;
    state.selectedMarkId = mark.id;
    state.spotlightMarkId = mark.id;

    await R.goToPage(mark.pageNum, { keepSelection: true });

    const layer = document.getElementById("redactionLayer");
    if (!layer) return;

    await waitNextPaint();

    const boxEl = layer.querySelector('.redact-box[data-id="' + mark.id + '"]');
    if (boxEl) scrollOverlayBoxIntoView(boxEl);
  };

  R.focusMatch = async function (matchId) {
    const hit = (state.searchMatches || []).find(function (h) {
      return h.id === matchId && !h.applied;
    });
    if (!hit || !hit.rects || hit.rects.length === 0 || !state.pdfJsDoc) return;

    state.selectedMarkId = null;
    state.spotlightMarkId = null;
    state.focusedMatchId = hit.id;
    document.querySelectorAll("#matchesList .match-card").forEach(function (card) {
      card.classList.toggle("focused", card.dataset.matchId === hit.id);
    });

    await R.goToPage(hit.pageNum, { keepFocusMatch: true });

    const layer = document.getElementById("redactionLayer");
    if (!layer) return;

    await waitNextPaint();

    const boxEl = layer.querySelector('.match-jump-box[data-match-id="' + hit.id + '"]');
    if (boxEl) scrollOverlayBoxIntoView(boxEl);
  };

  R.renderActivePage = async function () {
    if (!state.pdfJsDoc) return;

    if (activeRenderTask && typeof activeRenderTask.cancel === "function") {
      try {
        activeRenderTask.cancel();
      } catch (_) {}
      activeRenderTask = null;
    }

    const stage = document.getElementById("pageStage");
    const canvas = document.getElementById("stageCanvas");
    if (!stage || !canvas) return;

    let page = null;
    try {
      page = await state.pdfJsDoc.getPage(state.currentPage);
      const vp1 = page.getViewport({ scale: 1.0 });
      const cssW = Math.round(vp1.width * state.zoom);
      const cssH = Math.round(vp1.height * state.zoom);

      const hw = state.hardware || R.detectHardware();
      const dpr = Math.min(window.devicePixelRatio || 1, hw.maxStageDpr || 1.75);
      let renderScale = state.zoom * dpr;

      const maxDim = hw.maxCanvasDim || 2400;
      if (vp1.width * renderScale > maxDim || vp1.height * renderScale > maxDim) {
        renderScale = Math.min(maxDim / vp1.width, maxDim / vp1.height);
      }

      const vpRender = page.getViewport({ scale: renderScale });

      stage.style.width = cssW + "px";
      stage.style.height = cssH + "px";
      canvas.style.width = cssW + "px";
      canvas.style.height = cssH + "px";
      canvas.width = Math.max(1, Math.round(vpRender.width));
      canvas.height = Math.max(1, Math.round(vpRender.height));

      const ctx = canvas.getContext("2d", { alpha: false });
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      activeRenderTask = page.render({ canvasContext: ctx, viewport: vpRender });
      await activeRenderTask.promise;
      activeRenderTask = null;

      // Update status bar & zoom UI
      const pageInd = document.getElementById("pageIndicator");
      const zoomReadout = document.getElementById("zoomReadout");
      const prevBtn = document.getElementById("prevPageBtn");
      const nextBtn = document.getElementById("nextPageBtn");
      const pageDimsEl = document.getElementById("pageDimsInfo");

      if (pageInd) pageInd.textContent = "Page " + state.currentPage + " / " + state.totalPages;
      if (zoomReadout) zoomReadout.textContent = Math.round(state.zoom * 100) + "%";
      if (prevBtn) prevBtn.disabled = state.currentPage <= 1;
      if (nextBtn) nextBtn.disabled = state.currentPage >= state.totalPages;
      if (pageDimsEl) {
        pageDimsEl.textContent = Math.round(vp1.width) + " × " + Math.round(vp1.height) + " pt";
      }

      // Extract spatial text index for this page (bounded LRU) & flag scanned pages
      const textIdx = await R.extractPageTextIndex(state.currentPage);
      R.refreshCurrentPageScannedWarning(textIdx);

      if (R.renderMarksOverlay) R.renderMarksOverlay();

      if (state.mode === "text" && textIdx && !textIdx.ocrDone && textIdx.ocrRegions && textIdx.ocrRegions.length > 0) {
        R.prepareCurrentPageText(state.currentPage);
      }
    } catch (err) {
      if (err && err.name === "RenderingCancelledException") return;
      console.error("Stage render error:", err);
    } finally {
      if (page && typeof page.cleanup === "function") {
        try {
          page.cleanup();
        } catch (_) {}
      }
    }
  };

  R.refreshCurrentPageScannedWarning = function (textIdx) {
    const scannedWarn = document.getElementById("scannedWarning");
    if (!scannedWarn) return;
    if (!scannedWarn.dataset.defaultText) {
      scannedWarn.dataset.defaultText = scannedWarn.textContent.trim();
    }
    const idx = textIdx || state.pageTextCache.get(state.currentPage);
    if (!idx) return;
    if (scannedWarn.dataset.defaultText) {
      scannedWarn.textContent = scannedWarn.dataset.defaultText;
    }
    scannedWarn.classList.toggle("show", Boolean(!idx.hasText));
  };

  R.prepareCurrentPageText = async function (targetPage) {
    const pageNum = targetPage || state.currentPage;
    if (!state.pdfJsDoc || typeof R.ensurePageOcrText !== "function") return;
    const initialIdx = await R.extractPageTextIndex(pageNum);
    if (!initialIdx || initialIdx.ocrDone || !initialIdx.ocrRegions || initialIdx.ocrRegions.length === 0) {
      return;
    }

    const scannedWarn = document.getElementById("scannedWarning");
    if (scannedWarn && !scannedWarn.dataset.defaultText) {
      scannedWarn.dataset.defaultText = scannedWarn.textContent.trim();
    }

    let announcedOcr = false;
    const updatedIdx = await R.ensurePageOcrText(pageNum, function (msg) {
      if (state.currentPage !== pageNum) return;
      if (scannedWarn) {
        scannedWarn.textContent = msg;
        scannedWarn.classList.add("show");
      }
      if (!announcedOcr) {
        announcedOcr = true;
        R.showToast("Scanning photo text for selection…", 2600);
      }
    });

    if (state.currentPage === pageNum) {
      R.refreshCurrentPageScannedWarning(updatedIdx);
      if (updatedIdx && updatedIdx.ocrError && announcedOcr) {
        R.showToast("OCR engine unavailable offline — draw boxes manually.", 3000);
      } else if (updatedIdx && updatedIdx.hasText && announcedOcr) {
        R.showToast("Photo text scanned — drag across words to redact.", 2400);
      }
    }
  };
})();
