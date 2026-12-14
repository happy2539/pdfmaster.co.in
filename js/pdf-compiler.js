/* ═══════════════════════════════════════════════════
   THEME TOGGLE
═══════════════════════════════════════════════════ */
const btn = document.getElementById("themeBtn");
const sunIcon = document.getElementById("sunIcon");
const moonIcon = document.getElementById("moonIcon");
const root = document.documentElement;

function applyTheme(theme) {
  root.setAttribute("data-theme", theme);
  localStorage.setItem("pdfmaster-theme", theme);
  if (theme === "dark") {
    if (sunIcon) sunIcon.style.display = "block";
    if (moonIcon) moonIcon.style.display = "none";
  } else {
    if (sunIcon) sunIcon.style.display = "none";
    if (moonIcon) moonIcon.style.display = "block";
  }
}

// Expose globally so festival engine can sync when KV response arrives
window.PDFMasterApplyTheme = applyTheme;

let initialTheme = "light";
try {
  const festRaw = localStorage.getItem("pdfmaster_festival_theme");
  const fest = festRaw ? JSON.parse(festRaw) : null;
  const userToggled = sessionStorage.getItem("pdfmaster_user_toggled_theme");

  const isScheduleActive = (f) => {
    if (!f || !f.active || !f.theme || f.theme === "none") return false;
    const now = Date.now();
    if (f.startDate) {
      const s = new Date(f.startDate).getTime();
      if (!isNaN(s) && s > now) return false;
    }
    if (f.endDate) {
      const e = new Date(f.endDate).getTime();
      if (!isNaN(e) && e < now) return false;
    }
    return true;
  };

  const isFestActive = isScheduleActive(fest);

  if (!isFestActive) {
    root.removeAttribute("data-festival");
  }

  if (!userToggled && isFestActive && (fest.initialThemeMode === "dark" || fest.initialThemeMode === "light")) {
    initialTheme = fest.initialThemeMode;
  } else {
    initialTheme = localStorage.getItem("pdfmaster-theme") || "light";
  }
} catch (_) {
  initialTheme = localStorage.getItem("pdfmaster-theme") || "light";
}

applyTheme(initialTheme);

btn?.addEventListener("click", () => {
  sessionStorage.setItem("pdfmaster_user_toggled_theme", "true");
  const current = root.getAttribute("data-theme") || "light";
  const next = current === "dark" ? "light" : "dark";
  applyTheme(next);
});

/* ═══════════════════════════════════════════════════
   HAMBURGER SIDE MENU & OPTIONS TOGGLE
═══════════════════════════════════════════════════ */
const hamburgerBtn = document.getElementById("hamburgerBtn");
const sideMenu = document.getElementById("sideMenu");
const sideOverlay = document.getElementById("sideOverlay");
const closeMenuBtn = document.getElementById("closeMenuBtn");

if (hamburgerBtn) {
  const openSideMenu = () => {
    hamburgerBtn.classList.add("open");
    sideMenu?.classList.add("open");
    sideOverlay?.classList.add("open");
    hamburgerBtn.setAttribute("aria-expanded", "true");
  };
  const closeSideMenu = () => {
    hamburgerBtn.classList.remove("open");
    sideMenu?.classList.remove("open");
    sideOverlay?.classList.remove("open");
    hamburgerBtn.setAttribute("aria-expanded", "false");
  };

  hamburgerBtn.addEventListener("click", () =>
    hamburgerBtn.classList.contains("open") ? closeSideMenu() : openSideMenu()
  );
  closeMenuBtn?.addEventListener("click", closeSideMenu);
  sideOverlay?.addEventListener("click", closeSideMenu);
  sideMenu?.querySelectorAll("a").forEach((a) => a.addEventListener("click", closeSideMenu));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && hamburgerBtn.classList.contains("open")) {
      closeSideMenu();
    }
  });
}

const optionsToggleBtn = document.getElementById("optionsToggleBtn");
const optionsSection = document.getElementById("optionsSection");
if (optionsToggleBtn && optionsSection) {
  optionsToggleBtn.addEventListener("click", () => {
    optionsSection.classList.toggle("open");
  });
}

/* ═══════════════════════════════════════════════════
   MINI TOGGLES
═══════════════════════════════════════════════════ */
document.querySelectorAll(".mini-toggle").forEach((btn) => {
  btn.setAttribute("aria-pressed", btn.classList.contains("on") ? "true" : "false");
  btn.addEventListener("click", () => {
    btn.classList.toggle("on");
    btn.setAttribute("aria-pressed", btn.classList.contains("on") ? "true" : "false");
  });
});

document.querySelectorAll(".toggle-row").forEach((row) => {
  row.addEventListener("click", (e) => {
    if (e.target.closest(".mini-toggle, a, input, select, button")) return;
    const btn = row.querySelector(".mini-toggle");
    if (btn) btn.click();
  });
});


/* ═══════════════════════════════════════════════════
   TOAST NOTIFICATIONS
═══════════════════════════════════════════════════ */
function showToast(msg, type = "info", duration = 3500, onClick = null, actionText = null) {
  const container = document.getElementById("toastContainer");
  if (!container) return;
  const toast = document.createElement("div");
  toast.className = `toast ${type}${onClick ? " toast-clickable" : ""}`;
  
  const iconHtml = type === "success" 
    ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>'
    : type === "error"
      ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>'
      : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>';

  const actionHtml = actionText
    ? `<button type="button" class="toast-btn">${actionText}</button>`
    : "";

  toast.innerHTML = `<span style="display:flex;align-items:center;justify-content:center;flex-shrink:0;">${iconHtml}</span> <span style="flex:1;">${msg}</span> ${actionHtml}`;
  container.appendChild(toast);

  let isRemoved = false;
  const removeToast = () => {
    if (isRemoved) return;
    isRemoved = true;
    toast.style.animation = "toastOut 0.3s ease forwards";
    setTimeout(() => toast.remove(), 300);
  };

  const timer = setTimeout(removeToast, duration);

  if (typeof onClick === "function") {
    toast.addEventListener("click", (e) => {
      clearTimeout(timer);
      removeToast();
      onClick(e);
    });
  }
}

/* ═══════════════════════════════════════════════════
   FAQ ACCORDION
═══════════════════════════════════════════════════ */
document.querySelectorAll(".faq-item").forEach((item) => {
  item.querySelector(".faq-question").addEventListener("click", () => {
    const isOpen = item.classList.contains("open");
    document
      .querySelectorAll(".faq-item.open")
      .forEach((i) => i.classList.remove("open"));
    if (!isOpen) item.classList.add("open");
  });
});

/* ═══════════════════════════════════════════════════
   BACK TO TOP
═══════════════════════════════════════════════════ */
const b2tBtn = document.getElementById("b2t");
window.addEventListener("scroll", () => {
  b2tBtn.classList.toggle("show", window.scrollY > 400);
});
b2tBtn.addEventListener("click", () =>
  window.scrollTo({ top: 0, behavior: "smooth" }),
);

/* ═══════════════════════════════════════════════════
   PDF MERGER CLASS
═══════════════════════════════════════════════════ */
class PDFCompiler {
  constructor() {
    this.files = [];
    this.sortable = null;
    this.dbPromise = null;
    this.qpdfPromise = null;
    this.saveTimer = null;
    this.isConversionComplete = false;
    this.lastMergedBlob = null;
    this.lastMergedName = null;
    this.init();
  }

  invalidateMergedPdf() {
    this.lastMergedBlob = null;
    this.lastMergedName = null;
    this.isConversionComplete = false;
    const readyBtn = document.getElementById("downloadReadyBtn");
    if (readyBtn) readyBtn.style.display = "none";
  }

