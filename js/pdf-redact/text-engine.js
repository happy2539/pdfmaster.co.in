/**
 * PDFMaster - Redact PDF: Spatial Text Extraction, Click/Drag Selection & Offline PII Scanner
 */
(function () {
  "use strict";

  window.PDFRedact = window.PDFRedact || {};
  const R = window.PDFRedact;
  const state = R.state;

  // Built-in 100% offline PII detectors
  const PII_DEFINITIONS = {
    email: {
      label: "Email",
      regex: /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g,
    },
    phone: {
      label: "Phone",
      regex: /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3,5}\)?[\s.-]?)?\d{3,5}[\s.-]?\d{4,5}\b/g,
      filter: function (match) {
        const digits = match.replace(/\D/g, "");
        return digits.length >= 10 && digits.length <= 13;
      },
    },
    aadhaar: {
      label: "Aadhaar ID",
      regex: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g,
      filter: function (match) {
        const digits = match.replace(/\D/g, "");
        return digits.length === 12 && !/^0+$/.test(digits);
      },
    },
    pan: {
      label: "PAN Card",
      regex: /\b[A-Z]{5}\d{4}[A-Z]\b/g,
    },
    card: {
      label: "Card",
      regex: /\b(?:\d[\s-]?){13,19}\b/g,
      filter: function (match) {
        const digits = match.replace(/\D/g, "");
        if (digits.length < 13 || digits.length > 19) return false;
        return passesLuhn(digits);
      },
    },
    ipv4: {
      label: "IP Address",
      regex: /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g,
    },
  };

  function passesLuhn(digits) {
    let sum = 0;
    let alt = false;
    for (let i = digits.length - 1; i >= 0; i--) {
      let n = digits.charCodeAt(i) - 48;
      if (alt) {
        n *= 2;
        if (n > 9) n -= 9;
      }
      sum += n;
      alt = !alt;
    }
    return sum % 10 === 0;
  }

  function itemBoxNormalized(item, viewport) {
    const m = item.transform; // [a, b, c, d, tx, ty]
    const tx = m[4];
    const ty = m[5];
    const baseLen = Math.hypot(m[0], m[1]) || 1;
    const ux = m[0] / baseLen;
    const uy = m[1] / baseLen;
    const w = item.width || 0;
    const h = item.height || Math.hypot(m[2], m[3]) || 10;

    // Transform all 4 corners to visual viewport coordinates (handles /Rotate & vertical text)
    const p1 = viewport.convertToViewportPoint(tx, ty);
    const p2 = viewport.convertToViewportPoint(tx + ux * w, ty + uy * w);
    const p3 = viewport.convertToViewportPoint(tx - uy * h, ty + ux * h);
    const p4 = viewport.convertToViewportPoint(tx + ux * w - uy * h, ty + uy * w + ux * h);

    const xs = [p1[0], p2[0], p3[0], p4[0]];
    const ys = [p1[1], p2[1], p3[1], p4[1]];
    const minX = Math.min.apply(null, xs);
    const maxX = Math.max.apply(null, xs);
    const minY = Math.min.apply(null, ys);
    const maxY = Math.max.apply(null, ys);

    const vw = viewport.width || 1;
    const vh = viewport.height || 1;
    const isHorizontal = Math.abs(p2[0] - p1[0]) >= Math.abs(p2[1] - p1[1]);

    return {
      xPct: R.clamp(minX / vw, 0, 1),
      yPct: R.clamp(minY / vh, 0, 1),
      wPct: R.clamp((maxX - minX) / vw, 0.004, 1),
      hPct: R.clamp((maxY - minY) / vh, 0.006, 1),
      forwardX: p2[0] >= p1[0],
      isHorizontal: isHorizontal,
    };
  }

  function sliceItemRect(box, strLen, startIdx, endIdx) {
    if (!box.isHorizontal || strLen <= 0) {
      return {
        xPct: box.xPct,
        yPct: box.yPct,
        wPct: box.wPct,
        hPct: box.hPct,
      };
    }
    const f0 = R.clamp(startIdx / strLen, 0, 1);
    const f1 = R.clamp(endIdx / strLen, 0, 1);
    const leftFrac = box.forwardX ? f0 : 1 - f1;
    const spanFrac = Math.max(0.02, f1 - f0);
    const padX = 0.0018;
    const padY = 0.0018;
    const x = R.clamp(box.xPct + box.wPct * leftFrac - padX, 0, 1);
    const y = R.clamp(box.yPct - padY, 0, 1);
    const w = R.clamp(box.wPct * spanFrac + padX * 2, 0.008, 1 - x);
    const h = R.clamp(box.hPct + padY * 2, 0.01, 1 - y);
    return { xPct: x, yPct: y, wPct: w, hPct: h };
  }

  R.mergeRectsByLine = function (rects) {
    if (!rects || rects.length === 0) return [];
    const sorted = rects.slice().sort(function (a, b) {
      const cyA = a.yPct + a.hPct / 2;
      const cyB = b.yPct + b.hPct / 2;
      if (Math.abs(cyA - cyB) > Math.min(a.hPct, b.hPct) * 0.55) {
        return cyA - cyB;
      }
      return a.xPct - b.xPct;
    });

    const merged = [Object.assign({}, sorted[0])];
    for (let i = 1; i < sorted.length; i++) {
      const prev = merged[merged.length - 1];
      const cur = sorted[i];
      const prevCy = prev.yPct + prev.hPct / 2;
      const curCy = cur.yPct + cur.hPct / 2;
      const sameLine = Math.abs(prevCy - curCy) <= Math.max(prev.hPct, cur.hPct) * 0.55;
      const horizGap = Math.max(0.024, Math.min(prev.hPct, cur.hPct) * 0.9);
      const closeHoriz = cur.xPct <= prev.xPct + prev.wPct + horizGap;

      if (sameLine && closeHoriz) {
        const minX = Math.min(prev.xPct, cur.xPct);
        const minY = Math.min(prev.yPct, cur.yPct);
        const maxX = Math.max(prev.xPct + prev.wPct, cur.xPct + cur.wPct);
        const maxY = Math.max(prev.yPct + prev.hPct, cur.yPct + cur.hPct);
        prev.xPct = minX;
        prev.yPct = minY;
        prev.wPct = maxX - minX;
        prev.hPct = maxY - minY;
      } else {
        merged.push(Object.assign({}, cur));
      }
    }
    return merged;
  };

  // ---------- Embedded Photo / Scanned Page Detection & Lazy OCR ----------
  const TESSERACT_CONFIG = {
    corePath: "https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.0/tesseract-core-simd-lstm.wasm.js",
    workerPath: "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js",
    langPath: "https://tessdata.projectnaptha.com/4.0.0_fast",
  };

  let ocrWorker = null;
  let ocrWorkerPromise = null;
  let ocrGeneration = 0;
  let ocrQueue = Promise.resolve();
  const pageOcrInFlight = new Map();

  function mulMatrix(a, b) {
    return [
      a[0] * b[0] + a[2] * b[1],
      a[1] * b[0] + a[3] * b[1],
      a[0] * b[2] + a[2] * b[3],
      a[1] * b[2] + a[3] * b[3],
      a[0] * b[4] + a[2] * b[5] + a[4],
      a[1] * b[4] + a[3] * b[5] + a[5],
    ];
  }

  function transformPt(m, x, y) {
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  }

  function extractRawImageBoxes(opList, viewport) {
    const OPS = window.pdfjsLib && window.pdfjsLib.OPS;
    if (!OPS || !opList || !opList.fnArray) return { boxes: [], hasVisualOps: false };

    const stack = [];
    let ctm = [1, 0, 0, 1, 0, 0];
    const vw = viewport.width || 1;
    const vh = viewport.height || 1;
    const boxes = [];
    let hasVisualOps = false;

    const fns = opList.fnArray;
    const argsArr = opList.argsArray || [];

    for (let i = 0; i < fns.length; i++) {
      const fn = fns[i];
      const args = argsArr[i];

      if (fn === OPS.save) {
        stack.push(ctm.slice());
      } else if (fn === OPS.restore) {
        if (stack.length > 0) ctm = stack.pop();
      } else if (fn === OPS.transform && args && args.length >= 6) {
        ctm = mulMatrix(ctm, args);
      } else if (fn === OPS.paintFormXObjectBegin) {
        stack.push(ctm.slice());
        if (args && Array.isArray(args[0]) && args[0].length >= 6) {
          ctm = mulMatrix(ctm, args[0]);
        }
      } else if (fn === OPS.paintFormXObjectEnd) {
        if (stack.length > 0) ctm = stack.pop();
      } else if (
        fn === OPS.paintImageXObject ||
        fn === OPS.paintInlineImageXObject ||
        fn === OPS.paintImageXObjectRepeat ||
        (OPS.paintJpegXObject && fn === OPS.paintJpegXObject)
      ) {
        hasVisualOps = true;
        const c0 = viewport.convertToViewportPoint.apply(viewport, transformPt(ctm, 0, 0));
        const c1 = viewport.convertToViewportPoint.apply(viewport, transformPt(ctm, 1, 0));
        const c2 = viewport.convertToViewportPoint.apply(viewport, transformPt(ctm, 0, 1));
        const c3 = viewport.convertToViewportPoint.apply(viewport, transformPt(ctm, 1, 1));
        const minX = Math.max(0, Math.min(c0[0], c1[0], c2[0], c3[0]));
        const maxX = Math.min(vw, Math.max(c0[0], c1[0], c2[0], c3[0]));
        const minY = Math.max(0, Math.min(c0[1], c1[1], c2[1], c3[1]));
        const maxY = Math.min(vh, Math.max(c0[1], c1[1], c2[1], c3[1]));
        const wPt = maxX - minX;
        const hPt = maxY - minY;
        if (wPt >= 4 && hPt >= 4) {
          boxes.push({
            xPct: R.clamp(minX / vw, 0, 1),
            yPct: R.clamp(minY / vh, 0, 1),
            wPct: R.clamp(wPt / vw, 0, 1),
            hPct: R.clamp(hPt / vh, 0, 1),
          });
        }
      } else if (
        fn === OPS.paintImageMaskXObject ||
        fn === OPS.fill ||
        fn === OPS.eoFill ||
        fn === OPS.stroke
      ) {
        hasVisualOps = true;
      }
    }

    return { boxes: boxes, hasVisualOps: hasVisualOps };
  }

  function mergeImageRegions(rawBoxes, vpWidthPt, vpHeightPt, vectorWords) {
    if (!rawBoxes.length) {
      return [];
    }

    // Cluster overlapping or edge-touching strips (common in mobile photo-scanner PDFs)
    const gap = 0.015;
    const clusters = rawBoxes.map(function (b) {
      return { xPct: b.xPct, yPct: b.yPct, wPct: b.wPct, hPct: b.hPct };
    });

    let mergedAny = true;
    while (mergedAny) {
      mergedAny = false;
      for (let i = 0; i < clusters.length; i++) {
        for (let j = i + 1; j < clusters.length; j++) {
          const a = clusters[i];
          const b = clusters[j];
          const overlapX = a.xPct <= b.xPct + b.wPct + gap && b.xPct <= a.xPct + a.wPct + gap;
          const overlapY = a.yPct <= b.yPct + b.hPct + gap && b.yPct <= a.yPct + a.hPct + gap;
          if (overlapX && overlapY) {
            const minX = Math.min(a.xPct, b.xPct);
            const minY = Math.min(a.yPct, b.yPct);
            const maxX = Math.max(a.xPct + a.wPct, b.xPct + b.wPct);
            const maxY = Math.max(a.yPct + a.hPct, b.yPct + b.hPct);
            a.xPct = minX;
            a.yPct = minY;
            a.wPct = maxX - minX;
            a.hPct = maxY - minY;
            clusters.splice(j, 1);
            mergedAny = true;
            break;
          }
        }
        if (mergedAny) break;
      }
    }

    const hasVector = vectorWords.length > 0;
    const regions = [];
    for (let i = 0; i < clusters.length; i++) {
      const r = clusters[i];
      const wPt = r.wPct * vpWidthPt;
      const hPt = r.hPct * vpHeightPt;
      const areaFrac = r.wPct * r.hPct;

      if (hasVector) {
        // Skip small icons, QR codes, lines, and signatures on text pages
        if (wPt < 75 || hPt < 28 || areaFrac < 0.008) continue;

        // Only skip when dense multi-line vector text genuinely covers the image region
        // (e.g., full-page OCR sandwich PDF or contract over subtle background texture),
        // never when only sparse annotations/captions (like a name or stamp) sit on a photo.
        let coveredWords = 0;
        let minCy = 1;
        let maxCy = 0;
        const yBuckets = new Set();
        for (let w = 0; w < vectorWords.length; w++) {
          const vwWord = vectorWords[w];
          const cx = vwWord.xPct + vwWord.wPct * 0.5;
          const cy = vwWord.yPct + vwWord.hPct * 0.5;
          if (cx >= r.xPct && cx <= r.xPct + r.wPct && cy >= r.yPct && cy <= r.yPct + r.hPct) {
            coveredWords++;
            if (cy < minCy) minCy = cy;
            if (cy > maxCy) maxCy = cy;
            yBuckets.add(Math.round(cy * 45));
          }
        }
        const vertSpanRatio = r.hPct > 0 ? (maxCy - minCy) / r.hPct : 0;
        if (coveredWords >= 28 && yBuckets.size >= 6 && vertSpanRatio >= 0.35) continue;
      } else {
        // Even without vector text, skip tiny < 18pt PDF artifacts
        if (wPt < 18 || hPt < 14) continue;
      }

      const pad = 0.006;
      const rx = R.clamp(r.xPct - pad, 0, 1);
      const ry = R.clamp(r.yPct - pad, 0, 1);
      regions.push({
        xPct: rx,
        yPct: ry,
        wPct: R.clamp(r.xPct + r.wPct + pad, 0, 1) - rx,
        hPct: R.clamp(r.yPct + r.hPct + pad, 0, 1) - ry,
      });
    }

    return regions;
  }

  function appendWordToEntry(entry, text, box, skipSpace) {
    if (!skipSpace && entry.fullText.length > 0 && !/\s$/.test(entry.fullText) && !/^\s/.test(text)) {
      entry.fullText += " ";
    }
    const startOffset = entry.fullText.length;
    entry.fullText += text;
    const endOffset = entry.fullText.length;

    entry.spans.push({
      startOffset: startOffset,
      endOffset: endOffset,
      str: text,
      box: {
        xPct: box.xPct,
        yPct: box.yPct,
        wPct: box.wPct,
        hPct: box.hPct,
        forwardX: true,
        isHorizontal: true,
      },
    });
    entry.words.push({
      text: text,
      xPct: box.xPct,
      yPct: box.yPct,
      wPct: box.wPct,
      hPct: box.hPct,
    });
  }

  function wordOverlapsExisting(box, existingWords) {
    const bArea = box.wPct * box.hPct;
    if (bArea <= 0) return false;
    for (let i = 0; i < existingWords.length; i++) {
      const e = existingWords[i];
      const ix = Math.max(0, Math.min(box.xPct + box.wPct, e.xPct + e.wPct) - Math.max(box.xPct, e.xPct));
      if (ix <= 0) continue;
      const iy = Math.max(0, Math.min(box.yPct + box.hPct, e.yPct + e.hPct) - Math.max(box.yPct, e.yPct));
      if (iy <= 0) continue;
      const minArea = Math.min(bArea, e.wPct * e.hPct);
      if (minArea > 0 && (ix * iy) / minArea >= 0.45) return true;
    }
    return false;
  }

  R.terminateOcrWorker = function () {
    ocrGeneration++;
    pageOcrInFlight.clear();
    const w = ocrWorker;
    const p = ocrWorkerPromise;
    ocrWorker = null;
    ocrWorkerPromise = null;
    if (w && typeof w.terminate === "function") {
      try {
        w.terminate();
      } catch (_) {}
    } else if (p) {
      p.then(function (resolved) {
        if (resolved && typeof resolved.terminate === "function") {
          try {
            resolved.terminate();
          } catch (_) {}
        }
      }).catch(function () {});
    }
  };

  async function ensureOcrWorker(onStatus) {
    if (ocrWorker) return ocrWorker;
    if (ocrWorkerPromise) return ocrWorkerPromise;
    if (!window.Tesseract || typeof window.Tesseract.createWorker !== "function") {
      return null;
    }

    const gen = ocrGeneration;
    if (onStatus) onStatus("Loading OCR engine…");

    ocrWorkerPromise = window.Tesseract.createWorker("eng", 1, TESSERACT_CONFIG)
      .then(function (worker) {
        if (gen !== ocrGeneration) {
          try {
            worker.terminate();
          } catch (_) {}
          return null;
        }
        ocrWorker = worker;
        return worker;
      })
      .catch(function (err) {
        console.warn("[Redact OCR] Worker init failed:", err);
        ocrWorker = null;
        ocrWorkerPromise = null;
        return null;
      });

    return ocrWorkerPromise;
  }

  function collectOcrWords(data) {
    if (!data) return [];
    if (Array.isArray(data.words) && data.words.length > 0) {
      return data.words;
    }
    const collected = [];
    const blocks = data.blocks;
    if (!Array.isArray(blocks)) return collected;
    for (let bi = 0; bi < blocks.length; bi++) {
      const paras = blocks[bi] && blocks[bi].paragraphs;
      if (!Array.isArray(paras)) continue;
      for (let pi = 0; pi < paras.length; pi++) {
        const lines = paras[pi] && paras[pi].lines;
        if (!Array.isArray(lines)) continue;
        for (let li = 0; li < lines.length; li++) {
          const words = lines[li] && lines[li].words;
          if (!Array.isArray(words)) continue;
          for (let wi = 0; wi < words.length; wi++) {
            collected.push(words[wi]);
          }
        }
      }
    }
    return collected;
  }

  async function renderRegionForOcr(page, region, vp1) {
    const hw = state.hardware || R.detectHardware();
    const maxDim = Math.min(2200, hw.maxCanvasDim || 2200);
    const regWPt = Math.max(16, region.wPct * vp1.width);
    const regHPt = Math.max(16, region.hPct * vp1.height);

    // Aim for crisp readable text resolution while respecting hardware memory limits
    const desiredScale = region.wPct > 0.7 && region.hPct > 0.7 ? 2.15 : 2.85;
    const minNeededScale = Math.max(1.8, Math.min(3.2, 1300 / Math.max(regWPt, regHPt)));
    let scale = Math.max(desiredScale, minNeededScale);
    const maxAllowedScale = Math.min(maxDim / regWPt, maxDim / regHPt);
    scale = Math.max(1.0, Math.min(scale, maxAllowedScale, 3.2));

    const cropX = Math.floor(region.xPct * vp1.width * scale);
    const cropY = Math.floor(region.yPct * vp1.height * scale);
    const cropW = Math.max(16, Math.min(maxDim, Math.ceil(region.wPct * vp1.width * scale)));
    const cropH = Math.max(16, Math.min(maxDim, Math.ceil(region.hPct * vp1.height * scale)));

    const canvas = document.createElement("canvas");
    canvas.width = cropW;
    canvas.height = cropH;
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, cropW, cropH);

    const vpCrop = page.getViewport({
      scale: scale,
      offsetX: -cropX,
      offsetY: -cropY,
    });
    await page.render({ canvasContext: ctx, viewport: vpCrop, intent: "print" }).promise;

    return {
      canvas: canvas,
      cropX: cropX,
      cropY: cropY,
      cropW: cropW,
      cropH: cropH,
      fullScaledW: vp1.width * scale,
      fullScaledH: vp1.height * scale,
    };
  }

  R.ensurePageOcrText = async function (pageNum, onStatus) {
    if (!state.pdfJsDoc) return null;
    let entry = await R.extractPageTextIndex(pageNum);
    if (!entry) return null;
    if (entry.ocrDone || !entry.ocrRegions || entry.ocrRegions.length === 0) {
      return entry;
    }

    if (pageOcrInFlight.has(pageNum)) {
      return pageOcrInFlight.get(pageNum);
    }

    const gen = ocrGeneration;
    const promise = (ocrQueue = ocrQueue
      .catch(function () {})
      .then(async function () {
        if (!state.pdfJsDoc || gen !== ocrGeneration) return entry;
        entry = await R.extractPageTextIndex(pageNum);
        if (!entry || entry.ocrDone || !entry.ocrRegions.length) return entry;

        const worker = await ensureOcrWorker(onStatus);
        if (!worker || gen !== ocrGeneration) {
          entry.ocrError = true;
          return entry;
        }

        if (onStatus) onStatus("Scanning photo text on page " + pageNum + "…");

        let page = null;
        try {
          page = await state.pdfJsDoc.getPage(pageNum);
          const vp1 = page.getViewport({ scale: 1.0 });

          for (let ri = 0; ri < entry.ocrRegions.length; ri++) {
            if (gen !== ocrGeneration || !state.pdfJsDoc) break;
            const region = entry.ocrRegions[ri];
            let rendered = null;
            try {
              rendered = await renderRegionForOcr(page, region, vp1);
              if (gen !== ocrGeneration || !ocrWorker) break;

              const rec = await ocrWorker.recognize(
                rendered.canvas,
                {},
                { text: true, blocks: true, hocr: false, tsv: false }
              );
              if (gen !== ocrGeneration) break;

              const ocrWords = collectOcrWords(rec && rec.data);
              let prevAccepted = null;
              for (let wi = 0; wi < ocrWords.length; wi++) {
                const ow = ocrWords[wi];
                const rawText = ow && typeof ow.text === "string" ? ow.text.trim() : "";
                if (!rawText || !ow.bbox) continue;

                const bw = ow.bbox.x1 - ow.bbox.x0;
                const bh = ow.bbox.y1 - ow.bbox.y0;
                if (bw < 2 || bh < 4) continue;
                // Skip full-width horizontal rule noise
                if (bh <= 3 && bw > rendered.cropW * 0.4) continue;

                const conf = typeof ow.confidence === "number" ? ow.confidence : 0;
                if (conf < 25 && !/[a-zA-Z0-9@]/.test(rawText)) continue;
                if (conf < 12 && rawText.length <= 2) continue;

                const padX = 0.0018;
                const padY = 0.0018;
                const xPct = R.clamp(
                  (rendered.cropX + ow.bbox.x0) / rendered.fullScaledW - padX,
                  0,
                  1
                );
                const yPct = R.clamp(
                  (rendered.cropY + ow.bbox.y0) / rendered.fullScaledH - padY,
                  0,
                  1
                );
                const wPct = R.clamp(
                  bw / rendered.fullScaledW + padX * 2,
                  0.006,
                  1 - xPct
                );
                const hPct = R.clamp(
                  bh / rendered.fullScaledH + padY * 2,
                  0.008,
                  1 - yPct
                );
                const box = { xPct: xPct, yPct: yPct, wPct: wPct, hPct: hPct };

                if (wordOverlapsExisting(box, entry.words)) continue;

                let skipSpace = false;
                if (prevAccepted) {
                  const prevCy = (prevAccepted.bbox.y0 + prevAccepted.bbox.y1) * 0.5;
                  const curCy = (ow.bbox.y0 + ow.bbox.y1) * 0.5;
                  const sameLine = Math.abs(curCy - prevCy) <= Math.max(bh, prevAccepted.bh) * 0.55;
                  const gapPx = ow.bbox.x0 - prevAccepted.bbox.x1;
                  const minH = Math.min(bh, prevAccepted.bh);
                  const tightPunct = /[.@/_-]$/.test(prevAccepted.text) || /^[@._/-]/.test(rawText);
                  if (sameLine && tightPunct && gapPx >= -minH * 0.2 && gapPx <= minH * 0.25) {
                    skipSpace = true;
                  }
                }
                appendWordToEntry(entry, rawText, box, skipSpace);
                prevAccepted = { text: rawText, bbox: ow.bbox, bh: bh };
              }
            } finally {
              if (rendered && rendered.canvas) {
                rendered.canvas.width = 0;
                rendered.canvas.height = 0;
              }
            }
          }

          if (gen === ocrGeneration) {
            entry.ocrDone = true;
            entry.ocrError = false;
            entry.hasText = entry.words.length > 0;
            const meta = state.pageMeta.get(pageNum) || {};
            meta.hasText = entry.hasText;
            meta.ocrDone = true;
            state.pageMeta.set(pageNum, meta);
            cacheSet(pageNum, entry);
          }
          return entry;
        } catch (err) {
          console.warn("[Redact OCR] Page " + pageNum + " failed:", err);
          entry.ocrError = true;
          return entry;
        } finally {
          if (page && typeof page.cleanup === "function") {
            try {
              page.cleanup();
            } catch (_) {}
          }
        }
      })).finally(function () {
      pageOcrInFlight.delete(pageNum);
    });

    pageOcrInFlight.set(pageNum, promise);
    return promise;
  };

  function cacheSet(pageNum, data) {
    if (state.pageTextCache.has(pageNum)) {
      state.pageTextCache.delete(pageNum);
    }
    state.pageTextCache.set(pageNum, data);
    while (state.pageTextCache.size > R.MAX_TEXT_CACHE_PAGES) {
      const oldestKey = state.pageTextCache.keys().next().value;
      state.pageTextCache.delete(oldestKey);
    }
  }

  R.extractPageTextIndex = async function (pageNum) {
    if (!state.pdfJsDoc) return null;
    if (state.pageTextCache.has(pageNum)) {
      const hit = state.pageTextCache.get(pageNum);
      cacheSet(pageNum, hit);
      return hit;
    }

    let page = null;
    try {
      page = await state.pdfJsDoc.getPage(pageNum);
      const viewport = page.getViewport({ scale: 1.0 });
      const content = await page.getTextContent();

      let fullText = "";
      const spans = [];
      const words = [];

      for (let i = 0; i < content.items.length; i++) {
        const item = content.items[i];
        const str = item.str;
        if (!str || !str.length) continue;

        if (fullText.length > 0 && !/\s$/.test(fullText) && !/^\s/.test(str)) {
          fullText += " ";
        }
        const startOffset = fullText.length;
        fullText += str;
        const endOffset = fullText.length;

        if (!str.trim()) continue;
        const box = itemBoxNormalized(item, viewport);
        spans.push({
          startOffset: startOffset,
          endOffset: endOffset,
          str: str,
          box: box,
        });

        // Build word boxes for fast drag-select text redaction
        const wordRegex = /\S+/g;
        let wm;
        while ((wm = wordRegex.exec(str)) !== null) {
          const rect = sliceItemRect(box, str.length, wm.index, wm.index + wm[0].length);
          words.push({
            text: wm[0],
            xPct: rect.xPct,
            yPct: rect.yPct,
            wPct: rect.wPct,
            hPct: rect.hPct,
          });
        }
      }

      // Inspect PDF operator list to detect embedded photos or scanned image pages
      let ocrRegions = [];
      try {
        const opList = await page.getOperatorList();
        const extracted = extractRawImageBoxes(opList, viewport);
        ocrRegions = mergeImageRegions(extracted.boxes, viewport.width, viewport.height, words);
        if (ocrRegions.length === 0 && words.length === 0 && extracted.hasVisualOps) {
          ocrRegions = [{ xPct: 0, yPct: 0, wPct: 1, hPct: 1 }];
        }
      } catch (err) {
        if (words.length === 0) {
          ocrRegions = [{ xPct: 0, yPct: 0, wPct: 1, hPct: 1 }];
        }
      }

      const hasText = words.length > 0;
      const meta = state.pageMeta.get(pageNum) || {};
      meta.widthPt = viewport.width;
      meta.heightPt = viewport.height;
      meta.hasText = hasText;
      meta.hasOcrCandidates = ocrRegions.length > 0;
      state.pageMeta.set(pageNum, meta);

      const entry = {
        fullText: fullText,
        spans: spans,
        words: words,
        hasText: hasText,
        ocrRegions: ocrRegions,
        ocrDone: ocrRegions.length === 0,
        ocrError: false,
      };
      cacheSet(pageNum, entry);
      return entry;
    } finally {
      if (page && typeof page.cleanup === "function") {
        try {
          page.cleanup();
        } catch (_) {}
      }
    }
  };

  R.getWordsInNormalizedRect = function (pageNum, selRect) {
    const entry = state.pageTextCache.get(pageNum);
    if (!entry || !entry.words.length) return [];
    const hits = [];
    for (let i = 0; i < entry.words.length; i++) {
      const w = entry.words[i];
      const overlaps =
        w.xPct < selRect.xPct + selRect.wPct &&
        w.xPct + w.wPct > selRect.xPct &&
        w.yPct < selRect.yPct + selRect.hPct &&
        w.yPct + w.hPct > selRect.yPct;
      if (overlaps) hits.push(w);
    }
    return hits;
  };

  function collectRectsForCharRange(entry, matchStart, matchEnd) {
    const rects = [];
    for (let i = 0; i < entry.spans.length; i++) {
      const sp = entry.spans[i];
      if (sp.endOffset <= matchStart || sp.startOffset >= matchEnd) continue;
      const localStart = Math.max(0, matchStart - sp.startOffset);
      const localEnd = Math.min(sp.str.length, matchEnd - sp.startOffset);
      if (localEnd > localStart) {
        rects.push(sliceItemRect(sp.box, sp.str.length, localStart, localEnd));
      }
    }
    return R.mergeRectsByLine(rects);
  }

  function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  R.scanDocumentForMatches = async function (opts, onProgress) {
    if (!state.pdfJsDoc) return [];
    state.isScanning = true;
    state.scanAbort = false;

    const results = [];
    const patterns = [];

    if (opts.query && opts.query.trim()) {
      const raw = opts.query.trim();
      const flags = opts.caseSensitive ? "g" : "gi";
      let rx;
      if (opts.useRegex) {
        rx = new RegExp(raw, flags);
      } else {
        rx = new RegExp(escapeRegex(raw), flags);
      }
      patterns.push({ tag: "Search", regex: rx, filter: null });
    }

    if (opts.piiTypes && opts.piiTypes.length) {
      opts.piiTypes.forEach(function (key) {
        const def = PII_DEFINITIONS[key];
        if (!def) return;
        patterns.push({
          tag: def.label,
          regex: new RegExp(def.regex.source, def.regex.flags),
          filter: def.filter || null,
        });
      });
    }

    if (patterns.length === 0) {
      state.isScanning = false;
      return [];
    }

    let lastYield = performance.now();
    const total = state.totalPages;
    let scannedPagesWithZeroText = 0;
    let ocrFailedPages = 0;

    try {
      for (let p = 1; p <= total; p++) {
        if (state.scanAbort) break;
        if (onProgress) onProgress(p, total, results.length);

        let idx = await R.extractPageTextIndex(p);
        if (idx && !idx.ocrDone && idx.ocrRegions && idx.ocrRegions.length > 0) {
          idx = await R.ensurePageOcrText(p, function (statusMsg) {
            if (onProgress) onProgress(p, total, results.length, statusMsg);
          });
          if (idx && idx.ocrError) {
            ocrFailedPages++;
          }
        }
        if (state.scanAbort) break;

        if (idx && !idx.hasText) {
          scannedPagesWithZeroText++;
        } else if (idx && idx.fullText) {
          for (let k = 0; k < patterns.length; k++) {
            const pat = patterns[k];
            pat.regex.lastIndex = 0;
            let m;
            let guard = 0;
            while ((m = pat.regex.exec(idx.fullText)) !== null && guard++ < 500) {
              const txt = m[0];
              if (!txt || !txt.trim()) {
                if (m.index === pat.regex.lastIndex) pat.regex.lastIndex++;
                continue;
              }
              if (pat.filter && !pat.filter(txt)) continue;
              const rects = collectRectsForCharRange(idx, m.index, m.index + txt.length);
              if (rects.length > 0) {
                results.push({
                  id: R.uid("hit"),
                  pageNum: p,
                  tag: pat.tag,
                  snippet: txt.slice(0, 64),
                  rects: rects,
                  applied: false,
                });
              }
            }
          }
        }

        if (performance.now() - lastYield > 16) {
          await R.yieldFrame();
          lastYield = performance.now();
        }
      }
    } finally {
      state.isScanning = false;
    }

    state.searchMatches = results;
    return {
      matches: results,
      aborted: state.scanAbort,
      scannedPagesWithZeroText: scannedPagesWithZeroText,
      ocrFailedPages: ocrFailedPages,
    };
  };
})();
