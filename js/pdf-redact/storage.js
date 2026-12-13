/**
 * PDFMaster - Redact PDF: Undo/Redo History & IndexedDB Session/Export Storage
 */
(function () {
  "use strict";

  window.PDFRedact = window.PDFRedact || {};
  const R = window.PDFRedact;
  const state = R.state;

  let dbPromise = null;
  let saveTimer = null;

  R.openDB = function () {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (typeof indexedDB === "undefined") {
        reject(new Error("IndexedDB unavailable"));
        return;
      }
      const req = indexedDB.open(R.DB_NAME, R.DB_VERSION);
      req.onupgradeneeded = function (e) {
        const db = e.target.result;
        if (!db.objectStoreNames.contains("session")) {
          db.createObjectStore("session", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("rendered_pages")) {
          db.createObjectStore("rendered_pages");
        }
      };
      req.onsuccess = function () {
        resolve(req.result);
      };
      req.onerror = function () {
        reject(req.error);
      };
    });
    return dbPromise;
  };

  R.pushHistory = function () {
    state.history.push(JSON.stringify(state.marks));
    if (state.history.length > R.MAX_HISTORY) {
      state.history.shift();
    }
    state.future = [];
    if (R.updateUndoRedoBtns) R.updateUndoRedoBtns();
    R.scheduleSessionSave();
  };

  R.undo = function () {
    if (state.history.length === 0) return;
    state.future.push(JSON.stringify(state.marks));
    state.marks = JSON.parse(state.history.pop());
    state.selectedMarkId = null;
    state.spotlightMarkId = null;
    state.focusedMatchId = null;
    if (R.renderMarksOverlay) R.renderMarksOverlay();
    if (R.renderMarksList) R.renderMarksList();
    if (R.syncMatchesWithMarks) R.syncMatchesWithMarks();
    if (R.updateThumbBadges) R.updateThumbBadges();
    if (R.updateUndoRedoBtns) R.updateUndoRedoBtns();
    R.scheduleSessionSave();
    R.showToast("Undo");
  };

  R.redo = function () {
    if (state.future.length === 0) return;
    state.history.push(JSON.stringify(state.marks));
    state.marks = JSON.parse(state.future.pop());
    state.selectedMarkId = null;
    state.spotlightMarkId = null;
    state.focusedMatchId = null;
    if (R.renderMarksOverlay) R.renderMarksOverlay();
    if (R.renderMarksList) R.renderMarksList();
    if (R.syncMatchesWithMarks) R.syncMatchesWithMarks();
    if (R.updateThumbBadges) R.updateThumbBadges();
    if (R.updateUndoRedoBtns) R.updateUndoRedoBtns();
    R.scheduleSessionSave();
    R.showToast("Redo");
  };

  R.updateUndoRedoBtns = function () {
    const u = document.getElementById("undoBtn");
    const r = document.getElementById("redoBtn");
    if (u) u.disabled = state.history.length === 0;
    if (r) r.disabled = state.future.length === 0;
  };

  R.scheduleSessionSave = function () {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      R.saveSession();
    }, 450);
  };

  R.saveSession = async function () {
    if (!state.fileBlob || !state.fileName) return;
    try {
      const db = await R.openDB();
      await new Promise(function (resolve, reject) {
        const tx = db.transaction("session", "readwrite");
        tx.objectStore("session").put({
          id: "active_session",
          fileName: state.fileName,
          fileSize: state.fileSize,
          totalPages: state.totalPages,
          blob: state.fileBlob,
          marks: state.marks,
          settings: state.settings,
          timestamp: Date.now(),
        });
        tx.oncomplete = resolve;
        tx.onerror = function () {
          reject(tx.error);
        };
      });
      const badge = document.getElementById("recoveryBadge");
      if (badge) badge.style.display = "block";
    } catch (_) {}
  };

  R.getRecoverySession = async function () {
    try {
      const db = await R.openDB();
      return await new Promise(function (resolve) {
        const tx = db.transaction("session", "readonly");
        const req = tx.objectStore("session").get("active_session");
        req.onsuccess = function () {
          resolve(req.result || null);
        };
        req.onerror = function () {
          resolve(null);
        };
      });
    } catch (_) {
      return null;
    }
  };

  R.clearRecoverySession = async function () {
    try {
      const db = await R.openDB();
      await new Promise(function (resolve) {
        const tx = db.transaction("session", "readwrite");
        tx.objectStore("session").delete("active_session");
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      });
      const badge = document.getElementById("recoveryBadge");
      if (badge) badge.style.display = "none";
    } catch (_) {}
  };

  // Disk-backed page cache during multi-page export to keep JS heap flat
  R.storeRenderedPage = async function (pageNum, record) {
    try {
      const db = await R.openDB();
      await new Promise(function (resolve, reject) {
        const tx = db.transaction("rendered_pages", "readwrite");
        tx.objectStore("rendered_pages").put(record, pageNum);
        tx.oncomplete = resolve;
        tx.onerror = function () {
          reject(tx.error);
        };
      });
      return true;
    } catch (_) {
      return false;
    }
  };

  R.getRenderedPage = async function (pageNum) {
    try {
      const db = await R.openDB();
      return await new Promise(function (resolve) {
        const tx = db.transaction("rendered_pages", "readonly");
        const req = tx.objectStore("rendered_pages").get(pageNum);
        req.onsuccess = function () {
          resolve(req.result || null);
        };
        req.onerror = function () {
          resolve(null);
        };
      });
    } catch (_) {
      return null;
    }
  };

  R.deleteRenderedPage = async function (pageNum) {
    try {
      const db = await R.openDB();
      const tx = db.transaction("rendered_pages", "readwrite");
      tx.objectStore("rendered_pages").delete(pageNum);
    } catch (_) {}
  };

  R.clearRenderedPages = async function () {
    try {
      const db = await R.openDB();
      await new Promise(function (resolve) {
        const tx = db.transaction("rendered_pages", "readwrite");
        tx.objectStore("rendered_pages").clear();
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      });
    } catch (_) {}
  };
})();