  init() {
    /* Upload area events */
    const uploadArea = document.getElementById("uploadArea");
    const fileInput = document.getElementById("fileInput");
    const browseBtn = document.getElementById("browseBtn");
    const addMoreBtn = document.getElementById("addMoreBtn");
    const addMoreInput = document.getElementById("addMoreInput");
    const mergeBtn = document.getElementById("mergePdfBtn");
    const clearBtn = document.getElementById("clearAllBtn");
    const sortName = document.getElementById("sortByName");
    const sortSize = document.getElementById("sortBySize");
    const sortPages = document.getElementById("sortByPages");
    const recoveryBtn = document.getElementById("recoveryBtn");

    uploadArea.addEventListener("click", (e) => {
      if (e.target !== browseBtn) fileInput.click();
    });
    browseBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      fileInput.click();
    });
    fileInput.addEventListener("change", (e) =>
      this.handleFiles(e.target.files),
    );
    addMoreBtn.addEventListener("click", () => addMoreInput.click());
    addMoreInput.addEventListener("change", (e) =>
      this.handleFiles(e.target.files),
    );
    mergeBtn.addEventListener("click", () => this.merge());
    clearBtn.addEventListener("click", () => this.clearAll());
    sortName.addEventListener("click", () => this.sort("name"));
    sortSize.addEventListener("click", () => this.sort("size"));
    sortPages.addEventListener("click", () => this.sort("pages"));

    if (recoveryBtn) {
      recoveryBtn.addEventListener("click", () => {
        this.loadSessionFromDB(true);
      });
    }

    /* Option inputs change auto-save */
    ["pdfName", "metaTitle", "metaAuthor", "metaSubject"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener("input", () => {
        this.invalidateMergedPdf();
        this.scheduleDBSave();
      });
    });

    ["toggleBlankPage", "togglePageNumbers", "toggleBookmarks"].forEach((id) => {
      const toggleEl = document.getElementById(id);
      if (toggleEl) {
        toggleEl.addEventListener("click", () => {
          this.invalidateMergedPdf();
          this.scheduleDBSave();
        });
      }
    });

    // Global download button click listener: when user clicks any download button, delete recovery session
    document.addEventListener("click", (e) => {
      const dlBtn = e.target.closest(
        "#downloadReadyBtn, #pdfmPopupDownloadBtn, .btn-download-ready, .popup-download-btn",
      );
      if (dlBtn) {
        this.clearSessionFromDB();
      }
    });

    // Universal popup download completion listener
    window.addEventListener("pdfmaster:file-downloaded", () => {
      this.clearSessionFromDB();
    });

    uploadArea.addEventListener("dragover", (e) => {
      e.preventDefault();
      uploadArea.classList.add("dragover");
    });
    uploadArea.addEventListener("dragleave", (e) => {
      e.preventDefault();
      uploadArea.classList.remove("dragover");
    });
    uploadArea.addEventListener("drop", (e) => {
      e.preventDefault();
      uploadArea.classList.remove("dragover");
      this.handleFiles(e.dataTransfer.files);
    });

    // Also accept OS file drops on the workspace card when #uploadArea is hidden
    const toolCard = document.querySelector(".tool-card");
    if (toolCard) {
      toolCard.addEventListener("dragover", (e) => {
        if (this.files.length > 0 && e.dataTransfer?.types?.includes("Files")) {
          e.preventDefault();
        }
      });
      toolCard.addEventListener("drop", (e) => {
        if (this.files.length > 0 && e.dataTransfer?.files?.length) {
          e.preventDefault();
          this.handleFiles(e.dataTransfer.files);
        }
      });
    }

    /* Event Delegation for File Actions */
    const fileListContainer = document.getElementById("fileListContainer");
    if (fileListContainer) {
      fileListContainer.addEventListener("click", (e) => {
        const btn = e.target.closest(".file-order-btn, .file-remove-btn");
        if (!btn || btn.disabled) return;

        const fileItem = btn.closest(".file-item");
        const id = btn.dataset.id || fileItem?.dataset?.id;
        if (!id) return;

        e.preventDefault();
        e.stopPropagation();

        if (btn.classList.contains("file-remove-btn") || btn.dataset.action === "remove") {
          this.removeFile(id);
        } else if (btn.classList.contains("move-up") || btn.dataset.action === "move-up") {
          this.moveUp(id);
        } else if (btn.classList.contains("move-down") || btn.dataset.action === "move-down") {
          this.moveDown(id);
        }
      });
    }

    // Check stored session on startup
    this.checkStoredSessionAvailable(true);
    this.updateButtons();
  }

  /** Check head and tail of raw PDF bytes for an encryption dictionary. */
  isPdfEncryptedBytes(bytes) {
    try {
      const dec = new TextDecoder("latin1");
      const head = dec.decode(bytes.subarray(0, Math.min(bytes.length, 16384)));
      const tail = dec.decode(
        bytes.subarray(Math.max(0, bytes.length - 16384)),
      );
      return /\/Encrypt\b/.test(head) || /\/Encrypt\b/.test(tail);
    } catch (_) {
      return false;
    }
  }

  /** Lazy-load and instantiate QPDF WebAssembly once per session. */
  async getQPDF() {
    if (!this.qpdfPromise) {
      this.qpdfPromise = (async () => {
        if (
          typeof window.createQPDFModule !== "function" &&
          typeof window.Module !== "function"
        ) {
          await new Promise((resolve, reject) => {
            const existing = document.querySelector(
              'script[data-qpdf-vendor="true"], script[src*="qpdf.js"]',
            );
            if (existing) {
              if (
                typeof window.createQPDFModule === "function" ||
                typeof window.Module === "function"
              ) {
                resolve();
                return;
              }
              existing.addEventListener("load", resolve, { once: true });
              existing.addEventListener(
                "error",
                () => reject(new Error("Failed to load QPDF engine.")),
                { once: true },
              );
              return;
            }
            const s = document.createElement("script");
            s.src = "/assets/vendor/qpdf.js";
            s.async = true;
            s.dataset.qpdfVendor = "true";
            s.onload = () => resolve();
            s.onerror = () => reject(new Error("Failed to load QPDF engine."));
            document.head.appendChild(s);
          });
        }

        const createModule = window.createQPDFModule || window.Module;
        if (typeof createModule !== "function") {
          throw new Error("QPDF WASM factory unavailable.");
        }

        return await createModule({
          locateFile: (p) =>
            p.endsWith(".wasm") ? "/assets/vendor/qpdf.wasm" : p,
          noInitialRun: true,
          print: () => {},
          printErr: () => {},
        });
      })().catch((err) => {
        this.qpdfPromise = null;
        throw err;
      });
    }
    return await this.qpdfPromise;
  }

  /** Decrypt raw PDF bytes with QPDF WASM and verify with pdf-lib. */
  async decryptPdfBytes(rawBytes, password = "") {
    const qpdf = await this.getQPDF();
    const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const inPath = `/in_${stamp}.pdf`;
    const outPath = `/out_${stamp}.pdf`;

    try {
      qpdf.FS.writeFile(inPath, rawBytes);
      const exitCode = qpdf.callMain([
        "--allow-weak-crypto",
        `--password=${password}`,
        inPath,
        "--decrypt",
        outPath,
      ]);

      if (exitCode !== 0 && exitCode !== 3) {
        return null;
      }

      const outBytes = qpdf.FS.readFile(outPath);
      if (!outBytes || outBytes.byteLength === 0) {
        return null;
      }

      const cleanBuf = outBytes.slice().buffer;
      const doc = await PDFLib.PDFDocument.load(cleanBuf, {
        ignoreEncryption: false,
      });
      return { buf: cleanBuf, doc };
    } catch (_) {
      return null;
    } finally {
      try {
        qpdf.FS.unlink(inPath);
      } catch (_) {}
      try {
        qpdf.FS.unlink(outPath);
      } catch (_) {}
    }
  }

  /** Prompt user for a password and unlock the encrypted PDF locally via QPDF. */
  promptAndUnlockPdf(file, rawBytes, batchInfo = null) {
    const modal = document.getElementById("passwordModal");
    const form = document.getElementById("pdfPasswordForm");
    const input = document.getElementById("pdfPasswordInput");
    const eyeBtn = document.getElementById("togglePdfPasswordVis");
    const errEl = document.getElementById("pdfPasswordError");
    const nameEl = document.getElementById("lockedPdfName");
    const metaEl = document.getElementById("lockedPdfMeta");
    const skipBtn = document.getElementById("skipLockedPdfBtn");
    const closeBtn = document.getElementById("closePasswordModalBtn");
    const unlockBtn = document.getElementById("unlockLockedPdfBtn");

    if (!modal || !form || !input) {
      return Promise.resolve(null);
    }

    return new Promise((resolve) => {
      if (nameEl) nameEl.textContent = file.name;
      if (metaEl) {
        metaEl.textContent =
          batchInfo && batchInfo.total > 1
            ? `${batchInfo.index} of ${batchInfo.total}`
            : this.fmtSize(file.size);
      }
      input.value = "";
      input.type = "password";
      if (eyeBtn) eyeBtn.setAttribute("aria-label", "Show password");
      if (errEl) {
        errEl.hidden = true;
        errEl.textContent = "";
      }
      if (unlockBtn) {
        unlockBtn.disabled = false;
        unlockBtn.textContent = "Unlock & Add PDF";
      }

      let busy = false;
      const finish = (result) => {
        modal.classList.remove("show");
        form.removeEventListener("submit", onSubmit);
        skipBtn?.removeEventListener("click", onCancel);
        closeBtn?.removeEventListener("click", onCancel);
        eyeBtn?.removeEventListener("click", onToggleVis);
        document.removeEventListener("keydown", onKeyDown);
        resolve(result);
      };

      const onCancel = () => {
        if (!busy) finish(null);
      };

      const onKeyDown = (e) => {
        if (e.key === "Escape") onCancel();
      };

      const onToggleVis = () => {
        const showPlain = input.type === "password";
        input.type = showPlain ? "text" : "password";
        if (eyeBtn) {
          eyeBtn.setAttribute(
            "aria-label",
            showPlain ? "Hide password" : "Show password",
          );
        }
        input.focus();
      };

      const showError = (msg) => {
        if (errEl) {
          errEl.textContent = msg;
          errEl.hidden = false;
        }
        input.focus();
        input.select();
      };

      const onSubmit = async (e) => {
        e.preventDefault();
        if (busy) return;
        const password = input.value;
        if (!password) {
          showError("Please enter the PDF password.");
          return;
        }

        busy = true;
        if (errEl) errEl.hidden = true;
        if (unlockBtn) {
          unlockBtn.disabled = true;
          unlockBtn.textContent = "Unlocking…";
        }

        try {
          const unlocked = await this.decryptPdfBytes(rawBytes, password);
          if (unlocked) {
            finish(unlocked);
            return;
          }
          showError("Incorrect password. Please verify and try again.");
        } catch (err) {
          console.error("Unlock error:", err);
          showError("Could not initialize the unlock engine. Please try again.");
        } finally {
          busy = false;
          if (unlockBtn) {
            unlockBtn.disabled = false;
            unlockBtn.textContent = "Unlock & Add PDF";
          }
        }
      };

      form.addEventListener("submit", onSubmit);
      skipBtn?.addEventListener("click", onCancel);
      closeBtn?.addEventListener("click", onCancel);
      eyeBtn?.addEventListener("click", onToggleVis);
      document.addEventListener("keydown", onKeyDown);

      modal.classList.add("show");
      requestAnimationFrame(() => input.focus());
    });
  }

  async handleFiles(fileList) {
    const pdfs = Array.from(fileList).filter((f) => {
      if (
        f.type !== "application/pdf" &&
        !f.name.toLowerCase().endsWith(".pdf")
      ) {
        showToast(`"${f.name}" is not a PDF file.`, "error");
        return false;
      }
      return true;
    });
    if (!pdfs.length) return;

    const COMBINED_LOW_RAM_THRESHOLD = 50 * 1024 * 1024; // 50 MB combined threshold
    const currentTotalSize = this.files.reduce((sum, f) => sum + f.size, 0);
    const newBatchSize = pdfs.reduce((sum, f) => sum + f.size, 0);
    const combinedTotalSize = currentTotalSize + newBatchSize;
    const useLowRam = combinedTotalSize > COMBINED_LOW_RAM_THRESHOLD;

    // Show centered loading pop-up modal immediately
    this.showLoadingModal(
      true,
      "Loading PDF Files…",
      `Preparing ${pdfs.length} file${pdfs.length > 1 ? "s" : ""}…`,
      0,
    );

    // If transitioning existing files to Low-RAM mode because combined total now exceeds 50MB:
    if (useLowRam && currentTotalSize > 0) {
      for (let j = 0; j < this.files.length; j++) {
        const existingFile = this.files[j];
        if (!existingFile.isOffloaded && existingFile.buf) {
          await this.saveSingleFileToDB({
            id: existingFile.id,
            name: existingFile.name,
            size: existingFile.size,
            pages: existingFile.pages,
            isOffloaded: true,
            buf: existingFile.buf,
            fromPage: existingFile.fromPage || "",
            toPage: existingFile.toPage || "",
            order: j,
          });
          existingFile.isOffloaded = true;
          existingFile.buf = null; // Free RAM immediately
        }
      }
    }

    let addedCount = 0;

    for (let i = 0; i < pdfs.length; i++) {
      const file = pdfs[i];
      const currentPct = Math.round((i / pdfs.length) * 92);
      this.setLoadingProgress(currentPct);
      this.setLoadingText(
        `Reading file ${i + 1} of ${pdfs.length}: ${this.truncate(file.name, 26)} (${this.fmtSize(file.size)})…`,
      );

      // Yield execution to allow UI thread to paint the progress bar and update smooth animations
      await new Promise((resolve) => setTimeout(resolve, 20));

      try {
        let buf = await file.arrayBuffer();
        let doc = null;
        let unlockMode = null;

        try {
          doc = await PDFLib.PDFDocument.load(buf, {
            ignoreEncryption: false,
          });
        } catch (loadErr) {
          const u8 = new Uint8Array(buf);
          const looksEncrypted =
            /encrypt/i.test(loadErr?.message || "") ||
            this.isPdfEncryptedBytes(u8);

          if (!looksEncrypted) {
            throw loadErr;
          }

          this.setLoadingText(
            `Checking lock on ${this.truncate(file.name, 26)}…`,
          );
          const ownerUnlocked = await this.decryptPdfBytes(u8, "");

          if (ownerUnlocked) {
            buf = ownerUnlocked.buf;
            doc = ownerUnlocked.doc;
            unlockMode = "restrictions";
          } else {
            this.showLoadingModal(false);
            const promptUnlocked = await this.promptAndUnlockPdf(file, u8, {
              index: i + 1,
              total: pdfs.length,
            });

            if (!promptUnlocked) {
              showToast(`Skipped locked file "${file.name}".`, "info", 3500);
              if (i < pdfs.length - 1) {
                this.showLoadingModal(
                  true,
                  "Loading PDF Files…",
                  "Continuing…",
                  currentPct,
                );
              }
              continue;
            }

            buf = promptUnlocked.buf;
            doc = promptUnlocked.doc;
            unlockMode = "password";

            if (i < pdfs.length - 1) {
              this.showLoadingModal(
                true,
                "Loading PDF Files…",
                `Unlocked ${this.truncate(file.name, 26)}…`,
                currentPct,
              );
            }
          }
        }

        const pageCount = doc.getPageCount();
        const actualSize = buf.byteLength || file.size;
        const fileId =
          "pdf_" +
          Date.now().toString(36) +
          "_" +
          Math.random().toString(36).substring(2, 9);

        if (useLowRam) {
          // Combined total > 50MB: save buffer directly to IndexedDB to keep RAM footprint minimal
          await this.saveSingleFileToDB({
            id: fileId,
            name: file.name,
            size: actualSize,
            pages: pageCount,
            isOffloaded: true,
            buf: buf,
            fromPage: "",
            toPage: "",
            order: this.files.length,
          });

          // Dereference buffer so V8 GC immediately reclaims memory
          buf = null;

          this.files.push({
            id: fileId,
            name: file.name,
            size: actualSize,
            pages: pageCount,
            isOffloaded: true,
            buf: null, // Zero RAM retention
            fromPage: "",
            toPage: "",
          });
        } else {
          // Combined total <= 50MB: hold in RAM for maximum speed
          this.files.push({
            id: fileId,
            name: file.name,
            size: actualSize,
            pages: pageCount,
            isOffloaded: false,
            buf: buf, // Retained in RAM
            fromPage: "",
            toPage: "",
          });
        }

        addedCount++;
        if (unlockMode === "password") {
          showToast(`"${file.name}" unlocked and added!`, "success", 3500);
        } else if (unlockMode === "restrictions") {
          showToast(
            `Removed restrictions from "${file.name}" and added!`,
            "success",
            3500,
          );
        }
      } catch (err) {
        console.error(err);
        showToast(
          `Could not read "${file.name}". It may be damaged.`,
          "error",
          5000,
        );
      }
    }

    const loadingModalOpen = document
      .getElementById("loadingModal")
      ?.classList.contains("show");
    if (addedCount > 0 && loadingModalOpen) {
      this.setLoadingProgress(100);
      this.setLoadingText("All files loaded successfully!");
      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    this.showLoadingModal(false);
    this.invalidateMergedPdf();
    this.render();
    this.updateButtons();
    this.updateStats();
    this.checkDuplicates();
    this.scheduleDBSave();
    // Reset inputs so same file can be re-added
    document.getElementById("fileInput").value = "";
    document.getElementById("addMoreInput").value = "";
  }

  checkDuplicates() {
    const names = this.files.map((f) => f.name);
    const dups = names.filter((n, i) => names.indexOf(n) !== i);
    const warn = document.getElementById("dupWarn");
    const txt = document.getElementById("dupWarnText");
    if (dups.length) {
      txt.textContent = `Duplicate file(s) detected: ${[...new Set(dups)].join(", ")}`;
      warn.classList.add("show");
    } else {
      warn.classList.remove("show");
    }
  }

  render() {
    const container = document.getElementById("fileListContainer");
    if (!container) return;

    const hasFiles = this.files.length > 0;
    const title = document.getElementById("fileCountBadge");
    if (title) {
      title.textContent = hasFiles
        ? `(${this.files.length} file${this.files.length > 1 ? "s" : ""})`
        : "";
    }

    if (!hasFiles) {
      container.innerHTML = "";
      container.hidden = true;
      if (this.sortable) {
        try {
          this.sortable.destroy();
        } catch (e) {}
        this.sortable = null;
      }
      return;
    }
    container.hidden = false;

    const html = this.files
      .map(
        (f, idx) => `
      <div class="file-item" data-id="${f.id}">
        <div class="file-item-top">
          <div class="drag-handle" title="Drag to reorder" aria-label="Drag to reorder">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/>
              <circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/>
            </svg>
          </div>
          <div class="file-thumb">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/>
            </svg>
          </div>
          <div class="file-main">
            <div class="file-name-row">
              <span class="file-num-badge">#${idx + 1}</span>
              <div class="file-name" title="${this.escapeHtml(f.name)}">${this.escapeHtml(f.name)}</div>
            </div>
            <div class="file-meta">
              ${f.pages} page${f.pages !== 1 ? "s" : ""} · ${this.fmtSize(f.size)}${f.isOffloaded ? ` · <span class="badge-low-ram" title="Low-RAM Mode: Stored in IndexedDB to preserve system RAM">⚡ Low-RAM</span>` : ""}
            </div>
          </div>
          <button type="button" class="file-remove-btn mobile-remove-btn" data-action="remove" data-id="${f.id}" title="Remove file">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        <div class="file-item-bottom">
          <div class="page-range-row">
            <label>Pages:</label>
            <input type="number" class="page-from" data-id="${f.id}" min="1" max="${f.pages}" placeholder="1" value="${f.fromPage || ""}" title="From page" />
            <span class="page-range-sep">–</span>
            <input type="number" class="page-to" data-id="${f.id}" min="1" max="${f.pages}" placeholder="${f.pages}" value="${f.toPage || ""}" title="To page" />
            <span class="page-range-sep page-total-text">of ${f.pages}</span>
          </div>
          <div class="file-right">
            <div class="file-order-btns">
              <button type="button" class="file-order-btn move-up" data-action="move-up" data-id="${f.id}" title="Move up" ${idx === 0 ? "disabled" : ""}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="18 15 12 9 6 15"/></svg>
              </button>
              <button type="button" class="file-order-btn move-down" data-action="move-down" data-id="${f.id}" title="Move down" ${idx === this.files.length - 1 ? "disabled" : ""}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
              </button>
            </div>
            <button type="button" class="file-remove-btn desktop-remove-btn" data-action="remove" data-id="${f.id}" title="Remove file">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        </div>
      </div>
    `,
      )
      .join("");

    container.innerHTML = html;

    /* Attach direct onclick handlers to buttons on every render */
    container.querySelectorAll(".file-order-btn.move-up").forEach((btn) => {
      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const id = btn.getAttribute("data-id");
        if (id) this.moveUp(id);
      };
    });

    container.querySelectorAll(".file-order-btn.move-down").forEach((btn) => {
      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const id = btn.getAttribute("data-id");
        if (id) this.moveDown(id);
      };
    });

    container.querySelectorAll(".file-remove-btn").forEach((btn) => {
      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const id = btn.getAttribute("data-id");
        if (id) this.removeFile(id);
      };
    });

    /* Initialize Sortable */
    this.initSortable();

    /* Page range inputs live-update */
    container.querySelectorAll(".page-from").forEach((inp) => {
      inp.addEventListener("input", () => {
        const f = this.files.find((x) => String(x.id) === String(inp.dataset.id));
        if (f) {
          f.fromPage = inp.value;
          this.scheduleDBSave();
        }
      });
    });
    container.querySelectorAll(".page-to").forEach((inp) => {
      inp.addEventListener("input", () => {
        const f = this.files.find((x) => String(x.id) === String(inp.dataset.id));
        if (f) {
          f.toPage = inp.value;
          this.scheduleDBSave();
        }
      });
    });
  }

  initSortable() {
    const container = document.getElementById("fileListContainer");
    if (!container || !window.Sortable) return;
    if (this.sortable) {
      try {
        this.sortable.destroy();
      } catch (e) {}
      this.sortable = null;
    }
    this.sortable = Sortable.create(container, {
      handle: ".drag-handle",
      animation: 180,
      ghostClass: "sortable-ghost",
      chosenClass: "sortable-chosen",
      filter: ".empty-state, .file-order-btns, .file-order-btn, .file-remove-btn, input, button",
      preventOnFilter: false,
      onEnd: (evt) => {
        const oldIdx =
          evt.oldDraggableIndex !== undefined
            ? evt.oldDraggableIndex
            : evt.oldIndex;
        const newIdx =
          evt.newDraggableIndex !== undefined
            ? evt.newDraggableIndex
            : evt.newIndex;
        if (
          oldIdx !== undefined &&
          newIdx !== undefined &&
          oldIdx !== newIdx
        ) {
          const moved = this.files.splice(oldIdx, 1)[0];
          this.files.splice(newIdx, 0, moved);
          this.invalidateMergedPdf();
          this.render();
          this.updateButtons();
          this.updateStats();
          this.scheduleDBSave();
        }
      },
    });
  }

  removeFile(id) {
    this.files = this.files.filter((f) => String(f.id) !== String(id));
    this.deleteFileFromDB(id);
    this.invalidateMergedPdf();
    this.render();
    this.updateButtons();
    this.updateStats();
    this.checkDuplicates();
    this.scheduleDBSave();
  }

  moveUp(id) {
    if (this.files.length <= 1) {
      showToast("Add 2 or more PDF files to reorder.", "info", 2500);
      return;
    }
    const i = this.files.findIndex((f) => String(f.id) === String(id));
    if (i > 0) {
      const temp = this.files[i];
      this.files[i] = this.files[i - 1];
      this.files[i - 1] = temp;
    } else if (i === 0) {
      const item = this.files.shift();
      this.files.push(item);
    }
    this.invalidateMergedPdf();
    this.render();
    this.updateButtons();
    this.updateStats();
    this.scheduleDBSave();
  }

  moveDown(id) {
    if (this.files.length <= 1) {
      showToast("Add 2 or more PDF files to reorder.", "info", 2500);
      return;
    }
    const i = this.files.findIndex((f) => String(f.id) === String(id));
    if (i >= 0 && i < this.files.length - 1) {
      const temp = this.files[i];
      this.files[i] = this.files[i + 1];
      this.files[i + 1] = temp;
    } else if (i === this.files.length - 1) {
      const item = this.files.pop();
      this.files.unshift(item);
    }
    this.invalidateMergedPdf();
    this.render();
    this.updateButtons();
    this.updateStats();
    this.scheduleDBSave();
  }
  clearAll() {
    this.files = [];
    this.invalidateMergedPdf();
    this.render();
    this.updateButtons();
    this.updateStats();
    this.checkDuplicates();
    this.clearSessionFromDB();
  }
  sort(by) {
    if (by === "name") this.files.sort((a, b) => a.name.localeCompare(b.name));
    if (by === "size") this.files.sort((a, b) => b.size - a.size);
    if (by === "pages") this.files.sort((a, b) => b.pages - a.pages);
    this.invalidateMergedPdf();
    this.render();
    this.updateButtons();
    this.updateStats();
    this.scheduleDBSave();
  }
  updateButtons() {
    const mergeBtn = document.getElementById("mergePdfBtn");
    const clearBtn = document.getElementById("clearAllBtn");
    const uploadArea = document.getElementById("uploadArea");
    const actionRow = document.getElementById("actionRow") || document.querySelector(".action-row");
    const sortBtns = document.getElementById("sortBtns") || document.querySelector(".sort-btns");
    const optionsSection = document.getElementById("optionsSection");
    const hasFiles = this.files.length > 0;

    if (uploadArea) {
      uploadArea.hidden = hasFiles;
    }
    if (actionRow) {
      actionRow.style.display = hasFiles ? "" : "none";
    }
    if (sortBtns) {
      sortBtns.hidden = !hasFiles;
    }
    if (optionsSection) {
      optionsSection.hidden = !hasFiles;
      if (!hasFiles) optionsSection.classList.remove("open");
    }
    clearBtn.disabled = !hasFiles;
    mergeBtn.disabled = this.files.length < 2;
    mergeBtn.innerHTML =
      this.files.length < 2
        ? '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/></svg> Need 2+ PDFs to Merge'
        : '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/></svg> Merge &amp; Compile PDF';
  }
  updateStats() {
    const row = document.getElementById("statsRow");
    if (!this.files.length) {
      row.classList.remove("show");
      return;
    }
    row.classList.add("show");
    document.getElementById("statFiles").textContent = this.files.length;
    document.getElementById("statPages").textContent = this.files.reduce(
      (s, f) => s + f.pages,
      0,
    );
    document.getElementById("statSize").textContent = this.fmtSize(
      this.files.reduce((s, f) => s + f.size, 0),
    );
  }

  /* ═══════════════════════════════════════════════════
     INDEXEDDB SINGLE FILE & BUFFER HELPERS
  ═══════════════════════════════════════════════════ */
  async saveSingleFileToDB(record) {
    try {
      const db = await this.openDB();
      return new Promise((resolve, reject) => {
        const tx = db.transaction("files", "readwrite");
        const store = tx.objectStore("files");
        const req = store.put(record);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (err) {
      console.warn("Failed to save single file to IndexedDB:", err);
    }
  }

  async deleteFileFromDB(id) {
    try {
      const db = await this.openDB();
      const tx = db.transaction("files", "readwrite");
      tx.objectStore("files").delete(id);
    } catch (err) {
      console.warn("IndexedDB delete failed:", err);
    }
  }

  async getFileBuffer(fd) {
    // If small file loaded in RAM (< 50MB), return buffer directly
    if (!fd.isOffloaded && fd.buf) {
      return fd.buf;
    }

    // Offloaded file (>= 50MB): stream buffer on demand from IndexedDB
    const db = await this.openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("files", "readonly");
      const req = tx.objectStore("files").get(fd.id);
      req.onsuccess = () => {
        if (req.result && req.result.buf) {
          resolve(req.result.buf);
        } else {
          reject(
            new Error(
              `Buffer for file "${fd.name}" could not be retrieved from IndexedDB.`,
            ),
          );
        }
      };
      req.onerror = () => reject(req.error);
    });
  }

  async merge() {
    if (this.files.length < 2) {
      showToast("Please add at least 2 PDF files to merge.", "error");
      return;
    }

    const mergeStartTime = performance.now();
    const totalCombinedSize = this.files.reduce((s, f) => s + f.size, 0);
    const useLowRam =
      totalCombinedSize > 50 * 1024 * 1024 ||
      this.files.some((f) => f.isOffloaded);

    this.showLoadingModal(
      true,
      "Merging & Compiling PDFs…",
      "Initializing merge engine…",
      0,
    );

    try {
      const merged = await PDFLib.PDFDocument.create();
      const addBlank = Boolean(
        document.getElementById("toggleBlankPage")?.classList.contains("on"),
      );
      const addPageNumbers = Boolean(
        document.getElementById("togglePageNumbers")?.classList.contains("on"),
      );
      const preserveBookmarks =
        document.getElementById("toggleBookmarks")?.classList.contains("on") ??
        true;
      const metaTitle = document.getElementById("metaTitle").value.trim();
      const metaAuth = document.getElementById("metaAuthor").value.trim();
      const metaSub = document.getElementById("metaSubject").value.trim();
      const collectedOutlines = [];

      for (let i = 0; i < this.files.length; i++) {
        const fd = this.files[i];
        this.setLoadingProgress(Math.round((i / this.files.length) * 88));
        this.setLoadingText(
          `Merging file ${i + 1} of ${this.files.length}: ${this.truncate(fd.name, 28)}${fd.isOffloaded ? " [Streaming from IndexedDB]" : ""}…`,
        );

        // Yield to allow UI thread to paint the progress bar smoothly
        await new Promise((r) => setTimeout(r, 20));

        // Fetch buffer on demand (RAM if <50MB, IndexedDB if >=50MB)
        let fileBuffer = await this.getFileBuffer(fd);
        let srcDoc = await PDFLib.PDFDocument.load(fileBuffer);
        const total = srcDoc.getPageCount();
        const from = fd.fromPage ? Math.max(1, parseInt(fd.fromPage)) : 1;
        const to = fd.toPage ? Math.min(total, parseInt(fd.toPage)) : total;
        const indices = [];
        for (let p = from - 1; p < to; p++) indices.push(p);

        const pages = await merged.copyPages(srcDoc, indices);
        const srcPages = srcDoc.getPages();
        const pageRefMap = new Map();
        indices.forEach((srcIdx, j) => {
          const srcPage = srcPages[srcIdx];
          const copiedPage = pages[j];
          merged.addPage(copiedPage);
          if (srcPage?.ref?.tag && copiedPage?.ref) {
            pageRefMap.set(srcPage.ref.tag, copiedPage.ref);
          }
        });

        const namedDests = preserveBookmarks
          ? this.extractNamedDests(srcDoc)
          : null;
        indices.forEach((srcIdx, j) => {
          this.syncPageLinkAnnots(
            srcPages[srcIdx],
            pages[j],
            srcDoc,
            pageRefMap,
            namedDests,
            merged,
            preserveBookmarks,
          );
        });

        if (preserveBookmarks && pages.length > 0) {
          const docOutlines = this.collectOutlineItems(
            srcDoc,
            pageRefMap,
            namedDests,
            merged,
          );
          collectedOutlines.push(...docOutlines);
        }

        /* Blank separator */
        if (addBlank && i < this.files.length - 1 && pages.length > 0) {
          const [w, h] = [pages[0].getWidth(), pages[0].getHeight()];
          merged.addPage([w, h]);
        }

        // If file was offloaded, dereference immediately so GC reclaims memory before next file
        if (fd.isOffloaded) {
          fileBuffer = null;
          srcDoc = null;
        }
      }

      if (preserveBookmarks && collectedOutlines.length > 0) {
        this.writeMergedOutlines(merged, collectedOutlines);
      }

      if (addPageNumbers) {
        this.setLoadingProgress(90);
        this.setLoadingText("Adding page numbers…");
        await new Promise((r) => setTimeout(r, 20));
        await this.stampPageNumbers(merged);
      }

      /* Metadata */
      if (metaTitle) merged.setTitle(metaTitle);
      if (metaAuth) merged.setAuthor(metaAuth);
      if (metaSub) merged.setSubject(metaSub);
      merged.setProducer("PDFMaster – pdfmaster.co.in");
      merged.setCreator("PDFMaster");
      merged.setCreationDate(new Date());

      this.setLoadingProgress(92);
      this.setLoadingText("Finalising merged PDF…");
      await new Promise((r) => setTimeout(r, 20));

      const pdfBytes = await merged.save({
        useObjectStreams: true,
        addDefaultPage: false,
      });

      this.setLoadingProgress(100);
      this.setLoadingText("Merge complete! Preparing download…");
      await new Promise((r) => setTimeout(r, 300));
      this.showLoadingModal(false);

      const name =
        (
          document.getElementById("pdfName").value.trim() || "merged_document"
        ).replace(/\.pdf$/i, "") + ".pdf";
      const blob = new Blob([pdfBytes], { type: "application/pdf" });
      this.lastMergedBlob = blob;
      this.lastMergedName = name;
      this.isConversionComplete = true;

      // Mark merge complete in IndexedDB: session recovery only works if merge is incomplete
      this.markConversionCompleteInDB();

      // Activate on-page legacy Download button so user can download directly if popup is closed
      const readyBtn = document.getElementById("downloadReadyBtn");
      if (readyBtn) {
        readyBtn.style.display = "inline-flex";
        readyBtn.onclick = () => {
          if (!this.lastMergedBlob) return;
          const url = URL.createObjectURL(this.lastMergedBlob);
          const a = document.createElement("a");
          a.href = url;
          a.download = this.lastMergedName;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 60000);
          showToast(`"${this.lastMergedName}" downloaded successfully!`, "success", 4000);
          this.clearSessionFromDB();
        };
      }

      // Show universal popup modal
      if (window.PDFMasterPopup && typeof window.PDFMasterPopup.show === "function") {
        window.PDFMasterPopup.show({
          title: "Thank You for Using PDF<span>Master</span>!",
          desc: "Your PDF files have been combined into a single document. Everything was processed right on your device for <strong>100% privacy</strong>.",
          fileName: name,
          fileType: "pdf",
          fileDetails: `${this.files.length} files combined • 100% Private`,
          downloadText: "Download Merged PDF",
          toolName: "Merge PDF",
          durationMs: Math.max(1, Math.round(performance.now() - mergeStartTime)),
          blob: blob,
          syncButtonTextEl: "downloadReadyBtnText"
        });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        showToast(`"${name}" downloaded successfully!`, "success", 5000);
        this.clearSessionFromDB();
      }
    } catch (err) {
      console.error(err);
      this.isConversionComplete = false;
      this.scheduleDBSave();
      this.showLoadingModal(false);
      showToast(
        "Merge failed. One or more files may be encrypted or corrupted.",
        "error",
        6000,
      );
    }
  }

  /** Extract named destinations from /Dests and /Names/Dests into a Map. */
  extractNamedDests(srcDoc) {
    const destMap = new Map();
    const { PDFName, PDFDict, PDFArray, PDFString, PDFHexString } = PDFLib;
    const ctx = srcDoc.context;

    const addEntry = (keyStr, valRaw) => {
      if (!keyStr || !valRaw) return;
      const val = ctx.lookup(valRaw);
      if (val instanceof PDFArray) {
        destMap.set(keyStr, val);
      } else if (val instanceof PDFDict) {
        const d = ctx.lookup(val.get(PDFName.of("D")));
        if (d instanceof PDFArray) destMap.set(keyStr, d);
      }
    };

    const legacyDests = ctx.lookup(srcDoc.catalog.get(PDFName.of("Dests")));
    if (legacyDests instanceof PDFDict) {
      for (const [k, v] of legacyDests.entries()) {
        addEntry(k.decodeText ? k.decodeText() : String(k), v);
      }
    }

    const walkNameTree = (nodeRaw) => {
      const node = ctx.lookup(nodeRaw);
      if (!(node instanceof PDFDict)) return;
      const namesArr = ctx.lookup(node.get(PDFName.of("Names")));
      if (namesArr instanceof PDFArray) {
        for (let i = 0; i + 1 < namesArr.size(); i += 2) {
          const keyObj = ctx.lookup(namesArr.get(i));
          const keyStr =
            keyObj instanceof PDFString || keyObj instanceof PDFHexString
              ? keyObj.decodeText()
              : keyObj instanceof PDFName
                ? keyObj.decodeText()
                : "";
          addEntry(keyStr, namesArr.get(i + 1));
        }
      }
      const kidsArr = ctx.lookup(node.get(PDFName.of("Kids")));
      if (kidsArr instanceof PDFArray) {
        for (let i = 0; i < kidsArr.size(); i++) {
          walkNameTree(kidsArr.get(i));
        }
      }
    };

    const namesDict = ctx.lookup(srcDoc.catalog.get(PDFName.of("Names")));
    if (namesDict instanceof PDFDict) {
      walkNameTree(namesDict.get(PDFName.of("Dests")));
    }

    return destMap;
  }

  /** Clone scalar/array PDF primitives into target context (no indirect refs). */
  cloneDestPrimitive(val, srcCtx, targetCtx) {
    const resolved = srcCtx.lookup(val);
    if (!resolved) return PDFLib.PDFNull;
    if (resolved instanceof PDFLib.PDFArray) {
      const arr = targetCtx.obj([]);
      for (let i = 0; i < resolved.size(); i++) {
        arr.push(this.cloneDestPrimitive(resolved.get(i), srcCtx, targetCtx));
      }
      return arr;
    }
    if (resolved instanceof PDFLib.PDFDict) {
      const dict = targetCtx.obj({});
      for (const [k, v] of resolved.entries()) {
        if (v instanceof PDFLib.PDFRef) continue;
        dict.set(k, this.cloneDestPrimitive(v, srcCtx, targetCtx));
      }
      return dict;
    }
    return resolved.clone ? resolved.clone(targetCtx) : resolved;
  }

  /** Remap a source /Dest or /D array to a merged PDFArray referencing the copied page. */
  remapDestArray(destRaw, srcDoc, pageRefMap, namedDests, mergedCtx) {
    const { PDFName, PDFArray, PDFDict, PDFRef, PDFString, PDFHexString } =
      PDFLib;
    const srcCtx = srcDoc.context;
    let resolved = srcCtx.lookup(destRaw);

    if (
      resolved instanceof PDFString ||
      resolved instanceof PDFHexString ||
      resolved instanceof PDFName
    ) {
      const key = resolved.decodeText ? resolved.decodeText() : "";
      resolved = namedDests?.get(key) || null;
    } else if (resolved instanceof PDFDict) {
      resolved = srcCtx.lookup(resolved.get(PDFName.of("D")));
    }

    if (!(resolved instanceof PDFArray) || resolved.size() === 0) return null;
    const targetRef = resolved.get(0);
    if (!(targetRef instanceof PDFRef)) return null;

    const mappedPageRef = pageRefMap.get(targetRef.tag);
    if (!mappedPageRef) return null;

    const outArr = mergedCtx.obj([mappedPageRef]);
    for (let i = 1; i < resolved.size(); i++) {
      outArr.push(this.cloneDestPrimitive(resolved.get(i), srcCtx, mergedCtx));
    }
    return outArr;
  }

  /** Resolve outline/link destination or action cleanly for the merged document. */
  extractRemappedActionOrDest(srcDict, srcDoc, pageRefMap, namedDests, mergedCtx) {
    const { PDFName, PDFDict } = PDFLib;
    const srcCtx = srcDoc.context;

    const rawDest = srcDict.get(PDFName.of("Dest"));
    if (rawDest) {
      const mapped = this.remapDestArray(
        rawDest,
        srcDoc,
        pageRefMap,
        namedDests,
        mergedCtx,
      );
      return mapped ? { kind: "dest", dest: mapped } : { kind: "unmapped" };
    }

    const rawAct = srcCtx.lookup(srcDict.get(PDFName.of("A")));
    if (rawAct instanceof PDFDict) {
      const sub = srcCtx.lookup(rawAct.get(PDFName.of("S")));
      if (sub === PDFName.of("GoTo")) {
        const mapped = this.remapDestArray(
          rawAct.get(PDFName.of("D")),
          srcDoc,
          pageRefMap,
          namedDests,
          mergedCtx,
        );
        return mapped ? { kind: "dest", dest: mapped } : { kind: "unmapped" };
      }
      // Preserve external URI / GoToR / Launch actions verbatim
      const clonedAction = this.cloneDestPrimitive(rawAct, srcCtx, mergedCtx);
      return { kind: "action", action: clonedAction };
    }

    return { kind: "none" };
  }

  /** Preserve & remap links or strip Link annotations depending on #toggleBookmarks. */
  syncPageLinkAnnots(
    srcPage,
    copiedPage,
    srcDoc,
    pageRefMap,
    namedDests,
    merged,
    preserveBookmarks,
  ) {
    const { PDFName, PDFArray, PDFDict } = PDFLib;
    const copiedCtx = merged.context;
    const srcCtx = srcDoc.context;

    const copiedAnnotsRaw = copiedPage.node.get(PDFName.of("Annots"));
    const copiedAnnots = copiedCtx.lookup(copiedAnnotsRaw);
    if (!(copiedAnnots instanceof PDFArray)) return;

    if (!preserveBookmarks) {
      const kept = copiedCtx.obj([]);
      for (let i = 0; i < copiedAnnots.size(); i++) {
        const annotRef = copiedAnnots.get(i);
        const annot = copiedCtx.lookup(annotRef);
        const isLink =
          annot instanceof PDFDict &&
          copiedCtx.lookup(annot.get(PDFName.of("Subtype"))) ===
            PDFName.of("Link");
        if (!isLink) kept.push(annotRef);
      }
      if (kept.size() === 0) {
        copiedPage.node.delete(PDFName.of("Annots"));
      } else {
        copiedPage.node.set(PDFName.of("Annots"), kept);
      }
      return;
    }

    const srcAnnots = srcCtx.lookup(srcPage.node.get(PDFName.of("Annots")));
    if (!(srcAnnots instanceof PDFArray)) return;

    const finalAnnots = copiedCtx.obj([]);
    const count = Math.min(copiedAnnots.size(), srcAnnots.size());
    for (let i = 0; i < count; i++) {
      const cRef = copiedAnnots.get(i);
      const cDict = copiedCtx.lookup(cRef);
      const sDict = srcCtx.lookup(srcAnnots.get(i));

      if (
        !(cDict instanceof PDFDict) ||
        !(sDict instanceof PDFDict) ||
        copiedCtx.lookup(cDict.get(PDFName.of("Subtype"))) !==
          PDFName.of("Link")
      ) {
        finalAnnots.push(cRef);
        continue;
      }

      const resolved = this.extractRemappedActionOrDest(
        sDict,
        srcDoc,
        pageRefMap,
        namedDests,
        copiedCtx,
      );
      if (resolved.kind === "unmapped") {
        continue;
      }
      if (resolved.kind === "dest") {
        cDict.delete(PDFName.of("A"));
        cDict.set(PDFName.of("Dest"), resolved.dest);
      }
      finalAnnots.push(cRef);
    }

    if (finalAnnots.size() === 0) {
      copiedPage.node.delete(PDFName.of("Annots"));
    } else {
      copiedPage.node.set(PDFName.of("Annots"), finalAnnots);
    }
  }

  /** Collect outline/bookmark hierarchy from srcDoc remapped to merged pages. */
  collectOutlineItems(srcDoc, pageRefMap, namedDests, merged) {
    const { PDFName, PDFDict, PDFRef, PDFNumber } = PDFLib;
    const srcCtx = srcDoc.context;
    const mergedCtx = merged.context;

    const outlinesRoot = srcCtx.lookup(
      srcDoc.catalog.get(PDFName.of("Outlines")),
    );
    if (!(outlinesRoot instanceof PDFDict)) return [];

    const visited = new Set();
    const walkSiblings = (firstRef) => {
      const list = [];
      let curRef = firstRef;
      while (curRef instanceof PDFRef && !visited.has(curRef.tag)) {
        visited.add(curRef.tag);
        const item = srcCtx.lookup(curRef);
        if (!(item instanceof PDFDict)) break;

        const children = walkSiblings(item.get(PDFName.of("First")));
        const destInfo = this.extractRemappedActionOrDest(
          item,
          srcDoc,
          pageRefMap,
          namedDests,
          mergedCtx,
        );

        const titleObj = srcCtx.lookup(item.get(PDFName.of("Title")));
        if (
          titleObj &&
          (destInfo.kind === "dest" ||
            destInfo.kind === "action" ||
            children.length > 0)
        ) {
          const countObj = srcCtx.lookup(item.get(PDFName.of("Count")));
          const isCollapsed =
            countObj instanceof PDFNumber && countObj.asNumber() < 0;
          list.push({
            title: titleObj.clone ? titleObj.clone(mergedCtx) : titleObj,
            color: item.get(PDFName.of("C"))
              ? this.cloneDestPrimitive(
                  item.get(PDFName.of("C")),
                  srcCtx,
                  mergedCtx,
                )
              : null,
            flags: srcCtx.lookup(item.get(PDFName.of("F")))?.clone?.(mergedCtx) || null,
            dest: destInfo.kind === "dest" ? destInfo.dest : null,
            action: destInfo.kind === "action" ? destInfo.action : null,
            isCollapsed,
            children,
          });
        }
        curRef = item.get(PDFName.of("Next"));
      }
      return list;
    };

    return walkSiblings(outlinesRoot.get(PDFName.of("First")));
  }

  /** Write a combined PDF /Outlines doubly-linked bookmark tree into merged catalog. */
  writeMergedOutlines(merged, rootItems) {
    if (!rootItems || !rootItems.length) return;
    const { PDFName, PDFNumber } = PDFLib;
    const ctx = merged.context;
    const rootDict = ctx.obj({ Type: "Outlines" });
    const rootRef = ctx.register(rootDict);

    const buildLevel = (items, parentRef) => {
      const built = [];
      let totalVisibleInLevel = 0;

      for (const spec of items) {
        const dict = ctx.obj({
          Title: spec.title,
          Parent: parentRef,
        });
        if (spec.dest) dict.set(PDFName.of("Dest"), spec.dest);
        else if (spec.action) dict.set(PDFName.of("A"), spec.action);
        if (spec.color) dict.set(PDFName.of("C"), spec.color);
        if (spec.flags) dict.set(PDFName.of("F"), spec.flags);

        const ref = ctx.register(dict);
        totalVisibleInLevel += 1;

        if (spec.children && spec.children.length > 0) {
          const sub = buildLevel(spec.children, ref);
          dict.set(PDFName.of("First"), sub.firstRef);
          dict.set(PDFName.of("Last"), sub.lastRef);
          if (spec.isCollapsed) {
            dict.set(PDFName.of("Count"), PDFNumber.of(-sub.visibleCount));
          } else {
            dict.set(PDFName.of("Count"), PDFNumber.of(sub.visibleCount));
            totalVisibleInLevel += sub.visibleCount;
          }
        }
        built.push({ ref, dict });
      }

      for (let i = 0; i < built.length; i++) {
        if (i > 0) built[i].dict.set(PDFName.of("Prev"), built[i - 1].ref);
        if (i + 1 < built.length)
          built[i].dict.set(PDFName.of("Next"), built[i + 1].ref);
      }

      return {
        firstRef: built[0].ref,
        lastRef: built[built.length - 1].ref,
        visibleCount: totalVisibleInLevel,
      };
    };

    const top = buildLevel(rootItems, rootRef);
    rootDict.set(PDFName.of("First"), top.firstRef);
    rootDict.set(PDFName.of("Last"), top.lastRef);
    rootDict.set(PDFName.of("Count"), PDFNumber.of(top.visibleCount));
    merged.catalog.set(PDFName.of("Outlines"), rootRef);
  }

  /** Compute unrotated PDF coordinates and draw angle from visual page coordinates. */
  calcPageNumberCoords(box, rotAngle, vx, vy) {
    if (rotAngle === 90) {
      return { x: box.x + box.width - vy, y: box.y + vx, angle: 90 };
    }
    if (rotAngle === 180) {
      return {
        x: box.x + box.width - vx,
        y: box.y + box.height - vy,
        angle: 180,
      };
    }
    if (rotAngle === 270) {
      return { x: box.x + vy, y: box.y + box.height - vx, angle: 270 };
    }
    return { x: box.x + vx, y: box.y + vy, angle: 0 };
  }

  /** Stamp a circular page-number badge onto every page of the merged PDF. */
  async stampPageNumbers(merged) {
    const pages = merged.getPages();
    const totalPages = pages.length;
    if (!totalPages) return;

    const font = await merged.embedFont(PDFLib.StandardFonts.HelveticaBold);
    const textColor = PDFLib.rgb(0.118, 0.161, 0.231);
    const pillFillColor = PDFLib.rgb(0.965, 0.972, 0.984);
    const pillBorderColor = PDFLib.rgb(0.82, 0.85, 0.89);

    for (let i = 0; i < totalPages; i++) {
      const page = pages[i];
      const media = page.getMediaBox();
      const crop = page.getCropBox();
      const left = Math.max(media.x, crop.x);
      const bottom = Math.max(media.y, crop.y);
      const right = Math.min(media.x + media.width, crop.x + crop.width);
      const top = Math.min(media.y + media.height, crop.y + crop.height);
      const box =
        right > left && top > bottom
          ? { x: left, y: bottom, width: right - left, height: top - bottom }
          : media;

      const rawAngle = page.getRotation()?.angle || 0;
      const rotAngle = ((rawAngle % 360) + 360) % 360;
      const isQuarterTurn = rotAngle === 90 || rotAngle === 270;
      const visW = isQuarterTurn ? box.height : box.width;
      const visH = isQuarterTurn ? box.width : box.height;

      const label = String(i + 1);
      const fontSize = Math.max(
        8,
        Math.min(10.5, Math.round(Math.min(visW, visH) * 0.022)),
      );
      const textWidth = font.widthOfTextAtSize(label, fontSize);
      const capHeight = font.heightAtSize(fontSize, { descender: false });

      const diameter = Math.min(
        Math.max(22, Math.ceil(Math.max(textWidth, capHeight) + fontSize * 1.15)),
        Math.max(14, visW - 12),
        Math.max(14, visH - 12),
      );
      const radius = diameter / 2;

      const marginY = Math.max(10, Math.min(20, Math.round(visH * 0.028)));
      const vcx = visW / 2;
      const vcy = marginY + radius;

      const centerPos = this.calcPageNumberCoords(box, rotAngle, vcx, vcy);
      page.drawCircle({
        x: centerPos.x,
        y: centerPos.y,
        size: radius,
        color: pillFillColor,
        opacity: 0.94,
        borderColor: pillBorderColor,
        borderWidth: 0.75,
        borderOpacity: 0.9,
      });

      const vx = vcx - textWidth / 2;
      const vy = vcy - capHeight / 2;
      const textPos = this.calcPageNumberCoords(box, rotAngle, vx, vy);
      page.drawText(label, {
        x: textPos.x,
        y: textPos.y,
        size: fontSize,
        font,
        color: textColor,
        rotate: PDFLib.degrees(textPos.angle),
      });

      if (i > 0 && i % 20 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }
  }

  showLoadingModal(show, title = "Processing…", msg = "Please wait…", pct = 0) {
    const modal = document.getElementById("loadingModal");
    const wrap = document.getElementById("loadingWrap");
    const titleEl = document.getElementById("modalLoadingTitle");

    if (modal) {
      modal.classList.toggle("show", show);
      if (titleEl) titleEl.textContent = title;
    }
    if (wrap) {
      wrap.classList.toggle("show", show);
    }
    if (show) {
      this.setLoadingText(msg);
      this.setLoadingProgress(pct);
    }
    const mergeBtn = document.getElementById("mergePdfBtn");
    if (mergeBtn) {
      mergeBtn.disabled = show || this.files.length < 2;
    }
  }

  showLoading(show, txt = "Processing…") {
    this.showLoadingModal(show, "Processing PDFs…", txt, 0);
  }

  setLoadingText(txt) {
    const el = document.getElementById("loadingTxt");
    if (el) el.textContent = txt;
  }

  setLoadingProgress(pct) {
    const cleanPct = Math.min(100, Math.max(0, Math.round(pct)));
    const fill = document.getElementById("progressFill");
    const pctEl = document.getElementById("loadingPct");
    if (fill) fill.style.width = cleanPct + "%";
    if (pctEl) pctEl.textContent = cleanPct + "%";
  }

  updateProgress(pct) {
    this.setLoadingProgress(pct);
  }

  truncate(str, max) {
    return str.length <= max ? str : str.slice(0, max - 1) + "…";
  }
  fmtSize(bytes) {
    if (bytes === 0) return "0 B";
    const k = 1024,
      sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return (bytes / Math.pow(k, i)).toFixed(1) + " " + sizes[i];
  }

  escapeHtml(str) {
    if (!str) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  /* ═══════════════════════════════════════════════════
     INDEXEDDB RECOVERY MODE LOGIC
  ═══════════════════════════════════════════════════ */
  openDB() {
    if (this.dbPromise) return this.dbPromise;
    this.dbPromise = new Promise((resolve, reject) => {
      const DB_NAME = "pdfmaster_merge_db";
      const DB_VERSION = 1;
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains("settings")) {
          db.createObjectStore("settings");
        }
        if (!db.objectStoreNames.contains("files")) {
          db.createObjectStore("files", { keyPath: "id" });
        }
      };
      req.onsuccess = (e) => resolve(e.target.result);
      req.onerror = (e) => reject(e.target.error);
    });
    return this.dbPromise;
  }

  scheduleDBSave() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveSessionToDB(), 400);
  }

  async saveSessionToDB() {
    try {
      const db = await this.openDB();
      const tx = db.transaction(["settings", "files"], "readwrite");
      const settingsStore = tx.objectStore("settings");
      const filesStore = tx.objectStore("files");

      const sessionData = {
        timestamp: Date.now(),
        pdfName: document.getElementById("pdfName")?.value || "",
        addBlank:
          document
            .getElementById("toggleBlankPage")
            ?.classList.contains("on") || false,
        addPageNumbers:
          document
            .getElementById("togglePageNumbers")
            ?.classList.contains("on") || false,
        preserveBookmarks:
          document
            .getElementById("toggleBookmarks")
            ?.classList.contains("on") ?? true,
        metaTitle: document.getElementById("metaTitle")?.value || "",
        metaAuthor: document.getElementById("metaAuthor")?.value || "",
        metaSubject: document.getElementById("metaSubject")?.value || "",
        isConversionComplete: !!this.isConversionComplete,
        conversionStatus: this.isConversionComplete ? "complete" : "incomplete",
      };
      settingsStore.put(sessionData, "session");

      // Synchronize files store without destroying offloaded buffers:
      const currentIds = new Set(this.files.map((f) => f.id));
      const allKeysReq = filesStore.getAllKeys();
      allKeysReq.onsuccess = () => {
        const storedKeys = allKeysReq.result || [];
        storedKeys.forEach((key) => {
          if (!currentIds.has(key)) {
            filesStore.delete(key);
          }
        });
      };

      for (let idx = 0; idx < this.files.length; idx++) {
        const f = this.files[idx];
        if (!f.isOffloaded && f.buf) {
          // Small file in RAM (< 50MB): save to IndexedDB as backup
          filesStore.put({
            id: f.id,
            name: f.name,
            size: f.size,
            pages: f.pages,
            isOffloaded: false,
            buf: f.buf,
            fromPage: f.fromPage || "",
            toPage: f.toPage || "",
            order: idx,
          });
        } else {
          // Offloaded file (>= 50MB): update metadata while preserving existing buffer in IndexedDB
          const getReq = filesStore.get(f.id);
          getReq.onsuccess = () => {
            const existing = getReq.result;
            if (existing) {
              existing.name = f.name;
              existing.pages = f.pages;
              existing.size = f.size;
              existing.fromPage = f.fromPage || "";
              existing.toPage = f.toPage || "";
              existing.order = idx;
              existing.isOffloaded = true;
              filesStore.put(existing);
            }
          };
        }
      }

      // Session recovery badge only shows if merge/conversion is incomplete
      this.updateRecoveryBadge(this.files.length > 0 && !this.isConversionComplete);
    } catch (err) {
      console.warn("IndexedDB save failed:", err);
    }
  }

  async markConversionCompleteInDB() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    try {
      const db = await this.openDB();
      const tx = db.transaction(["settings"], "readwrite");
      const settingsStore = tx.objectStore("settings");
      const req = settingsStore.get("session");
      req.onsuccess = () => {
        const session = req.result;
        if (session) {
          session.isConversionComplete = true;
          session.conversionStatus = "complete";
          settingsStore.put(session, "session");
        }
      };
      this.updateRecoveryBadge(false);
    } catch (err) {
      console.warn("Could not mark merge complete in DB:", err);
      this.updateRecoveryBadge(false);
    }
  }

  async loadSessionFromDB(isManual = false) {
    try {
      const db = await this.openDB();
      const tx = db.transaction(["settings", "files"], "readonly");
      const sessionReq = tx.objectStore("settings").get("session");
      const filesReq = tx.objectStore("files").getAll();

      const [session, storedFiles] = await Promise.all([
        new Promise((res) => {
          sessionReq.onsuccess = () => res(sessionReq.result);
          sessionReq.onerror = () => res(null);
        }),
        new Promise((res) => {
          filesReq.onsuccess = () => res(filesReq.result);
          filesReq.onerror = () => res([]);
        }),
      ]);

      const isComplete = Boolean(
        session &&
          (session.isConversionComplete || session.conversionStatus === "complete"),
      );

      // If merge/conversion is complete, session recovery will not work
      if (!storedFiles || !storedFiles.length || isComplete) {
        this.updateRecoveryBadge(false);
        if (isManual) {
          if (isComplete) {
            showToast(
              "Previous merge was completed. Session recovery is only available for incomplete sessions.",
              "info",
            );
          } else {
            showToast("No incomplete session found in recovery storage.", "error");
          }
        }
        return false;
      }

      if (session) {
        if (
          document.getElementById("pdfName") &&
          session.pdfName !== undefined
        ) {
          document.getElementById("pdfName").value = session.pdfName;
        }
        [
          ["toggleBlankPage", !!session.addBlank],
          ["togglePageNumbers", !!session.addPageNumbers],
          [
            "toggleBookmarks",
            session.preserveBookmarks !== undefined
              ? !!session.preserveBookmarks
              : true,
          ],
        ].forEach(([id, active]) => {
          const btn = document.getElementById(id);
          if (btn) {
            btn.classList.toggle("on", active);
            btn.setAttribute("aria-pressed", active ? "true" : "false");
          }
        });
        if (
          document.getElementById("metaTitle") &&
          session.metaTitle !== undefined
        ) {
          document.getElementById("metaTitle").value = session.metaTitle;
        }
        if (
          document.getElementById("metaAuthor") &&
          session.metaAuthor !== undefined
        ) {
          document.getElementById("metaAuthor").value = session.metaAuthor;
        }
        if (
          document.getElementById("metaSubject") &&
          session.metaSubject !== undefined
        ) {
          document.getElementById("metaSubject").value = session.metaSubject;
        }
      }

      storedFiles.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

      const COMBINED_LOW_RAM_THRESHOLD = 50 * 1024 * 1024;
      const totalStoredSize = storedFiles.reduce((s, f) => s + (f.size || 0), 0);
      const isSessionLowRam = totalStoredSize > COMBINED_LOW_RAM_THRESHOLD;

      this.files = storedFiles.map((sf, idx) => {
        const isOffloaded =
          isSessionLowRam || sf.isOffloaded || sf.size >= COMBINED_LOW_RAM_THRESHOLD;
        return {
          id: String(
            sf.id ||
              "pdf_" +
                Date.now().toString(36) +
                "_" +
                idx +
                "_" +
                Math.random().toString(36).substring(2, 7),
          ),
          name: sf.name,
          size: sf.size,
          pages: sf.pages,
          isOffloaded: isOffloaded,
          buf: isOffloaded ? null : sf.buf, // Loaded in RAM if combined <= 50MB; otherwise streamed from IndexedDB
          fromPage: sf.fromPage || "",
          toPage: sf.toPage || "",
        };
      });

      this.isConversionComplete = false;
      this.invalidateMergedPdf();
      this.render();
      this.updateButtons();
      this.updateStats();
      this.checkDuplicates();
      this.updateRecoveryBadge(true);

      if (isManual) {
        showToast(
          `Recovered incomplete session with ${this.files.length} PDF file(s) and settings successfully!`,
          "success",
          4500,
        );
      }
      return true;
    } catch (err) {
      console.warn("IndexedDB load failed:", err);
      if (isManual) {
        showToast("Could not access recovery storage.", "error");
      }
      return false;
    }
  }

  async clearSessionFromDB() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    try {
      const db = await this.openDB();
      const tx = db.transaction(["settings", "files"], "readwrite");
      tx.objectStore("settings").clear();
      tx.objectStore("files").clear();
      await new Promise((res) => {
        tx.oncomplete = () => res();
        tx.onerror = () => res();
        tx.onabort = () => res();
      });
      this.updateRecoveryBadge(false);
    } catch (err) {
      console.warn("IndexedDB clear failed:", err);
      this.updateRecoveryBadge(false);
    }
  }

  async checkStoredSessionAvailable(notifyOnFound = false) {
    try {
      const db = await this.openDB();
      const tx = db.transaction(["settings", "files"], "readonly");
      const sessionReq = tx.objectStore("settings").get("session");
      const filesReq = tx.objectStore("files").getAll();

      const [session, files] = await Promise.all([
        new Promise((res) => {
          sessionReq.onsuccess = () => res(sessionReq.result);
          sessionReq.onerror = () => res(null);
        }),
        new Promise((res) => {
          filesReq.onsuccess = () => res(filesReq.result);
          filesReq.onerror = () => res([]);
        }),
      ]);

      const isComplete = Boolean(
        session &&
          (session.isConversionComplete || session.conversionStatus === "complete"),
      );

      // Only incomplete sessions trigger recovery badge & restore prompt
      const hasIncompleteSession = Boolean(files && files.length > 0 && !isComplete);
      this.updateRecoveryBadge(hasIncompleteSession);

      if (hasIncompleteSession && notifyOnFound && this.files.length === 0) {
        showToast(
          `Last incomplete session (${files.length} file${files.length > 1 ? "s" : ""}) is available. Click to restore.`,
          "info",
          8000,
          () => {
            this.loadSessionFromDB(true);
          },
          "Restore",
        );
      }
      return hasIncompleteSession;
    } catch (err) {
      this.updateRecoveryBadge(false);
      return false;
    }
  }

  updateRecoveryBadge(hasData) {
    const badge = document.getElementById("recoveryBadge");
    if (badge) {
      badge.style.display = hasData ? "block" : "none";
    }
  }
}

const compiler = new PDFCompiler();
