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
      label: "Card #",
      regex: /\b(?:\d[\s-]?){13,19}\b/g,
      filter: function (match) {
        const digits = match.replace(/\D/g, "");
        if (digits.length < 13 || digits.length > 19) return false;
        return passesLuhn(digits);
      },
    },
    ssn: {
      label: "SSN",
      regex: /\b\d{3}-\d{2}-\d{4}\b/g,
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
      const closeHoriz = cur.xPct <= prev.xPct + prev.wPct + 0.02;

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

      const hasText = words.length > 0;
      const meta = state.pageMeta.get(pageNum) || {};
      meta.widthPt = viewport.width;
      meta.heightPt = viewport.height;
      meta.hasText = hasText;
      state.pageMeta.set(pageNum, meta);

      const entry = {
        fullText: fullText,
        spans: spans,
        words: words,
        hasText: hasText,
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

    try {
      for (let p = 1; p <= total; p++) {
        if (state.scanAbort) break;
        if (onProgress) onProgress(p, total, results.length);

        const idx = await R.extractPageTextIndex(p);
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
    };
  };
})();
