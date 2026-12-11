/**
 * PDFMaster - Redact PDF: Interactive Stage Overlay, Drag-Draw, Text-Snap & Resize Handles
 */
(function () {
  "use strict";

  window.PDFRedact = window.PDFRedact || {};
  const R = window.PDFRedact;
  const state = R.state;

  let interaction = null; // { type: "draw"|"text"|"move"|"resize", ... }
  let draftEl = null;
  let textPreviewEls = [];

  R.clearSpotlight = function (alsoDeselect) {
    if (!state.spotlightMarkId && !state.focusedMatchId) return false;
    const hadMatch = Boolean(state.focusedMatchId);
    state.spotlightMarkId = null;
    state.focusedMatchId = null;
    if (alsoDeselect) state.selectedMarkId = null;
    R.renderMarksOverlay();
    if (R.renderMarksList) R.renderMarksList();
    if (hadMatch && R.renderMatchesList) R.renderMatchesList();
    return true;
  };

  function onDocumentPointerDown(e) {
    if (!state.spotlightMarkId && !state.focusedMatchId) return;
    const t = e.target;
    if (!t || typeof t.closest !== "function") return;
    if (
      t.closest(".redact-box.spotlight") ||
      t.closest("#marksList button") ||
      t.closest("#matchesList button") ||
      t.closest("#applyAllMatchesBtn") ||
      t.closest("#zoomInBtn") ||
      t.closest("#zoomOutBtn") ||
      t.closest("#previewSolidBtn")
    ) {
      return;
    }
    // Redaction layer clicks are handled directly in onPointerDown
    if (t.closest("#redactionLayer")) return;
    R.clearSpotlight(true);
  }

  R.initOverlayHandlers = function () {
    const layer = document.getElementById("redactionLayer");
    if (!layer) return;

    layer.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("pointerdown", onDocumentPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  };

  function clearTextPreviews() {
    for (let i = 0; i < textPreviewEls.length; i++) {
      textPreviewEls[i].remove();
    }
    textPreviewEls = [];
  }

  function getNormalizedPoint(clientX, clientY) {
    const layer = document.getElementById("redactionLayer");
    const rect = layer.getBoundingClientRect();
    const xPct = R.clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const yPct = R.clamp((clientY - rect.top) / Math.max(1, rect.height), 0, 1);
    return { xPct: xPct, yPct: yPct };
  }

  function onPointerDown(e) {
    if (!state.pdfJsDoc || state.mode === "pan") return;
    if (e.button !== undefined && e.button !== 0) return;

    const layer = document.getElementById("redactionLayer");
    if (!layer) return;

    // Check resize handle first
    const handle = e.target.closest(".redact-handle");
    if (handle) {
      e.stopPropagation();
      e.preventDefault();
      const boxEl = handle.closest(".redact-box");
      const mark = state.marks.find(function (m) {
        return m.id === boxEl?.dataset.id;
      });
      if (!mark) return;
      state.selectedMarkId = mark.id;
      if (state.spotlightMarkId) {
        state.spotlightMarkId = null;
        const mask = layer.querySelector(".spotlight-mask");
        if (mask) mask.remove();
        layer.querySelectorAll(".redact-box.spotlight").forEach(function (el) {
          el.classList.remove("spotlight");
        });
      }
      const pt = getNormalizedPoint(e.clientX, e.clientY);
      interaction = {
        type: "resize",
        dir: handle.dataset.dir,
        mark: mark,
        startPt: pt,
        orig: { xPct: mark.xPct, yPct: mark.yPct, wPct: mark.wPct, hPct: mark.hPct },
        changed: false,
      };
      return;
    }

    // Ignore button clicks inside floating bar
    if (e.target.closest(".redact-box-actions")) return;

    // Check moving existing box
    const boxEl = e.target.closest(".redact-box");
    if (boxEl) {
      e.stopPropagation();
      e.preventDefault();
      if (state.spotlightMarkId && !boxEl.classList.contains("spotlight")) {
        R.clearSpotlight(true);
        return;
      }
      const mark = state.marks.find(function (m) {
        return m.id === boxEl.dataset.id;
      });
      if (!mark) return;
      state.selectedMarkId = mark.id;
      state.spotlightMarkId = null;
      R.renderMarksOverlay();
      if (R.renderMarksList) R.renderMarksList();
      const pt = getNormalizedPoint(e.clientX, e.clientY);
      interaction = {
        type: "move",
        mark: mark,
        startPt: pt,
        orig: { xPct: mark.xPct, yPct: mark.yPct, wPct: mark.wPct, hPct: mark.hPct },
        changed: false,
      };
      return;
    }

    // Clicking anywhere outside the spotlighted box or match highlight exits focus without starting a draft box
    if (state.spotlightMarkId || state.focusedMatchId) {
      e.preventDefault();
      R.clearSpotlight(true);
      return;
    }

    // Deselect when starting a new box / selection
    if (state.selectedMarkId) {
      state.selectedMarkId = null;
      R.renderMarksOverlay();
      if (R.renderMarksList) R.renderMarksList();
    }

    e.preventDefault();
    const pt = getNormalizedPoint(e.clientX, e.clientY);

    draftEl = document.createElement("div");
    draftEl.className = "draft-rect";
    draftEl.style.left = pt.xPct * 100 + "%";
    draftEl.style.top = pt.yPct * 100 + "%";
    draftEl.style.width = "0%";
    draftEl.style.height = "0%";
    layer.appendChild(draftEl);

    interaction = {
      type: state.mode === "text" ? "text" : "draw",
      startPt: pt,
      curRect: { xPct: pt.xPct, yPct: pt.yPct, wPct: 0, hPct: 0 },
    };
  }

  function onPointerMove(e) {
    if (!interaction) return;
    const pt = getNormalizedPoint(e.clientX, e.clientY);

    if (interaction.type === "draw" || interaction.type === "text") {
      const x1 = Math.min(interaction.startPt.xPct, pt.xPct);
      const y1 = Math.min(interaction.startPt.yPct, pt.yPct);
      const x2 = Math.max(interaction.startPt.xPct, pt.xPct);
      const y2 = Math.max(interaction.startPt.yPct, pt.yPct);
      const rect = { xPct: x1, yPct: y1, wPct: x2 - x1, hPct: y2 - y1 };
      interaction.curRect = rect;

      if (draftEl) {
        draftEl.style.left = rect.xPct * 100 + "%";
        draftEl.style.top = rect.yPct * 100 + "%";
        draftEl.style.width = rect.wPct * 100 + "%";
        draftEl.style.height = rect.hPct * 100 + "%";
      }

      if (interaction.type === "text") {
        updateTextHoverPreview(rect);
      }
      return;
    }

    if (interaction.type === "move") {
      const dx = pt.xPct - interaction.startPt.xPct;
      const dy = pt.yPct - interaction.startPt.yPct;
      if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) {
        interaction.changed = true;
      }
      const m = interaction.mark;
      m.xPct = R.clamp(interaction.orig.xPct + dx, 0, 1 - m.wPct);
      m.yPct = R.clamp(interaction.orig.yPct + dy, 0, 1 - m.hPct);
      syncSelectedDomBox(m);
      return;
    }

    if (interaction.type === "resize") {
      const dx = pt.xPct - interaction.startPt.xPct;
      const dy = pt.yPct - interaction.startPt.yPct;
      if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) {
        interaction.changed = true;
      }
      const o = interaction.orig;
      const d = interaction.dir;
      let left = o.xPct;
      let top = o.yPct;
      let right = o.xPct + o.wPct;
      let bottom = o.yPct + o.hPct;
      const minW = 0.012;
      const minH = 0.01;

      if (d.includes("w")) left = R.clamp(o.xPct + dx, 0, right - minW);
      if (d.includes("e")) right = R.clamp(o.xPct + o.wPct + dx, left + minW, 1);
      if (d.includes("n")) top = R.clamp(o.yPct + dy, 0, bottom - minH);
      if (d.includes("s")) bottom = R.clamp(o.yPct + o.hPct + dy, top + minH, 1);

      const m = interaction.mark;
      m.xPct = left;
      m.yPct = top;
      m.wPct = right - left;
      m.hPct = bottom - top;
      syncSelectedDomBox(m);
    }
  }

  function updateTextHoverPreview(selRect) {
    clearTextPreviews();
    const layer = document.getElementById("redactionLayer");
    if (!layer) return;

    const words = R.getWordsInNormalizedRect(state.currentPage, selRect);
    if (!words.length) return;
    const merged = R.mergeRectsByLine(words);
    for (let i = 0; i < merged.length; i++) {
      const r = merged[i];
      const div = document.createElement("div");
      div.className = "text-hover-preview";
      div.style.left = r.xPct * 100 + "%";
      div.style.top = r.yPct * 100 + "%";
      div.style.width = r.wPct * 100 + "%";
      div.style.height = r.hPct * 100 + "%";
      layer.appendChild(div);
      textPreviewEls.push(div);
    }
  }

  function syncSelectedDomBox(m) {
    const el = document.querySelector('.redact-box[data-id="' + m.id + '"]');
    if (!el) return;
    el.style.left = m.xPct * 100 + "%";
    el.style.top = m.yPct * 100 + "%";
    el.style.width = m.wPct * 100 + "%";
    el.style.height = m.hPct * 100 + "%";
  }

  function onPointerUp() {
    if (!interaction) return;
    const act = interaction;
    interaction = null;

    if (draftEl) {
      draftEl.remove();
      draftEl = null;
    }
    clearTextPreviews();

    if (act.type === "draw") {
      const r = act.curRect;
      if (r.wPct >= 0.01 && r.hPct >= 0.008) {
        R.pushHistory();
        const mark = {
          id: R.uid("rm"),
          pageNum: state.currentPage,
          xPct: r.xPct,
          yPct: r.yPct,
          wPct: r.wPct,
          hPct: r.hPct,
          color: state.settings.fillColor,
          label: state.settings.labelText,
          source: "manual",
          snippet: "Manual region",
        };
        state.marks.push(mark);
        state.selectedMarkId = mark.id;
        R.renderMarksOverlay();
        if (R.renderMarksList) R.renderMarksList();
        R.updateThumbBadges();
      }
      return;
    }

    if (act.type === "text") {
      const r = act.curRect;
      // Allow single click on a word or drag box across text
      const hitRect =
        r.wPct < 0.006 && r.hPct < 0.006
          ? {
              xPct: R.clamp(r.xPct - 0.004, 0, 1),
              yPct: R.clamp(r.yPct - 0.004, 0, 1),
              wPct: 0.008,
              hPct: 0.008,
            }
          : r;

      const words = R.getWordsInNormalizedRect(state.currentPage, hitRect);
      if (words.length === 0) {
        const meta = state.pageMeta.get(state.currentPage);
        if (meta && !meta.hasText) {
          R.showToast("Scanned image page: use Draw Box mode to redact visually.");
        }
        return;
      }

      const merged = R.mergeRectsByLine(words);
      const snippet = words
        .map(function (w) {
          return w.text;
        })
        .join(" ")
        .slice(0, 64);

      R.pushHistory();
      let lastId = null;
      merged.forEach(function (box) {
        const mark = {
          id: R.uid("rm"),
          pageNum: state.currentPage,
          xPct: box.xPct,
          yPct: box.yPct,
          wPct: box.wPct,
          hPct: box.hPct,
          color: state.settings.fillColor,
          label: state.settings.labelText,
          source: "text",
          snippet: snippet,
        };
        state.marks.push(mark);
        lastId = mark.id;
      });
      state.selectedMarkId = lastId;
      R.renderMarksOverlay();
      if (R.renderMarksList) R.renderMarksList();
      R.updateThumbBadges();
      return;
    }

    if ((act.type === "move" || act.type === "resize") && act.changed) {
      // Push pre-drag snapshot properly: temporarily swap back, pushHistory, restore
      const cur = Object.assign({}, act.mark);
      act.mark.xPct = act.orig.xPct;
      act.mark.yPct = act.orig.yPct;
      act.mark.wPct = act.orig.wPct;
      act.mark.hPct = act.orig.hPct;
      R.pushHistory();
      act.mark.xPct = cur.xPct;
      act.mark.yPct = cur.yPct;
      act.mark.wPct = cur.wPct;
      act.mark.hPct = cur.hPct;
      R.scheduleSessionSave();
    }
  }

  R.applyMarkToAllPages = function (markId) {
    const src = state.marks.find(function (m) {
      return m.id === markId;
    });
    if (!src || state.totalPages <= 1) return;

    R.pushHistory();
    let added = 0;
    for (let p = 1; p <= state.totalPages; p++) {
      if (p === src.pageNum) continue;
      state.marks.push({
        id: R.uid("rm"),
        pageNum: p,
        xPct: src.xPct,
        yPct: src.yPct,
        wPct: src.wPct,
        hPct: src.hPct,
        color: src.color,
        label: src.label,
        source: "batch",
        snippet: src.snippet || "Repeated area",
      });
      added++;
    }
    R.renderMarksOverlay();
    if (R.renderMarksList) R.renderMarksList();
    R.updateThumbBadges();
    R.showToast("Applied redaction box across " + added + " more page(s).");
  };

  function appendSpotlightMask(frag, boxRect) {
    const mask = document.createElement("div");
    mask.className = "spotlight-mask";
    mask.setAttribute("aria-hidden", "true");
    const padX = 0.005;
    const padY = 0.005;
    const l = R.clamp((boxRect.xPct - padX) * 100, 0, 100).toFixed(3) + "%";
    const t = R.clamp((boxRect.yPct - padY) * 100, 0, 100).toFixed(3) + "%";
    const r = R.clamp((boxRect.xPct + boxRect.wPct + padX) * 100, 0, 100).toFixed(3) + "%";
    const b = R.clamp((boxRect.yPct + boxRect.hPct + padY) * 100, 0, 100).toFixed(3) + "%";
    const poly =
      "polygon(evenodd, 0% 0%, 100% 0%, 100% 100%, 0% 100%, 0% 0%, " +
      l + " " + t + ", " + r + " " + t + ", " + r + " " + b + ", " + l + " " + b + ", " + l + " " + t + ")";
    mask.style.clipPath = poly;
    mask.style.webkitClipPath = poly;
    frag.appendChild(mask);
  }

  function getMatchBounds(rects) {
    let minX = 1;
    let minY = 1;
    let maxX = 0;
    let maxY = 0;
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      minX = Math.min(minX, r.xPct);
      minY = Math.min(minY, r.yPct);
      maxX = Math.max(maxX, r.xPct + r.wPct);
      maxY = Math.max(maxY, r.yPct + r.hPct);
    }
    return { xPct: minX, yPct: minY, wPct: maxX - minX, hPct: maxY - minY };
  }

  R.deleteMark = function (markId) {
    const idx = state.marks.findIndex(function (m) {
      return m.id === markId;
    });
    if (idx === -1) return;
    R.pushHistory();
    state.marks.splice(idx, 1);
    if (state.selectedMarkId === markId) state.selectedMarkId = null;
    state.spotlightMarkId = null;
    state.focusedMatchId = null;
    R.renderMarksOverlay();
    if (R.renderMarksList) R.renderMarksList();
    if (R.syncMatchesWithMarks) R.syncMatchesWithMarks();
    R.updateThumbBadges();
  };

  R.renderMarksOverlay = function () {
    const layer = document.getElementById("redactionLayer");
    if (!layer) return;

    layer.className = "redaction-layer mode-" + state.mode;
    layer.innerHTML = "";

    const pageMarks = state.marks.filter(function (m) {
      return m.pageNum === state.currentPage;
    });

    const spotlightMark = state.spotlightMarkId
      ? pageMarks.find(function (m) {
          return m.id === state.spotlightMarkId;
        })
      : null;

    const focusedMatch =
      !spotlightMark && state.focusedMatchId
        ? (state.searchMatches || []).find(function (h) {
            return (
              h.id === state.focusedMatchId &&
              !h.applied &&
              h.pageNum === state.currentPage &&
              h.rects &&
              h.rects.length > 0
            );
          })
        : null;

    const frag = document.createDocumentFragment();
    if (spotlightMark) {
      appendSpotlightMask(frag, spotlightMark);
    } else if (focusedMatch) {
      appendSpotlightMask(frag, getMatchBounds(focusedMatch.rects));
    }

    pageMarks.forEach(function (m) {
      const box = document.createElement("div");
      box.className = "redact-box";
      if (state.previewSolid) box.classList.add("preview-solid");
      if (m.id === state.selectedMarkId) box.classList.add("selected");
      if (spotlightMark && m.id === spotlightMark.id) box.classList.add("spotlight");
      box.dataset.id = m.id;
      box.style.left = m.xPct * 100 + "%";
      box.style.top = m.yPct * 100 + "%";
      box.style.width = m.wPct * 100 + "%";
      box.style.height = m.hPct * 100 + "%";

      const fill = m.color || state.settings.fillColor || "#000000";
      if (state.previewSolid) {
        box.style.background = fill;
      }

      const lblText = m.label !== undefined ? m.label : state.settings.labelText;
      if (lblText) {
        const span = document.createElement("span");
        span.className = "redact-box-label";
        span.textContent = lblText;
        span.style.color = state.previewSolid ? R.contrastColor(fill) : "#ffffff";
        if (!state.previewSolid) {
          span.style.background = "rgba(17,17,16,0.72)";
          span.style.padding = "1px 4px";
          span.style.borderRadius = "3px";
        }
        box.appendChild(span);
      }

      ["nw", "ne", "sw", "se"].forEach(function (dir) {
        const h = document.createElement("span");
        h.className = "redact-handle";
        h.dataset.dir = dir;
        box.appendChild(h);
      });

      const bar = document.createElement("div");
      bar.className = "redact-box-actions";

      if (state.totalPages > 1) {
        const allBtn = document.createElement("button");
        allBtn.type = "button";
        allBtn.className = "box-act-btn";
        allBtn.textContent = "All Pages";
        allBtn.addEventListener("click", function (ev) {
          ev.stopPropagation();
          R.applyMarkToAllPages(m.id);
        });
        bar.appendChild(allBtn);
      }

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "box-act-btn del";
      delBtn.textContent = "Delete";
      delBtn.addEventListener("click", function (ev) {
        ev.stopPropagation();
        R.deleteMark(m.id);
      });
      bar.appendChild(delBtn);

      box.appendChild(bar);
      frag.appendChild(box);
    });

    if (focusedMatch) {
      focusedMatch.rects.forEach(function (rect) {
        const hl = document.createElement("div");
        hl.className = "match-jump-box";
        hl.dataset.matchId = focusedMatch.id;
        hl.style.left = rect.xPct * 100 + "%";
        hl.style.top = rect.yPct * 100 + "%";
        hl.style.width = rect.wPct * 100 + "%";
        hl.style.height = rect.hPct * 100 + "%";
        frag.appendChild(hl);
      });
    }

    layer.appendChild(frag);
  };
})();
