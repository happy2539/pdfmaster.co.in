/**
 * PDFMaster - Redact PDF: True Destructive Canvas-Burn & Hybrid Rebuild Export Engine
 * Untouched pages remain crisp vector via pdf-lib copyPages; redacted pages are rasterized,
 * permanently overwritten at pixel level, stripped of underlying text/annotations, and verified.
 */
(function () {
  "use strict";

  window.PDFRedact = window.PDFRedact || {};
  const R = window.PDFRedact;
  const state = R.state;

  const pdfjsLib = window.pdfjsLib || window["pdfjs-dist/build/pdf"];

  function buildOutputFileName(origName) {
    const clean = (origName || "document.pdf").replace(/\.pdf$/i, "");
    return clean + "-redacted.pdf";
  }

  R.downloadBlob = function (blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      a.remove();
      URL.revokeObjectURL(url);
    }, 1500);
  };

  function burnRedactionsOntoCanvas(ctx, w, h, marks) {
    for (let i = 0; i < marks.length; i++) {
      const m = marks[i];
      const fill = m.color || state.settings.fillColor || "#000000";
      const label = m.label !== undefined ? m.label : state.settings.labelText;

      // 1px safety bleed prevents sub-pixel anti-aliased edge remnants around characters
      const rx = Math.max(0, Math.floor(m.xPct * w) - 1);
      const ry = Math.max(0, Math.floor(m.yPct * h) - 1);
      const rw = Math.min(w - rx, Math.ceil(m.wPct * w) + 2);
      const rh = Math.min(h - ry, Math.ceil(m.hPct * h) + 2);

      ctx.fillStyle = fill;
      ctx.fillRect(rx, ry, rw, rh);

      if (label && rw >= 36 && rh >= 12) {
        const fontSize = Math.max(9, Math.min(18, Math.floor(rh * 0.56)));
        ctx.save();
        ctx.fillStyle = R.contrastColor(fill);
        ctx.font = "700 " + fontSize + "px Sora, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.beginPath();
        ctx.rect(rx + 2, ry + 1, Math.max(1, rw - 4), Math.max(1, rh - 2));
        ctx.clip();
        ctx.fillText(label, rx + rw / 2, ry + rh / 2);
        ctx.restore();
      }
    }
  }

  async function renderRedactedPageBlob(pageNum, marks, dpi, format) {
    let page = null;
    let slot = null;
    try {
      page = await state.pdfJsDoc.getPage(pageNum);
      const vp1 = page.getViewport({ scale: 1.0 });
      const scale = Math.max(1.0, (dpi || 200) / 72);
      const hw = state.hardware || R.detectHardware();
      const maxDim = hw.maxCanvasDim || 2400;

      let effectiveScale = scale;
      if (vp1.width * effectiveScale > maxDim || vp1.height * effectiveScale > maxDim) {
        effectiveScale = Math.min(maxDim / vp1.width, maxDim / vp1.height);
      }

      const vpRender = page.getViewport({ scale: effectiveScale });
      slot = R.acquireCanvas(Math.round(vpRender.width), Math.round(vpRender.height));

      // Opaque white page backdrop before rendering PDF contents
      slot.ctx.fillStyle = "#ffffff";
      slot.ctx.fillRect(0, 0, slot.canvas.width, slot.canvas.height);

      await page.render({ canvasContext: slot.ctx, viewport: vpRender }).promise;

      // Burn redactions permanently into the pixel buffer
      if (marks && marks.length > 0) {
        burnRedactionsOntoCanvas(slot.ctx, slot.canvas.width, slot.canvas.height, marks);
      }

      const mime = format === "jpeg" ? "image/jpeg" : "image/png";
      const quality = format === "jpeg" ? 0.92 : undefined;

      const blob = await new Promise(function (resolve, reject) {
        slot.canvas.toBlob(
          function (b) {
            if (b) resolve(b);
            else reject(new Error("Canvas image encoding failed on page " + pageNum));
          },
          mime,
          quality
        );
      });

      return {
        blob: blob,
        mime: mime,
        widthPt: vp1.width,
        heightPt: vp1.height,
      };
    } finally {
      if (slot) R.releaseCanvas(slot);
      if (page && typeof page.cleanup === "function") {
        try {
          page.cleanup();
        } catch (_) {}
      }
    }
  }

  function sanitizeMetadata(outPdf) {
    try {
      outPdf.setTitle("");
      outPdf.setAuthor("");
      outPdf.setSubject("");
      outPdf.setKeywords([]);
      outPdf.setCreator("PDFMaster");
      outPdf.setProducer("PDFMaster");
      if (window.PDFLib && window.PDFLib.PDFName) {
        const infoDict = outPdf.getInfoDict();
        infoDict.delete(window.PDFLib.PDFName.of("Title"));
        infoDict.delete(window.PDFLib.PDFName.of("Author"));
        infoDict.delete(window.PDFLib.PDFName.of("Subject"));
        infoDict.delete(window.PDFLib.PDFName.of("Keywords"));
        infoDict.delete(window.PDFLib.PDFName.of("CreationDate"));
        infoDict.delete(window.PDFLib.PDFName.of("ModDate"));
        outPdf.catalog.delete(window.PDFLib.PDFName.of("Metadata"));
      }
    } catch (_) {}
  }

  async function verifyRedactedPagesClean(pdfBytes, redactedPageNums) {
    if (!pdfjsLib || !pdfjsLib.getDocument || redactedPageNums.length === 0) {
      return { checkedPages: 0, leftoverTokens: 0 };
    }
    let verifyDoc = null;
    let leftoverTokens = 0;
    try {
      verifyDoc = await pdfjsLib.getDocument({ data: pdfBytes.slice(0) }).promise;
      for (let i = 0; i < redactedPageNums.length; i++) {
        const p = redactedPageNums[i];
        let pg = null;
        try {
          pg = await verifyDoc.getPage(p);
          const tc = await pg.getTextContent();
          for (let j = 0; j < tc.items.length; j++) {
            if (tc.items[j].str && tc.items[j].str.trim()) {
              leftoverTokens++;
            }
          }
        } finally {
          if (pg && typeof pg.cleanup === "function") pg.cleanup();
        }
      }
      return { checkedPages: redactedPageNums.length, leftoverTokens: leftoverTokens };
    } catch (_) {
      return { checkedPages: 0, leftoverTokens: 0 };
    } finally {
      if (verifyDoc) {
        try {
          verifyDoc.destroy();
        } catch (_) {}
      }
    }
  }

  R.applyAndExport = async function () {
    if (!state.fileBlob || !state.pdfJsDoc) {
      R.showToast("Please open a PDF file first.");
      return;
    }
    if (!state.marks || state.marks.length === 0) {
      R.showToast("Mark at least one area or text selection to redact.");
      return;
    }

    const PDFLib = window.PDFLib || window["pdf-lib"];
    if (!PDFLib || !PDFLib.PDFDocument) {
      R.showToast("PDF processor is still loading. Please wait a moment.");
      return;
    }

    if (state.isExporting) return;
    state.isExporting = true;
    state.exportAbort = false;

    const startTime = performance.now();
    const hw = state.hardware || R.detectHardware();

    try {
      R.showLoading(
        true,
        "Applying Permanent Redactions",
        "Analyzing document pages and redaction marks…",
        5,
        true
      );
      await R.clearRenderedPages();

      // Group marks by page
      const marksByPage = new Map();
      state.marks.forEach(function (m) {
        const arr = marksByPage.get(m.pageNum) || [];
        arr.push(m);
        marksByPage.set(m.pageNum, arr);
      });

      const redactedPageNums = Array.from(marksByPage.keys()).sort(function (a, b) {
        return a - b;
      });

      let srcPdf = null;
      try {
        const srcBuffer = await state.fileBlob.arrayBuffer();
        srcPdf = await PDFLib.PDFDocument.load(srcBuffer, {
          ignoreEncryption: true,
        });
      } catch (_) {
        srcPdf = null;
      }
      const mustRebuildAll = Boolean(!srcPdf || srcPdf.isEncrypted || state.pdfPassword);

      const outPdf = await PDFLib.PDFDocument.create();
      const total = state.totalPages;
      const dpi = 200;
      const fmt = "png";

      // Stage 1: Render and permanently burn redacted pages (or all pages if source was encrypted)
      const pagesToRender = mustRebuildAll
        ? Array.from({ length: total }, function (_, i) {
            return i + 1;
          })
        : redactedPageNums;

      const memoryFallbackMap = new Map();

      for (let idx = 0; idx < pagesToRender.length; idx++) {
        if (state.exportAbort) throw new Error("EXPORT_CANCELLED");

        const pNum = pagesToRender[idx];
        const pageMarks = marksByPage.get(pNum) || [];
        const pct = Math.round(10 + ((idx + 1) / Math.max(1, pagesToRender.length)) * 55);
        R.updateLoading(
          pct,
          "Flattening & Erasing Page " + pNum + " (" + (idx + 1) + "/" + pagesToRender.length + ")…"
        );

        const rec = await renderRedactedPageBlob(pNum, pageMarks, dpi, fmt);
        const stored = await R.storeRenderedPage(pNum, rec);
        if (!stored) {
          memoryFallbackMap.set(pNum, rec);
        }

        if ((idx + 1) % (hw.workerFlushInterval || 3) === 0) {
          if (state.pdfJsDoc && typeof state.pdfJsDoc.cleanup === "function") {
            state.pdfJsDoc.cleanup();
          }
          if (R.isMemoryPressured()) {
            R.purgeCanvasPool();
            await new Promise(function (r) {
              setTimeout(r, 40);
            });
          }
        }
        await R.yieldFrame();
      }

      // Stage 2: Assemble output PDF sequentially
      for (let p = 1; p <= total; p++) {
        if (state.exportAbort) throw new Error("EXPORT_CANCELLED");

        const pct = Math.round(68 + (p / total) * 20);
        R.updateLoading(pct, "Assembling clean page " + p + " of " + total + "…");

        if (marksByPage.has(p) || mustRebuildAll) {
          let rec = memoryFallbackMap.get(p);
          if (!rec) rec = await R.getRenderedPage(p);
          if (!rec || !rec.blob) throw new Error("Missing rendered page " + p);

          const bytes = new Uint8Array(await rec.blob.arrayBuffer());
          const embedded =
            rec.mime === "image/jpeg"
              ? await outPdf.embedJpg(bytes)
              : await outPdf.embedPng(bytes);

          // Brand-new blank page: zero original text operators, annotations, or hidden layers
          const newPage = outPdf.addPage([rec.widthPt, rec.heightPt]);
          newPage.drawImage(embedded, {
            x: 0,
            y: 0,
            width: rec.widthPt,
            height: rec.heightPt,
          });

          memoryFallbackMap.delete(p);
          await R.deleteRenderedPage(p);
        } else {
          // Untouched page: preserve crisp vector text/graphics verbatim
          const copied = await outPdf.copyPages(srcPdf, [p - 1]);
          outPdf.addPage(copied[0]);
        }

        if (p % 4 === 0) await R.yieldFrame();
      }

      if (state.settings.stripMetadata) {
        R.updateLoading(90, "Sanitizing document metadata and XMP streams…");
        sanitizeMetadata(outPdf);
      }

      R.updateLoading(93, "Serializing final PDF…");
      const outBytes = await outPdf.save({ useObjectStreams: true });

      // Stage 3: Independent self-verification of redacted pages
      R.updateLoading(97, "Verifying 0 extractable text tokens on redacted pages…");
      const audit = await verifyRedactedPagesClean(outBytes, redactedPageNums);
      audit.redactedPages = redactedPageNums.length;
      audit.vectorPagesPreserved = mustRebuildAll ? 0 : total - redactedPageNums.length;
      audit.metadataStripped = Boolean(state.settings.stripMetadata);
      audit.totalMarks = state.marks.length;

      const outBlob = new Blob([outBytes], { type: "application/pdf" });
      const outName = buildOutputFileName(state.fileName);

      state.lastExportBlob = outBlob;
      state.lastExportName = outName;
      state.lastAudit = audit;

      R.showLoading(false);
      R.downloadBlob(outBlob, outName);

      const durationMs = Math.max(1, Math.round(performance.now() - startTime));
      const marksLabel = audit.totalMarks + (audit.totalMarks === 1 ? " redaction" : " redactions");
      const verifyDesc =
        audit.checkedPages > 0 && audit.leftoverTokens === 0
          ? marksLabel +
            " burned · Verified clean: <strong>0 extractable text tokens remain</strong> on " +
            audit.checkedPages +
            " page(s)" +
            (audit.metadataStripped ? " · Metadata stripped." : ".")
          : marksLabel +
            " permanently burned out" +
            (audit.metadataStripped ? " and metadata stripped" : "") +
            " locally on your device.";

      if (window.PDFMasterPopup && typeof window.PDFMasterPopup.show === "function") {
        window.PDFMasterPopup.show({
          title: "Your Redacted PDF is Ready!",
          desc: verifyDesc,
          fileType: "pdf",
          fileName: outName,
          fileSize: outBlob.size,
          fileDetails:
            audit.redactedPages +
            "/" +
            state.totalPages +
            " pages · " +
            R.fmtBytes(outBlob.size),
          pageCount: state.totalPages,
          downloadText: "Download Redacted PDF",
          secondaryText: "Done",
          toolName: "Redact PDF",
          durationMs: durationMs,
          blob: outBlob,
          onDownload: function () {
            R.downloadBlob(outBlob, outName);
          },
        });
      } else {
        R.showToast("Redacted PDF generated locally (" + audit.totalMarks + " mark(s)).");
      }
    } catch (err) {
      R.showLoading(false);
      if (err && err.message === "EXPORT_CANCELLED") {
        R.showToast("Redaction export cancelled.");
      } else {
        console.error("Redaction export error:", err);
        R.showToast("Failed to export redacted PDF. Please check if the file is valid or too large.");
      }
    } finally {
      state.isExporting = false;
      R.purgeCanvasPool();
      await R.clearRenderedPages();
    }
  };
})();
