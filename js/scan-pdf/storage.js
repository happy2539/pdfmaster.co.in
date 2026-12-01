/**
 * PDFMaster - Scan PDF (Doc Scanner & Shadow Removal Studio)
 * Module: storage.js
 * IndexedDB Session Recovery & Toast Notification helpers.
 */
(function () {
  "use strict";

  window.PDFScan = window.PDFScan || {};
  const PDFScan = window.PDFScan;
  const CONSTANTS = PDFScan.CONSTANTS;
  const state = PDFScan.state;
  const DOM = PDFScan.DOM;

  let toastTimer = null;
  function showToast(msg, type = "info", dur = 3600, onClick = null, actionText = null) {
    const container = DOM.toastContainer || document.getElementById("toastContainer");
    if (!container) return;

    clearTimeout(toastTimer);
    container.innerHTML = "";

    const toast = document.createElement("div");
    toast.className = `toast ${type}${onClick ? " toast-clickable" : ""}`;

    const icon = document.createElement("span");
    icon.className = "toast-icon";
    if (type === "success") {
      icon.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>`;
    } else if (type === "error") {
      icon.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`;
    } else if (type === "warning") {
      icon.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`;
    } else {
      icon.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`;
    }

    const span = document.createElement("span");
    span.className = "toast-msg";
    span.textContent = msg;

    toast.appendChild(icon);
    toast.appendChild(span);

    if (actionText && typeof onClick === "function") {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "toast-btn";
      btn.textContent = actionText;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        toast.remove();
        onClick();
      });
      toast.appendChild(btn);
    } else if (typeof onClick === "function") {
      toast.addEventListener("click", () => {
        toast.remove();
        onClick();
      });
    }

    container.appendChild(toast);
    requestAnimationFrame(() => toast.classList.add("show"));

    toastTimer = setTimeout(() => {
      toast.classList.remove("show");
      setTimeout(() => toast.remove(), 260);
    }, dur);
  }

  let dbPromise = null;
  let saveTimer = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(CONSTANTS.DB_NAME, CONSTANTS.DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains("settings")) {
          db.createObjectStore("settings");
        }
        if (!db.objectStoreNames.contains("scan_pages")) {
          db.createObjectStore("scan_pages");
        }
      };
      req.onsuccess = (e) => resolve(e.target.result);
      req.onerror = (e) => reject(e.target.error);
    });
    return dbPromise;
  }

  function updateRecoveryBadge(hasData) {
    const badge = DOM.recoveryBadge || document.getElementById("recoveryBadge");
    if (badge) {
      badge.style.display = hasData ? "block" : "none";
    }
  }

  function scheduleDBSave() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveSessionToDB();
    }, 450);
  }

  async function saveSessionToDB() {
    if (!state.pages || !state.pages.length) return false;
    try {
      // Read all buffers BEFORE opening transaction (prevents Safari/Firefox transaction auto-commit)
      const serializedPages = await Promise.all(
        state.pages.map(async (p) => {
          let bytes = p._cachedBytes;
          if (!bytes && p.rawBlob) {
            bytes = await p.rawBlob.arrayBuffer();
            p._cachedBytes = bytes;
          }
          return {
            id: p.id,
            name: p.name,
            size: p.size,
            mimeType: p.mimeType || "image/jpeg",
            width: p.width,
            height: p.height,
            rotation: p.rotation || 0,
            quad: PDFScan.cloneQuad(p.quad),
            autoQuad: PDFScan.cloneQuad(p.autoQuad || p.quad),
            edgeConfidence: p.edgeConfidence || 0,
            edgeMethod: p.edgeMethod || "auto",
            filter: p.filter || CONSTANTS.DEFAULT_FILTER,
            adjustments: { ...(p.adjustments || CONSTANTS.DEFAULT_ADJUSTMENTS) },
            bytes: bytes ? bytes.slice(0) : new ArrayBuffer(0),
            createdAt: p.createdAt || Date.now(),
          };
        }),
      );

      const sessionMeta = {
        timestamp: Date.now(),
        activePageId: state.activePageId,
        stageMode: state.stageMode,
        exportOptions: { ...state.exportOptions },
        isConversionComplete: !!state.isConversionComplete,
      };

      const db = await openDB();
      const tx = db.transaction(["settings", "scan_pages"], "readwrite");
      tx.objectStore("settings").put(sessionMeta, "session");
      tx.objectStore("scan_pages").put(serializedPages, "pages");

      await new Promise((res, rej) => {
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
        tx.onabort = () => rej(tx.error);
      });

      updateRecoveryBadge(!state.isConversionComplete);
      return true;
    } catch (err) {
      console.warn("[PDFScan] IndexedDB save skipped:", err);
      return false;
    }
  }

  async function markConversionCompleteInDB() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    try {
      const db = await openDB();
      const tx = db.transaction(["settings"], "readwrite");
      const store = tx.objectStore("settings");
      const req = store.get("session");
      req.onsuccess = () => {
        const s = req.result;
        if (s) {
          s.isConversionComplete = true;
          store.put(s, "session");
        }
      };
      updateRecoveryBadge(false);
    } catch (_) {
      updateRecoveryBadge(false);
    }
  }

  async function clearSessionFromDB() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    try {
      const db = await openDB();
      const tx = db.transaction(["settings", "scan_pages"], "readwrite");
      tx.objectStore("settings").clear();
      tx.objectStore("scan_pages").clear();
      await new Promise((res) => {
        tx.oncomplete = () => res();
        tx.onerror = () => res();
        tx.onabort = () => res();
      });
    } catch (_) {}
    updateRecoveryBadge(false);
  }

  async function loadSessionFromDB(isManual = false) {
    try {
      const db = await openDB();
      const tx = db.transaction(["settings", "scan_pages"], "readonly");
      const sReq = tx.objectStore("settings").get("session");
      const pReq = tx.objectStore("scan_pages").get("pages");

      const [session, storedPages] = await Promise.all([
        new Promise((res) => {
          sReq.onsuccess = () => res(sReq.result);
          sReq.onerror = () => res(null);
        }),
        new Promise((res) => {
          pReq.onsuccess = () => res(pReq.result);
          pReq.onerror = () => res(null);
        }),
      ]);

      const isComplete = Boolean(session && session.isConversionComplete);
      if (!storedPages || !Array.isArray(storedPages) || !storedPages.length || isComplete) {
        updateRecoveryBadge(false);
        if (isManual) {
          showToast(
            isComplete
              ? "Previous scan was already exported. Recovery only keeps unsaved sessions."
              : "No saved scan session found in local recovery storage.",
            "info",
          );
        }
        return false;
      }

      PDFScan.clearAllCaches();
      state.pages = storedPages.map((sp) => {
        const blob = new Blob([sp.bytes], { type: sp.mimeType || "image/jpeg" });
        return {
          id: sp.id,
          name: sp.name || "scan.jpg",
          size: sp.size || blob.size,
          mimeType: sp.mimeType || "image/jpeg",
          rawBlob: blob,
          _cachedBytes: sp.bytes,
          width: sp.width,
          height: sp.height,
          rotation: sp.rotation || 0,
          quad: PDFScan.cloneQuad(sp.quad),
          autoQuad: PDFScan.cloneQuad(sp.autoQuad || sp.quad),
          edgeConfidence: sp.edgeConfidence || 0,
          edgeMethod: sp.edgeMethod || "auto",
          filter: sp.filter || CONSTANTS.DEFAULT_FILTER,
          adjustments: { ...(sp.adjustments || CONSTANTS.DEFAULT_ADJUSTMENTS) },
          thumbUrl: null,
          createdAt: sp.createdAt || Date.now(),
        };
      });

      if (session) {
        state.activePageId = session.activePageId || state.pages[0].id;
        state.stageMode = session.stageMode || "preview";
        if (session.exportOptions && session.exportOptions.fileName) {
          state.exportOptions.fileName = session.exportOptions.fileName;
        }
      }

      state.isConversionComplete = false;
      if (PDFScan.ui && PDFScan.ui.restoreWorkspaceFromState) {
        await PDFScan.ui.restoreWorkspaceFromState();
      }
      updateRecoveryBadge(true);
      if (isManual) {
        showToast(
          `Restored ${state.pages.length} scanned page${state.pages.length > 1 ? "s" : ""} & edge marks!`,
          "success",
        );
      }
      return true;
    } catch (err) {
      console.warn("[PDFScan] Session restore error:", err);
      if (isManual) {
        showToast("Could not restore scan session.", "error");
      }
      return false;
    }
  }

  async function checkStoredSessionAvailable(notify = false) {
    try {
      const db = await openDB();
      const tx = db.transaction(["settings", "scan_pages"], "readonly");
      const sReq = tx.objectStore("settings").get("session");
      const pReq = tx.objectStore("scan_pages").get("pages");

      const [session, storedPages] = await Promise.all([
        new Promise((res) => {
          sReq.onsuccess = () => res(sReq.result);
          sReq.onerror = () => res(null);
        }),
        new Promise((res) => {
          pReq.onsuccess = () => res(pReq.result);
          pReq.onerror = () => res(null);
        }),
      ]);

      const hasSession = Boolean(
        storedPages &&
          Array.isArray(storedPages) &&
          storedPages.length &&
          !(session && session.isConversionComplete),
      );
      updateRecoveryBadge(hasSession);

      if (hasSession && notify && !state.pages.length) {
        const count = storedPages.length;
        showToast(
          `Unsaved scan session (${count} page${count > 1 ? "s" : ""}) available locally.`,
          "info",
          7500,
          () => loadSessionFromDB(true),
          "Restore",
        );
      }
      return hasSession;
    } catch (_) {
      updateRecoveryBadge(false);
      return false;
    }
  }

  function initRecovery() {
    const btn = DOM.recoveryBtn || document.getElementById("recoveryBtn");
    if (btn) {
      btn.addEventListener("click", () => loadSessionFromDB(true));
    }
    setTimeout(() => checkStoredSessionAvailable(true), 450);
  }

  PDFScan.storage = {
    showToast,
    scheduleDBSave,
    saveSessionToDB,
    markConversionCompleteInDB,
    clearSessionFromDB,
    loadSessionFromDB,
    checkStoredSessionAvailable,
    updateRecoveryBadge,
    initRecovery,
  };
})();
