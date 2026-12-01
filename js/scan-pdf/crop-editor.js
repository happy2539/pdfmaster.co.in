/**
 * PDFMaster - Scan PDF (Doc Scanner & Shadow Removal Studio)
 * Module: crop-editor.js
 * Interactive 4-Corner + 4-Edge Quadrilateral Editor with:
 *  - High-DPI Retina canvas rendering
 *  - Smooth convexity & bounds guards (prevents bowtie/self-intersection)
 *  - Real-time 2.8x Magnifier Loupe in opposite HUD corner while dragging
 *  - Touch-friendly hit targets & arrow-key micro-nudging
 */
(function () {
  "use strict";

  window.PDFScan = window.PDFScan || {};
  const PDFScan = window.PDFScan;
  const state = PDFScan.state;
  const DOM = PDFScan.DOM;

  const CORNER_KEYS = ["tl", "tr", "br", "bl"];
  const EDGE_DEFS = [
    { key: "top", a: "tl", b: "tr" },
    { key: "right", a: "tr", b: "br" },
    { key: "bottom", a: "br", b: "bl" },
    { key: "left", a: "bl", b: "tl" },
  ];

  const editor = {
    sourceCanvas: null,
    displayCanvas: null,
    displaySrc: null,
    displayW: 0,
    displayH: 0,
    dpr: 1,
    cssW: 0,
    cssH: 0,
    imgX: 0,
    imgY: 0,
    imgW: 0,
    imgH: 0,
    activeHandle: null, // { type: "corner"|"edge"|"quad", key: string }
    selectedCorner: "tl",
    dragStartPointer: null,
    dragStartQuad: null,
    dragStartSnapshot: null,
    lastNudgeMeta: null,
    pointerCss: { x: 0, y: 0 },
  };

  function getStageDisplayCanvas() {
    if (!editor.sourceCanvas || !editor.sourceCanvas.width || !editor.sourceCanvas.height) {
      return null;
    }
    const targetW = Math.max(1, Math.round(editor.imgW * editor.dpr));
    const targetH = Math.max(1, Math.round(editor.imgH * editor.dpr));
    if (
      editor.displayCanvas &&
      editor.displaySrc === editor.sourceCanvas &&
      editor.displayW === targetW &&
      editor.displayH === targetH
    ) {
      return editor.displayCanvas;
    }
    const dc = editor.displayCanvas || document.createElement("canvas");
    dc.width = targetW;
    dc.height = targetH;
    const dCtx = dc.getContext("2d");
    dCtx.imageSmoothingEnabled = true;
    dCtx.imageSmoothingQuality = "high";
    dCtx.drawImage(editor.sourceCanvas, 0, 0, targetW, targetH);
    editor.displayCanvas = dc;
    editor.displaySrc = editor.sourceCanvas;
    editor.displayW = targetW;
    editor.displayH = targetH;
    return dc;
  }

  function toCanvasCss(normPt) {
    return {
      x: editor.imgX + normPt.x * editor.imgW,
      y: editor.imgY + normPt.y * editor.imgH,
    };
  }

  function toNormalized(cssX, cssY) {
    return {
      x: Math.max(0, Math.min(1, (cssX - editor.imgX) / Math.max(1, editor.imgW))),
      y: Math.max(0, Math.min(1, (cssY - editor.imgY) / Math.max(1, editor.imgH))),
    };
  }

  function resizeCanvasToStage() {
    const canvas = DOM.cropCanvas;
    const wrap = DOM.cropStageWrap;
    if (!canvas || !wrap || !editor.sourceCanvas) return false;

    const rect = wrap.getBoundingClientRect();
    const isCompact = window.innerWidth <= 640;
    const cssW = Math.max(220, Math.floor(rect.width - (isCompact ? 12 : 24)));
    const maxStageH = isCompact
      ? Math.max(240, Math.min(460, Math.floor(window.innerHeight * 0.54)))
      : Math.max(320, Math.min(600, Math.floor(window.innerHeight * 0.62)));
    const srcW = editor.sourceCanvas.width;
    const srcH = editor.sourceCanvas.height;

    const pad = isCompact ? 14 : 22;
    const availW = Math.max(120, cssW - pad * 2);
    const availH = Math.max(120, maxStageH - pad * 2);
    const scale = Math.min(availW / srcW, availH / srcH);
    const imgW = Math.max(80, Math.round(srcW * scale));
    const imgH = Math.max(80, Math.round(srcH * scale));
    const cssH = imgH + pad * 2;
    const imgX = Math.round((cssW - imgW) / 2);
    const imgY = Math.round((cssH - imgH) / 2);

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.style.width = cssW + "px";
    canvas.style.height = cssH + "px";
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);

    editor.dpr = dpr;
    editor.cssW = cssW;
    editor.cssH = cssH;
    editor.imgX = imgX;
    editor.imgY = imgY;
    editor.imgW = imgW;
    editor.imgH = imgH;
    return true;
  }

  function render() {
    const canvas = DOM.cropCanvas;
    const page = PDFScan.getActivePage();
    if (!canvas || !page || !editor.sourceCanvas || !editor.sourceCanvas.width || !editor.sourceCanvas.height || !editor.imgW) {
      if (page && (!editor.sourceCanvas || !editor.sourceCanvas.width) && PDFScan.ui?.getRotatedSourceCanvas) {
        loadPageIntoCropEditor(page);
      }
      return;
    }

    const ctx = canvas.getContext("2d");
    ctx.save();
    ctx.setTransform(editor.dpr, 0, 0, editor.dpr, 0, 0);
    ctx.clearRect(0, 0, editor.cssW, editor.cssH);

    // 1. Draw cached stage-sized image (avoids rescaling 2800px source every drag frame)
    const stageImg = getStageDisplayCanvas() || editor.sourceCanvas;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(stageImg, editor.imgX, editor.imgY, editor.imgW, editor.imgH);

    const tl = toCanvasCss(page.quad.tl);
    const tr = toCanvasCss(page.quad.tr);
    const br = toCanvasCss(page.quad.br);
    const bl = toCanvasCss(page.quad.bl);

    // 2. Dim outside the quadrilateral using evenodd fill
    ctx.save();
    ctx.beginPath();
    ctx.rect(editor.imgX, editor.imgY, editor.imgW, editor.imgH);
    ctx.moveTo(tl.x, tl.y);
    ctx.lineTo(tr.x, tr.y);
    ctx.lineTo(br.x, br.y);
    ctx.lineTo(bl.x, bl.y);
    ctx.closePath();
    ctx.fillStyle = editor.activeHandle ? "rgba(10, 12, 16, 0.58)" : "rgba(10, 12, 16, 0.48)";
    ctx.fill("evenodd");
    ctx.restore();

    // 3. Perspective rule-of-thirds guide grid inside quad
    const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    ctx.save();
    ctx.strokeStyle = editor.activeHandle ? "rgba(255, 255, 255, 0.45)" : "rgba(255, 255, 255, 0.22)";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    for (const t of [1 / 3, 2 / 3]) {
      const topP = lerp(tl, tr, t);
      const botP = lerp(bl, br, t);
      ctx.beginPath();
      ctx.moveTo(topP.x, topP.y);
      ctx.lineTo(botP.x, botP.y);
      ctx.stroke();

      const leftP = lerp(tl, bl, t);
      const rightP = lerp(tr, br, t);
      ctx.beginPath();
      ctx.moveTo(leftP.x, leftP.y);
      ctx.lineTo(rightP.x, rightP.y);
      ctx.stroke();
    }
    ctx.restore();

    // 4. Outer white casing + crisp brand red quad border
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(tl.x, tl.y);
    ctx.lineTo(tr.x, tr.y);
    ctx.lineTo(br.x, br.y);
    ctx.lineTo(bl.x, bl.y);
    ctx.closePath();
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(255, 255, 255, 0.92)";
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = "#e8372a";
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.restore();

    // 5. Draw 4 edge midpoint bar handles
    const ptMap = { tl, tr, br, bl };
    for (const edge of EDGE_DEFS) {
      const pa = ptMap[edge.a];
      const pb = ptMap[edge.b];
      const mx = (pa.x + pb.x) * 0.5;
      const my = (pa.y + pb.y) * 0.5;
      const ang = Math.atan2(pb.y - pa.y, pb.x - pa.x);
      const isActive =
        editor.activeHandle &&
        editor.activeHandle.type === "edge" &&
        editor.activeHandle.key === edge.key;

      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(ang);
      ctx.fillStyle = isActive ? "#e8372a" : "#ffffff";
      ctx.strokeStyle = "#e8372a";
      ctx.lineWidth = 2;
      const pillW = isActive ? 24 : 20;
      const pillH = isActive ? 9 : 7;
      ctx.beginPath();
      ctx.roundRect(-pillW / 2, -pillH / 2, pillW, pillH, 4);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 6. Draw 4 corner ring handles
    const isNarrow = editor.cssW < 420;
    for (const key of CORNER_KEYS) {
      const pt = ptMap[key];
      const isActive =
        editor.activeHandle &&
        editor.activeHandle.type === "corner" &&
        editor.activeHandle.key === key;
      const isSelected = editor.selectedCorner === key;
      const radius = isActive ? (isNarrow ? 14.5 : 13) : (isNarrow ? 12 : 10.5);

      ctx.save();
      if (isActive || isSelected) {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, radius + 5, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(232, 55, 42, 0.24)";
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = isActive ? "#e8372a" : "#ffffff";
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = isActive ? "#ffffff" : "#e8372a";
      ctx.stroke();

      // Inner precision dot
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.4, 0, Math.PI * 2);
      ctx.fillStyle = isActive ? "#ffffff" : "#e8372a";
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
    updateMagnifierLoupe();
  }

  function updateMagnifierLoupe() {
    const loupe = DOM.magnifierLoupe;
    const mCanvas = DOM.magnifierCanvas;
    const page = PDFScan.getActivePage();
    if (!loupe || !mCanvas || !page || !editor.sourceCanvas) return;

    if (
      !editor.activeHandle ||
      (editor.activeHandle.type !== "corner" && editor.activeHandle.type !== "edge")
    ) {
      loupe.classList.remove("active");
      return;
    }

    let focusNorm;
    if (editor.activeHandle.type === "corner") {
      focusNorm = page.quad[editor.activeHandle.key];
    } else {
      const def = EDGE_DEFS.find((e) => e.key === editor.activeHandle.key);
      if (!def) return;
      focusNorm = {
        x: (page.quad[def.a].x + page.quad[def.b].x) * 0.5,
        y: (page.quad[def.a].y + page.quad[def.b].y) * 0.5,
      };
    }

    // Auto-flip loupe to opposite upper side so finger/cursor never obscures it
    const isLeftHalf = focusNorm.x < 0.5;
    loupe.classList.toggle("pos-right", isLeftHalf);
    loupe.classList.toggle("pos-left", !isLeftHalf);
    loupe.classList.add("active");

    const size = loupe.clientWidth || 120;
    const dpr = editor.dpr;
    if (mCanvas.width !== size * dpr) {
      mCanvas.width = size * dpr;
      mCanvas.height = size * dpr;
    }
    const ctx = mCanvas.getContext("2d");
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#141414";
    ctx.fillRect(0, 0, size, size);

    const src = editor.sourceCanvas;
    const zoom = 2.6;
    const patchSpan = Math.max(40, Math.min(src.width, src.height) / (3.4 * zoom));
    const sxCenter = focusNorm.x * src.width;
    const syCenter = focusNorm.y * src.height;

    const sx = sxCenter - patchSpan * 0.5;
    const sy = syCenter - patchSpan * 0.5;
    const scale = size / patchSpan;

    // Draw zoomed image patch (handling edges outside source gracefully)
    const clipSx = Math.max(0, sx);
    const clipSy = Math.max(0, sy);
    const clipEx = Math.min(src.width, sx + patchSpan);
    const clipEy = Math.min(src.height, sy + patchSpan);
    if (clipEx > clipSx && clipEy > clipSy) {
      const dx = (clipSx - sx) * scale;
      const dy = (clipSy - sy) * scale;
      const dw = (clipEx - clipSx) * scale;
      const dh = (clipEy - clipSy) * scale;
      ctx.drawImage(src, clipSx, clipSy, clipEx - clipSx, clipEy - clipSy, dx, dy, dw, dh);
    }

    // Draw zoomed quad lines inside loupe
    const mapPt = (np) => ({
      x: (np.x * src.width - sx) * scale,
      y: (np.y * src.height - sy) * scale,
    });
    const q = page.quad;
    const pts = [mapPt(q.tl), mapPt(q.tr), mapPt(q.br), mapPt(q.bl)];
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(pts[1].x, pts[1].y);
    ctx.lineTo(pts[2].x, pts[2].y);
    ctx.lineTo(pts[3].x, pts[3].y);
    ctx.closePath();
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.strokeStyle = "#e8372a";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    // Precision crosshair at center
    const mid = size * 0.5;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(mid - 11, mid);
    ctx.lineTo(mid + 11, mid);
    ctx.moveTo(mid, mid - 11);
    ctx.lineTo(mid, mid + 11);
    ctx.stroke();

    ctx.strokeStyle = "#e8372a";
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(mid - 10, mid);
    ctx.lineTo(mid + 10, mid);
    ctx.moveTo(mid, mid - 10);
    ctx.lineTo(mid, mid + 10);
    ctx.stroke();
    ctx.restore();
  }

  function pointInQuad(px, py, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i].x,
        yi = pts[i].y;
      const xj = pts[j].x,
        yj = pts[j].y;
      const intersect =
        yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function hitTest(cssX, cssY, isTouch) {
    const page = PDFScan.getActivePage();
    if (!page) return null;

    const cornerHitR = isTouch ? 40 : 20;
    const edgeHitR = isTouch ? 32 : 16;

    // 1. Corners
    let bestCorner = null;
    let bestDist = cornerHitR;
    for (const key of CORNER_KEYS) {
      const p = toCanvasCss(page.quad[key]);
      const d = Math.hypot(cssX - p.x, cssY - p.y);
      if (d <= bestDist) {
        bestDist = d;
        bestCorner = key;
      }
    }
    if (bestCorner) return { type: "corner", key: bestCorner };

    // 2. Edge midpoints
    let bestEdge = null;
    let bestEdgeDist = edgeHitR;
    for (const edge of EDGE_DEFS) {
      const pa = toCanvasCss(page.quad[edge.a]);
      const pb = toCanvasCss(page.quad[edge.b]);
      const mx = (pa.x + pb.x) * 0.5;
      const my = (pa.y + pb.y) * 0.5;
      const d = Math.hypot(cssX - mx, cssY - my);
      if (d <= bestEdgeDist) {
        bestEdgeDist = d;
        bestEdge = edge.key;
      }
    }
    if (bestEdge) return { type: "edge", key: bestEdge };

    // 3. Inside quad -> translate whole quad
    const pts = CORNER_KEYS.map((k) => toCanvasCss(page.quad[k]));
    if (pointInQuad(cssX, cssY, pts)) {
      return { type: "quad", key: "all" };
    }
    return null;
  }

  function getPointerCanvasCss(e) {
    const rect = DOM.cropCanvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  function applyCornerMoveSafely(quad, key, targetX, targetY) {
    const clamp = (v) => Math.max(0, Math.min(1, v));
    const nx = clamp(targetX);
    const ny = clamp(targetY);
    const prev = quad[key];

    // Try full move
    const cand = PDFScan.cloneQuad(quad);
    cand[key] = { x: nx, y: ny };
    if (PDFScan.edgeDetector.isNormalizedQuadConvex(cand)) {
      return cand;
    }
    // Slide smoothly along X or Y axis individually if diagonal hits convexity wall
    const candX = PDFScan.cloneQuad(quad);
    candX[key] = { x: nx, y: prev.y };
    if (PDFScan.edgeDetector.isNormalizedQuadConvex(candX)) {
      return candX;
    }
    const candY = PDFScan.cloneQuad(quad);
    candY[key] = { x: prev.x, y: ny };
    if (PDFScan.edgeDetector.isNormalizedQuadConvex(candY)) {
      return candY;
    }
    return quad;
  }

  function initEvents() {
    const canvas = DOM.cropCanvas;
    if (!canvas) return;

    canvas.addEventListener("pointerdown", (e) => {
      if (state.stageMode !== "crop") return;
      const page = PDFScan.getActivePage();
      if (!page) return;

      const pos = getPointerCanvasCss(e);
      const isTouch = e.pointerType === "touch";
      const hit = hitTest(pos.x, pos.y, isTouch);
      if (!hit) return;

      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      editor.activeHandle = hit;
      if (hit.type === "corner") editor.selectedCorner = hit.key;
      editor.dragStartPointer = pos;
      editor.dragStartQuad = PDFScan.cloneQuad(page.quad);
      editor.dragStartSnapshot = PDFScan.ui?.captureHistorySnapshot?.() || null;
      editor.pointerCss = pos;
      render();
    });

    canvas.addEventListener("pointermove", (e) => {
      if (state.stageMode !== "crop") return;
      const page = PDFScan.getActivePage();
      if (!page) return;
      const pos = getPointerCanvasCss(e);
      editor.pointerCss = pos;

      if (!editor.activeHandle) {
        // Hover cursor feedback
        const hit = hitTest(pos.x, pos.y, false);
        if (!hit) canvas.style.cursor = "default";
        else if (hit.type === "corner") canvas.style.cursor = "crosshair";
        else if (hit.type === "edge") {
          canvas.style.cursor =
            hit.key === "top" || hit.key === "bottom" ? "ns-resize" : "ew-resize";
        } else {
          canvas.style.cursor = "move";
        }
        return;
      }

      e.preventDefault();
      const dxNorm = (pos.x - editor.dragStartPointer.x) / Math.max(1, editor.imgW);
      const dyNorm = (pos.y - editor.dragStartPointer.y) / Math.max(1, editor.imgH);
      const base = editor.dragStartQuad;

      if (editor.activeHandle.type === "corner") {
        const key = editor.activeHandle.key;
        const nextQuad = applyCornerMoveSafely(
          page.quad,
          key,
          base[key].x + dxNorm,
          base[key].y + dyNorm,
        );
        page.quad = nextQuad;
      } else if (editor.activeHandle.type === "edge") {
        const def = EDGE_DEFS.find((d) => d.key === editor.activeHandle.key);
        if (def) {
          const cand = PDFScan.cloneQuad(base);
          cand[def.a] = {
            x: Math.max(0, Math.min(1, base[def.a].x + dxNorm)),
            y: Math.max(0, Math.min(1, base[def.a].y + dyNorm)),
          };
          cand[def.b] = {
            x: Math.max(0, Math.min(1, base[def.b].x + dxNorm)),
            y: Math.max(0, Math.min(1, base[def.b].y + dyNorm)),
          };
          if (PDFScan.edgeDetector.isNormalizedQuadConvex(cand)) {
            page.quad = cand;
          }
        }
      } else if (editor.activeHandle.type === "quad") {
        let minX = 1,
          maxX = 0,
          minY = 1,
          maxY = 0;
        for (const k of CORNER_KEYS) {
          minX = Math.min(minX, base[k].x);
          maxX = Math.max(maxX, base[k].x);
          minY = Math.min(minY, base[k].y);
          maxY = Math.max(maxY, base[k].y);
        }
        const clampedDx = Math.max(-minX, Math.min(1 - maxX, dxNorm));
        const clampedDy = Math.max(-minY, Math.min(1 - maxY, dyNorm));
        const next = PDFScan.cloneQuad(base);
        for (const k of CORNER_KEYS) {
          next[k] = { x: base[k].x + clampedDx, y: base[k].y + clampedDy };
        }
        page.quad = next;
      }

      render();
    });

    const endDrag = (e) => {
      if (!editor.activeHandle) return;
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch (_) {}
      editor.activeHandle = null;
      const page = PDFScan.getActivePage();
      const startSnap = editor.dragStartSnapshot;
      const startQuad = editor.dragStartQuad;
      editor.dragStartSnapshot = null;
      if (page) {
        const quadChanged =
          startQuad &&
          PDFScan.getQuadSignature(page.quad) !== PDFScan.getQuadSignature(startQuad);
        if (quadChanged) {
          if (startSnap && PDFScan.ui?.pushHistorySnapshot) {
            PDFScan.ui.pushHistorySnapshot(startSnap);
          }
          page.edgeMethod = "manual";
          PDFScan.clearDerivedPageCache(page.id);
          if (PDFScan.ui && PDFScan.ui.invalidateExport) {
            PDFScan.ui.invalidateExport();
          }
          PDFScan.storage.scheduleDBSave();
        }
      }
      render();
    };

    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);

    // Keyboard micro-nudge for selected corner
    window.addEventListener("keydown", (e) => {
      if (state.stageMode !== "crop") return;
      if (document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
        return;
      }
      const page = PDFScan.getActivePage();
      if (!page || !editor.selectedCorner || !editor.imgW) return;

      const step = (e.shiftKey ? 6 : 1.5) / editor.imgW;
      let dx = 0;
      let dy = 0;
      if (e.key === "ArrowLeft") dx = -step;
      else if (e.key === "ArrowRight") dx = step;
      else if (e.key === "ArrowUp") dy = -step;
      else if (e.key === "ArrowDown") dy = step;
      else return;

      e.preventDefault();
      const k = editor.selectedCorner;
      const now = Date.now();
      const sameBurst =
        editor.lastNudgeMeta &&
        editor.lastNudgeMeta.pageId === page.id &&
        editor.lastNudgeMeta.corner === k &&
        now - editor.lastNudgeMeta.at < 600;
      const nextQuad = applyCornerMoveSafely(page.quad, k, page.quad[k].x + dx, page.quad[k].y + dy);
      if (PDFScan.getQuadSignature(nextQuad) === PDFScan.getQuadSignature(page.quad)) return;
      if (!sameBurst && PDFScan.ui?.pushHistorySnapshot) {
        PDFScan.ui.pushHistorySnapshot();
      }
      editor.lastNudgeMeta = { pageId: page.id, corner: k, at: now };
      page.quad = nextQuad;
      page.edgeMethod = "manual";
      PDFScan.clearDerivedPageCache(page.id);
      if (PDFScan.ui?.invalidateExport) PDFScan.ui.invalidateExport();
      PDFScan.storage.scheduleDBSave();
      render();
    });

    window.addEventListener("resize", () => {
      if (state.stageMode === "crop" && editor.sourceCanvas) {
        resizeCanvasToStage();
        render();
      }
    });
  }

  function releaseDisplayCache() {
    if (editor.displayCanvas) {
      PDFScan.releaseCanvas(editor.displayCanvas);
    }
    editor.displayCanvas = null;
    editor.displaySrc = null;
    editor.displayW = 0;
    editor.displayH = 0;
  }

  function reset() {
    releaseDisplayCache();
    editor.sourceCanvas = null;
    editor.activeHandle = null;
    editor.dragStartPointer = null;
    editor.dragStartQuad = null;
    editor.dragStartSnapshot = null;
    editor.lastNudgeMeta = null;
    editor.cssW = 0;
    editor.cssH = 0;
    editor.imgW = 0;
    editor.imgH = 0;
    if (DOM.cropCanvas) {
      PDFScan.releaseCanvas(DOM.cropCanvas);
    }
  }

  async function loadPageIntoCropEditor(page) {
    if (!page) return;
    const srcCanvas = await PDFScan.ui.getRotatedSourceCanvas(page);
    editor.sourceCanvas = srcCanvas;
    resizeCanvasToStage();
    render();
  }

  PDFScan.cropEditor = {
    initEvents,
    loadPageIntoCropEditor,
    resizeCanvasToStage,
    render,
    toNormalized,
    releaseDisplayCache,
    reset,
    isDragging: () => Boolean(editor.activeHandle),
  };
})();
