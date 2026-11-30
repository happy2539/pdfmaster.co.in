/**
 * PDFMaster - Scan PDF (Doc Scanner & Shadow Removal Studio)
 * Module: pdf-exporter.js
 * Sequential Low-RAM Client-Side PDF Synthesis using pdf-lib:
 *  - Perspective warp + shadow removal + tone filter per page sequentially
 *  - Immediately discards temporary full-res canvases to keep memory bounded
 *  - Supports Auto Fit, A4, US Letter, Legal, Portrait/Landscape/Auto, Margins, & Quality Presets
 *  - Also supports single-page refined PNG/JPG download and multi-page ZIP download
 */
(function () {
  "use strict";

  window.PDFScan = window.PDFScan || {};
  const PDFScan = window.PDFScan;
  const CONSTANTS = PDFScan.CONSTANTS;
  const state = PDFScan.state;
  const DOM = PDFScan.DOM;

  // Standard PDF page sizes in points (1 inch = 72 pt, 1 mm = 72 / 25.4 pt)
  const MM_TO_PT = 72 / 25.4;
  const PAGE_DIMS_PT = {
    a4: { w: 210 * MM_TO_PT, h: 297 * MM_TO_PT },
    letter: { w: 8.5 * 72, h: 11 * 72 },
    legal: { w: 8.5 * 72, h: 14 * 72 },
  };

  function resolvePdfPageBox(imgW, imgH, pageSize, orientation) {
    const isImgLandscape = imgW > imgH;
    const effOrient =
      orientation === "auto" ? (isImgLandscape ? "landscape" : "portrait") : orientation;

    if (pageSize === "auto") {
      // Scale comfortably around A4 width (595.28 pt) while keeping exact scanned aspect ratio
      const baseShort = 595.28;
      const ratio = imgW / Math.max(1, imgH);
      let w, h;
      if (ratio >= 1) {
        h = baseShort;
        w = baseShort * ratio;
      } else {
        w = baseShort;
        h = baseShort / ratio;
      }
      return { pageW: w, pageH: h };
    }

    const base = PAGE_DIMS_PT[pageSize] || PAGE_DIMS_PT.a4;
    if (effOrient === "landscape") {
      return { pageW: Math.max(base.w, base.h), pageH: Math.min(base.w, base.h) };
    }
    return { pageW: Math.min(base.w, base.h), pageH: Math.max(base.w, base.h) };
  }

  function showProgress(active, title = "Creating Scanned PDF", sub = "", pct = 0) {
    if (!DOM.loadingModalOverlay) return;
    DOM.loadingModalOverlay.classList.toggle("active", Boolean(active));
    if (DOM.loadingModalTitle) DOM.loadingModalTitle.textContent = title;
    if (DOM.loadingModalSub) DOM.loadingModalSub.textContent = sub;
    if (DOM.progressFill) DOM.progressFill.style.width = `${Math.max(0, Math.min(100, pct))}%`;
    if (DOM.loadingPct) DOM.loadingPct.textContent = `${Math.round(pct)}%`;
  }

  async function renderPageForExport(page, maxDim) {
    const { decodeBlobToCanvas, warpPerspective, enhanceScannedCanvas } = PDFScan.imageProcessor;
    const { canvas: srcCanvas } = await decodeBlobToCanvas(page.rawBlob, page.rotation || 0, maxDim);
    let warped = null;
    let enhanced = null;
    try {
      warped = warpPerspective(srcCanvas, page.quad, maxDim);
      PDFScan.releaseCanvas(srcCanvas);
      enhanced = enhanceScannedCanvas(warped, page.filter, page.adjustments);
      PDFScan.releaseCanvas(warped);
      return enhanced;
    } catch (err) {
      PDFScan.releaseCanvas(srcCanvas);
      PDFScan.releaseCanvas(warped);
      PDFScan.releaseCanvas(enhanced);
      throw err;
    }
  }

  function canvasToBytes(canvas, mime, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        async (blob) => {
          if (!blob) {
            reject(new Error("Failed to encode page canvas."));
            return;
          }
          try {
            const buf = await blob.arrayBuffer();
            resolve(new Uint8Array(buf));
          } catch (e) {
            reject(e);
          }
        },
        mime,
        quality,
      );
    });
  }

  async function exportToPdf() {
    if (!state.pages.length || state.isExporting) return;
    if (!window.PDFLib || !window.PDFLib.PDFDocument) {
      PDFScan.storage.showToast("PDF engine is still loading, please retry in a moment.", "warning");
      return;
    }

    state.isExporting = true;
    const startTime = performance.now();
    if (DOM.exportPdfBtn) DOM.exportPdfBtn.disabled = true;

    const opts = state.exportOptions;
    const preset =
      CONSTANTS.EXPORT_QUALITY_PRESETS[opts.quality] || CONSTANTS.EXPORT_QUALITY_PRESETS.balanced;
    const cleanName = (opts.fileName || "Scanned_Document").trim().replace(/\.pdf$/i, "") || "Scanned_Document";
    const finalFileName = `${cleanName}.pdf`;

    showProgress(true, "Refining & Building Scan PDF", `Preparing ${state.pages.length} page(s)…`, 5);

    try {
      const pdfDoc = await window.PDFLib.PDFDocument.create();
      pdfDoc.setTitle(cleanName);
      pdfDoc.setCreator("PDFMaster Scan PDF");
      pdfDoc.setProducer("PDFMaster Client-Side Scanner Engine");

      const total = state.pages.length;

      for (let i = 0; i < total; i++) {
        const page = state.pages[i];
        const basePct = 8 + Math.round((i / total) * 82);
        showProgress(
          true,
          "Refining & Building Scan PDF",
          `Perspective-correcting & cleaning shadows on page ${i + 1} of ${total}…`,
          basePct,
        );
        // Yield frame so progress UI repaints smoothly
        await new Promise((r) => setTimeout(r, 15));

        const refinedCanvas = await renderPageForExport(page, preset.maxDim);
        const imgW = refinedCanvas.width;
        const imgH = refinedCanvas.height;

        let embeddedImg;
        if (page.filter === "bw" && opts.quality === "high") {
          const pngBytes = await canvasToBytes(refinedCanvas, "image/png", 1.0);
          embeddedImg = await pdfDoc.embedPng(pngBytes);
        } else {
          const jpgBytes = await canvasToBytes(refinedCanvas, "image/jpeg", preset.jpegQuality);
          embeddedImg = await pdfDoc.embedJpg(jpgBytes);
        }
        PDFScan.releaseCanvas(refinedCanvas);

        const { pageW, pageH } = resolvePdfPageBox(imgW, imgH, opts.pageSize, opts.orientation);
        const pdfPage = pdfDoc.addPage([pageW, pageH]);

        // White paper background
        pdfPage.drawRectangle({
          x: 0,
          y: 0,
          width: pageW,
          height: pageH,
          color: window.PDFLib.rgb(1, 1, 1),
        });

        const marginPt = opts.pageSize === "auto" || opts.margin === "none" ? 0 : 18;
        const availW = Math.max(20, pageW - marginPt * 2);
        const availH = Math.max(20, pageH - marginPt * 2);
        const imgRatio = imgW / Math.max(1, imgH);
        const boxRatio = availW / availH;

        let drawW, drawH;
        if (imgRatio > boxRatio) {
          drawW = availW;
          drawH = availW / imgRatio;
        } else {
          drawH = availH;
          drawW = availH * imgRatio;
        }
        const drawX = (pageW - drawW) * 0.5;
        const drawY = (pageH - drawH) * 0.5;

        pdfPage.drawImage(embeddedImg, {
          x: drawX,
          y: drawY,
          width: drawW,
          height: drawH,
        });
      }

      showProgress(true, "Finalizing Scan PDF", "Writing document bytes…", 94);
      const pdfBytes = await pdfDoc.save();
      const pdfBlob = new Blob([pdfBytes], { type: "application/pdf" });

      if (state.lastPdfUrl) {
        try {
          URL.revokeObjectURL(state.lastPdfUrl);
        } catch (_) {}
      }
      state.lastPdfBlob = pdfBlob;
      state.lastPdfUrl = URL.createObjectURL(pdfBlob);
      state.lastPdfFileName = finalFileName;
      state.isConversionComplete = true;
      state.lastConversionDurationMs = Math.max(1, Math.round(performance.now() - startTime));

      showProgress(true, "Scan PDF Ready!", "Complete", 100);
      await new Promise((r) => setTimeout(r, 180));
      showProgress(false);

      await PDFScan.storage.markConversionCompleteInDB();

      if (DOM.directDownloadBar) DOM.directDownloadBar.style.display = "flex";
      if (DOM.exportPdfBtnText) DOM.exportPdfBtnText.textContent = "Rebuild & Save PDF";

      if (window.PDFMasterPopup && typeof window.PDFMasterPopup.show === "function") {
        window.PDFMasterPopup.show({
          blob: pdfBlob,
          pdfUrl: state.lastPdfUrl,
          fileName: finalFileName,
          fileExtension: "PDF",
          pageCount: total,
          photoCount: total,
          durationMs: state.lastConversionDurationMs,
          toolName: "Scan PDF",
          verb: "Scanned",
          settings: {
            pageSize: opts.pageSize,
            orientation: opts.orientation,
            quality: opts.quality,
            filter: state.pages[0]?.filter || "magic",
          },
        });
      } else {
        triggerBlobDownload(pdfBlob, finalFileName);
      }

      PDFScan.storage.showToast(`Scanned PDF ready (${total} page${total > 1 ? "s" : ""})!`, "success");
    } catch (err) {
      console.error("[PDFScan] PDF export failed:", err);
      showProgress(false);
      PDFScan.storage.showToast("Failed to generate PDF: " + (err.message || "Unknown error"), "error");
    } finally {
      state.isExporting = false;
      if (DOM.exportPdfBtn) DOM.exportPdfBtn.disabled = false;
    }
  }

  function triggerBlobDownload(blob, fileName) {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  async function exportCurrentPageImage() {
    const page = PDFScan.getActivePage();
    if (!page || state.isExporting) return;
    state.isExporting = true;
    showProgress(true, "Exporting Refined Scan Image", "Applying perspective & shadow clean…", 45);
    try {
      const preset =
        CONSTANTS.EXPORT_QUALITY_PRESETS[state.exportOptions.quality] ||
        CONSTANTS.EXPORT_QUALITY_PRESETS.balanced;
      const canvas = await renderPageForExport(page, preset.maxDim);
      const isBw = page.filter === "bw";
      const mime = isBw ? "image/png" : "image/jpeg";
      const ext = isBw ? "png" : "jpg";
      const blob = await new Promise((res) => canvas.toBlob(res, mime, preset.jpegQuality));
      PDFScan.releaseCanvas(canvas);
      showProgress(false);
      if (blob) {
        const idx = state.pages.findIndex((p) => p.id === page.id) + 1;
        const base = (state.exportOptions.fileName || "Scanned_Page").replace(/\.pdf$/i, "");
        triggerBlobDownload(blob, `${base}_page_${idx}.${ext}`);
        PDFScan.storage.showToast(`Downloaded refined page #${idx} as ${ext.toUpperCase()}`, "success");
      }
    } catch (err) {
      showProgress(false);
      PDFScan.storage.showToast("Failed to export image.", "error");
    } finally {
      state.isExporting = false;
    }
  }

  async function exportAllImagesZip() {
    if (!state.pages.length || state.isExporting) return;
    if (!window.JSZip) {
      PDFScan.storage.showToast("ZIP library is still loading.", "warning");
      return;
    }
    state.isExporting = true;
    const startTime = performance.now();
    const preset =
      CONSTANTS.EXPORT_QUALITY_PRESETS[state.exportOptions.quality] ||
      CONSTANTS.EXPORT_QUALITY_PRESETS.balanced;
    showProgress(true, "Creating Scan Images Archive", "Processing pages…", 5);
    try {
      const zip = new window.JSZip();
      const base = (state.exportOptions.fileName || "Scanned_Document").replace(/\.pdf$/i, "");
      for (let i = 0; i < state.pages.length; i++) {
        const page = state.pages[i];
        showProgress(
          true,
          "Creating Scan Images Archive",
          `Enhancing page ${i + 1} of ${state.pages.length}…`,
          10 + Math.round((i / state.pages.length) * 80),
        );
        await new Promise((r) => setTimeout(r, 15));
        const canvas = await renderPageForExport(page, preset.maxDim);
        const bytes = await canvasToBytes(canvas, "image/jpeg", preset.jpegQuality);
        PDFScan.releaseCanvas(canvas);
        zip.file(`${base}_page_${String(i + 1).padStart(2, "0")}.jpg`, bytes);
      }
      showProgress(true, "Compressing ZIP Archive", "Finalizing…", 94);
      const zipBlob = await zip.generateAsync({ type: "blob" });
      showProgress(false);
      triggerBlobDownload(zipBlob, `${base}_scans.zip`);
      if (window.PDFMasterTracker && window.PDFMasterTracker.trackConversion) {
        window.PDFMasterTracker.trackConversion({
          tool: "Scan PDF",
          fileExtension: "ZIP",
          fileSize: zipBlob.size,
          pageCount: state.pages.length,
          photoCount: state.pages.length,
          durationMs: Math.round(performance.now() - startTime),
        });
      }
      PDFScan.storage.showToast(`Downloaded ${state.pages.length} refined scan(s) in ZIP`, "success");
    } catch (err) {
      showProgress(false);
      PDFScan.storage.showToast("Failed to build ZIP archive.", "error");
    } finally {
      state.isExporting = false;
    }
  }

  PDFScan.exporter = {
    exportToPdf,
    exportCurrentPageImage,
    exportAllImagesZip,
    triggerBlobDownload,
  };
})();
