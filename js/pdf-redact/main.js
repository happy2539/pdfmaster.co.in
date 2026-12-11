/**
 * PDFMaster - Redact PDF: Studio UI Controller, Events, Theme, Search & Recovery
 */
(function () {
  "use strict";

  window.PDFRedact = window.PDFRedact || {};
  const R = window.PDFRedact;
  const state = R.state;

  // Initialize hardware profile & fixed 200 DPI PNG export defaults
  state.hardware = R.detectHardware();
  state.settings.dpi = 200;
  state.settings.format = "png";

  // ---------- Theme & Navigation ----------
  function initThemeAndNav() {
    const toggleBtn = document.getElementById("themeToggle");
    const html = document.documentElement;
    if (toggleBtn) {
      toggleBtn.addEventListener("click", function () {
        const next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
        html.setAttribute("data-theme", next);
        try {
          localStorage.setItem("pdfmaster-theme", next);
          sessionStorage.setItem("pdfmaster_user_toggled_theme", "true");
        } catch (_) {}
      });
    }

    const ham = document.getElementById("hamburgerBtn");
    const menu = document.getElementById("sideMenu");
    const ovl = document.getElementById("sideOverlay");
    const cls = document.getElementById("sideClose");

    function closeMenu() {
      if (menu) menu.classList.remove("active");
      if (ovl) ovl.classList.remove("active");
    }

    if (ham && menu && ovl) {
      ham.addEventListener("click", function () {
        menu.classList.add("active");
        ovl.classList.add("active");
      });
    }
    if (cls) cls.addEventListener("click", closeMenu);
    if (ovl) ovl.addEventListener("click", closeMenu);
    if (menu) {
      menu.querySelectorAll("a").forEach(function (a) {
        a.addEventListener("click", closeMenu);
      });
    }

    const backTop = document.getElementById("backTop");
    if (backTop) {
      window.addEventListener("scroll", function () {
        backTop.classList.toggle("show", window.scrollY > 360);
      });
      backTop.addEventListener("click", function () {
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }
  }

  // ---------- Loading & Results ----------
  R.showLoading = function (show, title, sub, pct, allowCancel) {
    const overlay = document.getElementById("loadingOverlay");
    if (!overlay) return;
    overlay.classList.toggle("active", Boolean(show));
    if (show) {
      R.updateLoading(pct || 0, sub || "", title);
      const cBtn = document.getElementById("cancelLoadingBtn");
      if (cBtn) cBtn.style.display = allowCancel ? "inline-flex" : "none";
    }
  };

  R.updateLoading = function (pct, sub, title) {
    const fill = document.getElementById("loadingProgressFill");
    const pctEl = document.getElementById("loadingPctText");
    const subEl = document.getElementById("loadingSub");
    const titleEl = document.getElementById("loadingTitle");
    if (fill) fill.style.width = R.clamp(pct || 0, 0, 100) + "%";
    if (pctEl) pctEl.textContent = Math.round(R.clamp(pct || 0, 0, 100)) + "%";
    if (subEl && sub !== undefined) subEl.textContent = sub;
    if (titleEl && title !== undefined) titleEl.textContent = title;
  };

  R.showResultsCard = function (blob, filename, audit, durationMs) {
    const ws = document.getElementById("workspace");
    const card = document.getElementById("resultsCard");
    if (ws) ws.classList.remove("active");
    if (card) card.classList.add("active");

    const statMarks = document.getElementById("resTotalMarks");
    const statPages = document.getElementById("resRedactedPages");
    const statSize = document.getElementById("resFileSize");
    const statTime = document.getElementById("resDuration");
    const auditPill = document.getElementById("verifyAuditText");

    if (statMarks) statMarks.textContent = String(audit.totalMarks || 0);
    if (statPages) {
      statPages.textContent =
        audit.redactedPages + " / " + state.totalPages + " flattened";
    }
    if (statSize) statSize.textContent = R.fmtBytes(blob.size);
    if (statTime) statTime.textContent = (durationMs / 1000).toFixed(2) + "s";

    if (auditPill) {
      if (audit.checkedPages > 0 && audit.leftoverTokens === 0) {
        auditPill.textContent =
          "Verified: 0 extractable text tokens remain on " +
          audit.checkedPages +
          " redacted page(s)" +
          (audit.metadataStripped ? " · Metadata stripped" : "");
      } else {
        auditPill.textContent =
          "Redacted pages permanently flattened" +
          (audit.metadataStripped ? " · Metadata stripped" : "");
      }
    }

    if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // ---------- Sidebar Lists (Marks & Search Matches) ----------
  R.renderMarksList = function () {
    const list = document.getElementById("marksList");
    if (!list) return;
    const pane = list.closest(".sidebar-pane");
    const prevScroll = pane ? pane.scrollTop : 0;
    list.innerHTML = "";

    if (state.marks.length === 0) {
      const p = document.createElement("p");
      p.className = "empty-note";
      p.textContent =
        "No redactions marked yet. Draw a box on the PDF or run Auto-Find PII.";
      list.appendChild(p);
      return;
    }

    const frag = document.createDocumentFragment();
    state.marks.forEach(function (m, idx) {
      const card = document.createElement("div");
      card.className = "mark-card" + (m.id === state.selectedMarkId ? " selected" : "");
      card.dataset.markId = m.id;

      const top = document.createElement("div");
      top.className = "mark-top";
      const tag = document.createElement("span");
      tag.className = "mark-tag";
      tag.textContent = "P." + m.pageNum + " · " + (m.source || "manual").toUpperCase();

      const num = document.createElement("span");
      num.style.fontSize = "0.73rem";
      num.style.color = "var(--text-3)";
      num.textContent = "#" + (idx + 1);
      top.appendChild(tag);
      top.appendChild(num);

      const snip = document.createElement("div");
      snip.className = "match-snippet";
      snip.textContent = m.snippet || "Selected area";

      const actions = document.createElement("div");
      actions.className = "mini-actions";

      const goBtn = document.createElement("button");
      goBtn.type = "button";
      goBtn.className = "mini-btn";
      goBtn.dataset.action = "view-mark";
      goBtn.textContent = "View";
      goBtn.addEventListener("click", function () {
        R.focusMark(m.id);
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "mini-btn";
      delBtn.dataset.action = "remove-mark";
      delBtn.textContent = "Remove";
      delBtn.addEventListener("click", function () {
        R.deleteMark(m.id);
      });

      actions.appendChild(goBtn);
      actions.appendChild(delBtn);

      card.appendChild(top);
      card.appendChild(snip);
      card.appendChild(actions);
      frag.appendChild(card);
    });

    list.appendChild(frag);
    if (pane) pane.scrollTop = prevScroll;
  };

  R.syncMatchesWithMarks = function () {
    const matches = state.searchMatches || [];
    if (matches.length > 0) {
      const appliedIds = new Set();
      state.marks.forEach(function (m) {
        if (m && m.matchId) appliedIds.add(m.matchId);
      });
      matches.forEach(function (hit) {
        hit.applied = appliedIds.has(hit.id);
      });
    }
    if (
      state.focusedMatchId &&
      !matches.some(function (h) {
        return h.id === state.focusedMatchId && !h.applied;
      })
    ) {
      state.focusedMatchId = null;
    }
    R.renderMatchesList();
  };

  R.renderMatchesList = function () {
    const list = document.getElementById("matchesList");
    const applyAllBtn = document.getElementById("applyAllMatchesBtn");
    const countBadge = document.getElementById("matchesCountBadge");
    if (!list) return;
    const pane = list.closest(".sidebar-pane");
    const prevScroll = pane ? pane.scrollTop : 0;
    list.innerHTML = "";

    const pendingMatches = (state.searchMatches || []).filter(function (m) {
      return !m.applied;
    });
    if (countBadge) countBadge.textContent = String(pendingMatches.length);
    if (applyAllBtn) {
      applyAllBtn.disabled = pendingMatches.length === 0;
    }

    if (pendingMatches.length === 0) {
      const p = document.createElement("p");
      p.className = "empty-note";
      p.textContent =
        state.marks && state.marks.length > 0
          ? "No pending scan matches. Active redactions appear in the Marks tab."
          : "Run a keyword search or PII scan above to review matches before redacting.";
      list.appendChild(p);
      return;
    }

    const frag = document.createDocumentFragment();
    pendingMatches.slice(0, 150).forEach(function (hit) {
      const card = document.createElement("div");
      card.className = "match-card" + (hit.id === state.focusedMatchId ? " focused" : "");
      card.dataset.matchId = hit.id;

      const top = document.createElement("div");
      top.className = "match-top";

      const tag = document.createElement("span");
      tag.className = "match-tag";
      tag.textContent = "P." + hit.pageNum + " · " + hit.tag;

      const status = document.createElement("span");
      status.style.fontSize = "0.72rem";
      status.style.fontWeight = "700";
      status.style.color = "var(--text-3)";
      status.textContent = "Pending";

      top.appendChild(tag);
      top.appendChild(status);

      const snip = document.createElement("div");
      snip.className = "match-snippet";
      snip.textContent = hit.snippet;

      const actions = document.createElement("div");
      actions.className = "mini-actions";

      const jumpBtn = document.createElement("button");
      jumpBtn.type = "button";
      jumpBtn.className = "mini-btn";
      jumpBtn.dataset.action = "jump-match";
      jumpBtn.title = "Locate and highlight this match on the PDF page";
      jumpBtn.textContent = "Jump";
      jumpBtn.addEventListener("click", function () {
        R.focusMatch(hit.id);
      });

      const markBtn = document.createElement("button");
      markBtn.type = "button";
      markBtn.className = "mini-btn mini-btn-primary";
      markBtn.dataset.action = "redact-match";
      markBtn.textContent = "Redact";
      markBtn.addEventListener("click", function () {
        applyMatchList([hit]);
      });

      actions.appendChild(jumpBtn);
      actions.appendChild(markBtn);

      card.appendChild(top);
      card.appendChild(snip);
      card.appendChild(actions);
      frag.appendChild(card);
    });

    if (pendingMatches.length > 150) {
      const note = document.createElement("p");
      note.className = "empty-note";
      note.textContent =
        "Showing first 150 of " + pendingMatches.length + " matches. Click 'Mark All Matches' to redact all.";
      frag.appendChild(note);
    }

    list.appendChild(frag);
    if (pane) pane.scrollTop = prevScroll;
  };

  function applyMatchList(hits) {
    const pending = hits.filter(function (h) {
      return !h.applied && h.rects && h.rects.length > 0;
    });
    if (pending.length === 0) return;

    R.pushHistory();
    state.spotlightMarkId = null;
    state.focusedMatchId = null;
    let boxesAdded = 0;
    pending.forEach(function (hit) {
      hit.applied = true;
      hit.rects.forEach(function (rect) {
        state.marks.push({
          id: R.uid("rm"),
          pageNum: hit.pageNum,
          xPct: rect.xPct,
          yPct: rect.yPct,
          wPct: rect.wPct,
          hPct: rect.hPct,
          color: state.settings.fillColor,
          label: state.settings.labelText,
          source: hit.tag.toLowerCase(),
          snippet: hit.snippet,
          matchId: hit.id,
        });
        boxesAdded++;
      });
    });

    R.syncMatchesWithMarks();
    R.renderMarksOverlay();
    R.renderMarksList();
    R.updateThumbBadges();
    R.showToast("Added " + boxesAdded + " redaction mark(s).");
  }

  // ---------- Controls & Events ----------
  R.syncControlsFromSettings = function () {
    const labelInput = document.getElementById("redactLabelInput");
    const stripChk = document.getElementById("stripMetaCheckbox");

    if (labelInput) labelInput.value = state.settings.labelText || "";
    if (stripChk) stripChk.checked = Boolean(state.settings.stripMetadata);

    document.querySelectorAll(".color-swatch").forEach(function (sw) {
      sw.classList.toggle("active", sw.dataset.color === state.settings.fillColor);
    });
  };

  function setMode(nextMode) {
    state.mode = nextMode;
    document.querySelectorAll("[data-tool-mode]").forEach(function (btn) {
      btn.classList.toggle("active", btn.dataset.toolMode === nextMode);
    });
    const layer = document.getElementById("redactionLayer");
    if (layer) layer.className = "redaction-layer mode-" + nextMode;
  }

  function resetToUploadScreen() {
    R.destroyDocument();
    state.fileBlob = null;
    state.fileName = "";
    state.marks = [];
    state.history = [];
    state.future = [];
    state.searchMatches = [];
    state.selectedMarkId = null;
    state.spotlightMarkId = null;
    state.focusedMatchId = null;

    const heroSec = document.getElementById("heroSection");
    const resultsCard = document.getElementById("resultsCard");
    const workspace = document.getElementById("workspace");
    const fileInput = document.getElementById("fileInput");

    if (workspace) workspace.classList.remove("active");
    if (resultsCard) resultsCard.classList.remove("active");
    if (heroSec) heroSec.style.display = "";
    if (fileInput) fileInput.value = "";
  }

  function bindEvents() {
    // Upload Zone
    const uploadZone = document.getElementById("uploadZone");
    const fileInput = document.getElementById("fileInput");
    const browseBtn = document.getElementById("browseBtn");

    let lastHandledFileKey = "";
    let lastHandledAt = 0;

    function handleFiles(files) {
      if (!files || !files.length) return;
      const f = files[0];
      if (f.type !== "application/pdf" && !f.name.toLowerCase().endsWith(".pdf")) {
        R.showToast("Please select a valid PDF file.");
        return;
      }
      const fileKey = (f.name || "") + ":" + (f.size || 0) + ":" + (f.lastModified || 0);
      const now = Date.now();
      // Ignore duplicate synthetic change/input triggers fired back-to-back on the exact same file
      if (fileKey === lastHandledFileKey && now - lastHandledAt < 800) {
        return;
      }
      lastHandledFileKey = fileKey;
      lastHandledAt = now;
      R.loadPdfFile(f, f.name);
    }

    if (browseBtn && fileInput) {
      browseBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        fileInput.click();
      });
    }
    if (uploadZone && fileInput) {
      uploadZone.addEventListener("click", function () {
        fileInput.click();
      });
      uploadZone.addEventListener("dragover", function (e) {
        e.preventDefault();
        uploadZone.classList.add("dragover");
      });
      uploadZone.addEventListener("dragleave", function () {
        uploadZone.classList.remove("dragover");
      });
      uploadZone.addEventListener("drop", function (e) {
        e.preventDefault();
        uploadZone.classList.remove("dragover");
        handleFiles(e.dataTransfer.files);
      });
    }
    if (fileInput) {
      fileInput.addEventListener("change", function () {
        handleFiles(fileInput.files);
      });
    }

    // Tool Modes
    document.querySelectorAll("[data-tool-mode]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        setMode(btn.dataset.toolMode);
      });
    });

    // Solid Preview Toggle
    const previewBtn = document.getElementById("previewSolidBtn");
    if (previewBtn) {
      previewBtn.addEventListener("click", function () {
        state.previewSolid = !state.previewSolid;
        previewBtn.classList.toggle("active", state.previewSolid);
        R.renderMarksOverlay();
      });
    }

    // Undo / Redo / Clear All
    const undoBtn = document.getElementById("undoBtn");
    const redoBtn = document.getElementById("redoBtn");
    const clearMarksBtn = document.getElementById("clearMarksBtn");
    if (undoBtn) undoBtn.addEventListener("click", R.undo);
    if (redoBtn) redoBtn.addEventListener("click", R.redo);
    if (clearMarksBtn) {
      clearMarksBtn.addEventListener("click", function () {
        if (state.marks.length === 0) return;
        R.pushHistory();
        state.marks = [];
        state.selectedMarkId = null;
        state.spotlightMarkId = null;
        state.focusedMatchId = null;
        R.renderMarksOverlay();
        R.renderMarksList();
        R.syncMatchesWithMarks();
        R.updateThumbBadges();
        R.showToast("Cleared all redaction marks.");
      });
    }

    // Zoom & Page Pager
    const zoomInBtn = document.getElementById("zoomInBtn");
    const zoomOutBtn = document.getElementById("zoomOutBtn");
    const prevPageBtn = document.getElementById("prevPageBtn");
    const nextPageBtn = document.getElementById("nextPageBtn");

    if (zoomInBtn) {
      zoomInBtn.addEventListener("click", function () {
        state.zoom = R.clamp(Math.round((state.zoom + 0.15) * 100) / 100, 0.4, 2.5);
        R.renderActivePage();
      });
    }
    if (zoomOutBtn) {
      zoomOutBtn.addEventListener("click", function () {
        state.zoom = R.clamp(Math.round((state.zoom - 0.15) * 100) / 100, 0.4, 2.5);
        R.renderActivePage();
      });
    }
    if (prevPageBtn) {
      prevPageBtn.addEventListener("click", function () {
        R.goToPage(state.currentPage - 1);
      });
    }
    if (nextPageBtn) {
      nextPageBtn.addEventListener("click", function () {
        R.goToPage(state.currentPage + 1);
      });
    }

    // Sidebar Tabs
    document.querySelectorAll(".sidebar-tab").forEach(function (tab) {
      tab.addEventListener("click", function () {
        const target = tab.dataset.tab;
        document.querySelectorAll(".sidebar-tab").forEach(function (t) {
          t.classList.toggle("active", t === tab);
        });
        document.querySelectorAll(".sidebar-pane").forEach(function (p) {
          p.classList.toggle("active", p.id === "pane-" + target);
        });
      });
    });

    // PII Chips
    document.querySelectorAll(".pii-chip").forEach(function (chip) {
      chip.addEventListener("click", function () {
        const key = chip.dataset.pii;
        if (state.activePiiTypes.has(key)) {
          state.activePiiTypes.delete(key);
        } else {
          state.activePiiTypes.add(key);
        }
        chip.classList.toggle("active", state.activePiiTypes.has(key));
      });
    });

    // Scan Button & Cancel Scan
    const runScanBtn = document.getElementById("runScanBtn");
    const cancelScanBtn = document.getElementById("cancelScanBtn");
    const applyAllMatchesBtn = document.getElementById("applyAllMatchesBtn");
    const searchInput = document.getElementById("searchQueryInput");

    async function executeScan(includePii) {
      if (!state.pdfJsDoc || state.isScanning) return;
      const query = searchInput ? searchInput.value : "";
      const caseSensitive = Boolean(document.getElementById("searchCaseChk")?.checked);
      const useRegex = Boolean(document.getElementById("searchRegexChk")?.checked);
      const piiTypes = includePii ? Array.from(state.activePiiTypes) : [];

      if (!query.trim() && piiTypes.length === 0) {
        R.showToast("Enter search text or select at least one PII detector.");
        return;
      }

      if (useRegex && query.trim()) {
        try {
          new RegExp(query.trim());
        } catch (err) {
          R.showToast("Invalid regular expression syntax.");
          return;
        }
      }

      const progressEl = document.getElementById("scanStatusText");
      if (runScanBtn) runScanBtn.disabled = true;
      if (cancelScanBtn) cancelScanBtn.style.display = "inline-flex";

      const res = await R.scanDocumentForMatches(
        {
          query: query,
          caseSensitive: caseSensitive,
          useRegex: useRegex,
          piiTypes: piiTypes,
        },
        function (p, total, found) {
          if (progressEl) {
            progressEl.textContent = "Scanning page " + p + "/" + total + " (" + found + " found)…";
          }
        }
      );

      if (runScanBtn) runScanBtn.disabled = false;
      if (cancelScanBtn) cancelScanBtn.style.display = "none";
      if (progressEl) {
        if (res.aborted) {
          progressEl.textContent = "Scan stopped. Found " + res.matches.length + " match(es).";
        } else if (res.matches.length === 0 && res.scannedPagesWithZeroText === state.totalPages) {
          progressEl.textContent =
            "Scanned/image PDF (no selectable text). Draw redaction boxes manually or use OCR PDF first.";
        } else {
          progressEl.textContent = "Found " + res.matches.length + " match(es) across " + state.totalPages + " pages.";
        }
      }

      R.renderMatchesList();
    }

    if (runScanBtn) {
      runScanBtn.addEventListener("click", function () {
        executeScan(true);
      });
    }
    if (searchInput) {
      searchInput.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          e.preventDefault();
          executeScan(false);
        }
      });
    }
    if (cancelScanBtn) {
      cancelScanBtn.addEventListener("click", function () {
        state.scanAbort = true;
      });
    }
    if (applyAllMatchesBtn) {
      applyAllMatchesBtn.addEventListener("click", function () {
        applyMatchList(state.searchMatches);
      });
    }

    // Settings Controls
    document.querySelectorAll(".color-swatch").forEach(function (sw) {
      sw.addEventListener("click", function () {
        state.settings.fillColor = sw.dataset.color || "#000000";
        if (state.selectedMarkId) {
          const m = state.marks.find(function (x) {
            return x.id === state.selectedMarkId;
          });
          if (m) {
            R.pushHistory();
            m.color = state.settings.fillColor;
            R.renderMarksOverlay();
          }
        }
        R.syncControlsFromSettings();
        R.scheduleSessionSave();
      });
    });

    const labelInput = document.getElementById("redactLabelInput");
    const stripChk = document.getElementById("stripMetaCheckbox");

    if (labelInput) {
      labelInput.addEventListener("input", function () {
        state.settings.labelText = labelInput.value.slice(0, 24);
        if (state.selectedMarkId) {
          const m = state.marks.find(function (x) {
            return x.id === state.selectedMarkId;
          });
          if (m) m.label = state.settings.labelText;
        }
        R.renderMarksOverlay();
        R.scheduleSessionSave();
      });
    }
    if (stripChk) {
      stripChk.addEventListener("change", function () {
        state.settings.stripMetadata = stripChk.checked;
        R.scheduleSessionSave();
      });
    }

    // Export & Results Actions
    const exportBtn = document.getElementById("exportPdfBtn");
    const cancelLoadingBtn = document.getElementById("cancelLoadingBtn");
    const dlResultBtn = document.getElementById("downloadResultBtn");
    const modifyMoreBtn = document.getElementById("modifyMoreBtn");
    const startOverBtn = document.getElementById("resultStartOverBtn");

    if (exportBtn) exportBtn.addEventListener("click", R.applyAndExport);
    if (cancelLoadingBtn) {
      cancelLoadingBtn.addEventListener("click", function () {
        state.exportAbort = true;
      });
    }
    if (startOverBtn) startOverBtn.addEventListener("click", resetToUploadScreen);
    if (dlResultBtn) {
      dlResultBtn.addEventListener("click", function () {
        if (state.lastExportBlob) {
          R.downloadBlob(state.lastExportBlob, state.lastExportName || "redacted.pdf");
        }
      });
    }
    if (modifyMoreBtn) {
      modifyMoreBtn.addEventListener("click", function () {
        const ws = document.getElementById("workspace");
        const card = document.getElementById("resultsCard");
        if (card) card.classList.remove("active");
        if (ws) ws.classList.add("active");
        R.renderActivePage();
      });
    }

    // Password Modal
    const pwdForm = document.getElementById("passwordForm");
    const pwdCancel = document.getElementById("passwordCancelBtn");
    if (pwdForm) {
      pwdForm.addEventListener("submit", function (e) {
        e.preventDefault();
        const val = document.getElementById("pdfPasswordInput")?.value || "";
        R.submitPasswordUnlock(val);
      });
    }
    if (pwdCancel) pwdCancel.addEventListener("click", R.closePasswordModal);

    // Recovery Banner & Navbar Recovery Button
    const restoreBtn = document.getElementById("restoreRecoveryBtn");
    const dismissBtn = document.getElementById("dismissRecoveryBtn");
    const navRecBtn = document.getElementById("recoveryBtn");

    async function restoreSaved() {
      const rec = await R.getRecoverySession();
      if (!rec || !rec.blob) {
        R.showToast("No saved session found.");
        return;
      }
      const banner = document.getElementById("recoveryBanner");
      if (banner) banner.style.display = "none";
      await R.loadPdfFile(rec.blob, rec.fileName, rec);
    }

    if (restoreBtn) restoreBtn.addEventListener("click", restoreSaved);
    if (navRecBtn) navRecBtn.addEventListener("click", restoreSaved);
    if (dismissBtn) {
      dismissBtn.addEventListener("click", async function () {
        const banner = document.getElementById("recoveryBanner");
        if (banner) banner.style.display = "none";
        await R.clearRecoverySession();
      });
    }

    // FAQ Accordion
    document.querySelectorAll(".faq-q").forEach(function (btn) {
      btn.addEventListener("click", function () {
        const item = btn.closest(".faq-item");
        if (!item) return;
        const isOpen = item.classList.toggle("open");
        btn.setAttribute("aria-expanded", isOpen ? "true" : "false");
      });
    });

    // Keyboard Shortcuts
    window.addEventListener("keydown", function (e) {
      if (!state.pdfJsDoc) return;
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) R.redo();
        else R.undo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        R.redo();
        return;
      }

      if (e.key === "Escape") {
        if (state.selectedMarkId || state.spotlightMarkId || state.focusedMatchId) {
          state.selectedMarkId = null;
          state.spotlightMarkId = null;
          state.focusedMatchId = null;
          R.renderMarksOverlay();
          R.renderMarksList();
          R.renderMatchesList();
        }
        return;
      }

      if ((e.key === "Delete" || e.key === "Backspace") && state.selectedMarkId) {
        e.preventDefault();
        R.deleteMark(state.selectedMarkId);
        return;
      }

      if (
        state.selectedMarkId &&
        ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].indexOf(e.key) !== -1
      ) {
        e.preventDefault();
        const m = state.marks.find(function (x) {
          return x.id === state.selectedMarkId;
        });
        if (!m) return;
        const step = e.shiftKey ? 0.01 : 0.0025;
        if (!e.repeat) R.pushHistory();
        if (e.key === "ArrowLeft") m.xPct = R.clamp(m.xPct - step, 0, 1 - m.wPct);
        if (e.key === "ArrowRight") m.xPct = R.clamp(m.xPct + step, 0, 1 - m.wPct);
        if (e.key === "ArrowUp") m.yPct = R.clamp(m.yPct - step, 0, 1 - m.hPct);
        if (e.key === "ArrowDown") m.yPct = R.clamp(m.yPct + step, 0, 1 - m.hPct);
        R.renderMarksOverlay();
      }
    });
  }

  async function init() {
    initThemeAndNav();
    R.initOverlayHandlers();
    bindEvents();

    const rec = await R.getRecoverySession();
    if (rec && rec.blob) {
      const banner = document.getElementById("recoveryBanner");
      const badge = document.getElementById("recoveryBadge");
      const nameEl = document.getElementById("recoveryFileName");
      if (badge) badge.style.display = "block";
      if (nameEl) {
        nameEl.textContent =
          "Restore \"" +
          (rec.fileName || "document.pdf") +
          "\" (" +
          ((rec.marks && rec.marks.length) || 0) +
          " mark(s))?";
      }
      if (banner && !state.pdfJsDoc) banner.style.display = "flex";
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
