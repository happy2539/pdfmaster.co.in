/**
 * PDFMaster - Scan PDF (Doc Scanner & Shadow Removal Studio)
 * Module: image-processor.js
 * High-precision Perspective Homography Dewarping, Multi-Scale Shadow & Cast Removal,
 * Integral-Image Soft B&W Document Binarization, and Memory-Safe Image Decoding.
 */
(function () {
  "use strict";

  window.PDFScan = window.PDFScan || {};
  const PDFScan = window.PDFScan;
  const CONSTANTS = PDFScan.CONSTANTS;
  const illumCache = new WeakMap();

  /**
   * Load an image Blob/File honoring EXIF orientation, apply user rotation,
   * and render onto a bounded HTMLCanvasElement.
   */
  async function decodeBlobToCanvas(blob, rotation = 0, maxDim = CONSTANTS.MAX_INGEST_DIM) {
    let bitmap = null;
    let objUrl = null;
    let srcW = 0;
    let srcH = 0;
    let sourceEl = null;

    try {
      if (typeof createImageBitmap === "function") {
        try {
          bitmap = await createImageBitmap(blob, { imageOrientation: "from-image" });
          srcW = bitmap.width;
          srcH = bitmap.height;
          sourceEl = bitmap;
        } catch (_) {
          bitmap = null;
        }
      }

      if (!sourceEl) {
        objUrl = URL.createObjectURL(blob);
        const img = new Image();
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = () => reject(new Error("Could not decode image file."));
          img.src = objUrl;
        });
        srcW = img.naturalWidth || img.width;
        srcH = img.naturalHeight || img.height;
        sourceEl = img;
      }

      if (!srcW || !srcH) {
        throw new Error("Image has invalid dimensions.");
      }

      const scale = maxDim ? Math.min(1, maxDim / Math.max(srcW, srcH)) : 1;
      const drawW = Math.max(1, Math.round(srcW * scale));
      const drawH = Math.max(1, Math.round(srcH * scale));

      const rot = ((rotation % 360) + 360) % 360;
      const outW = rot === 90 || rot === 270 ? drawH : drawW;
      const outH = rot === 90 || rot === 270 ? drawW : drawH;

      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";

      ctx.save();
      ctx.translate(outW / 2, outH / 2);
      if (rot !== 0) {
        ctx.rotate((rot * Math.PI) / 180);
      }
      ctx.drawImage(sourceEl, -drawW / 2, -drawH / 2, drawW, drawH);
      ctx.restore();

      return { canvas, uprightWidth: drawW, uprightHeight: drawH };
    } finally {
      if (bitmap && typeof bitmap.close === "function") {
        try {
          bitmap.close();
        } catch (_) {}
      }
      if (objUrl) {
        URL.revokeObjectURL(objUrl);
      }
    }
  }

  /**
   * Normalize huge camera uploads (> MAX_INGEST_DIM) to prevent mobile tab OOM.
   * Preserves smaller files untouched.
   */
  async function ingestImageFile(file) {
    const { canvas, uprightWidth, uprightHeight } = await decodeBlobToCanvas(
      file,
      0,
      CONSTANTS.MAX_INGEST_DIM,
    );

    const needsCompress =
      file.size > 4.5 * 1024 * 1024 ||
      Math.max(uprightWidth, uprightHeight) > CONSTANTS.MAX_INGEST_DIM;

    let storedBlob = file;
    let mimeType = file.type || "image/jpeg";

    if (needsCompress) {
      storedBlob = await new Promise((resolve) => {
        canvas.toBlob(
          (b) => resolve(b || file),
          "image/jpeg",
          0.92,
        );
      });
      mimeType = storedBlob.type || "image/jpeg";
    }

    return {
      canvas,
      rawBlob: storedBlob,
      width: canvas.width,
      height: canvas.height,
      mimeType,
    };
  }

  /**
   * Rotate a normalized quad { tl, tr, br, bl } by deltaDeg (+90 or -90).
   */
  function rotateNormalizedQuad(quad, deltaDeg) {
    const step = ((deltaDeg % 360) + 360) % 360;
    if (step === 0) return PDFScan.cloneQuad(quad);
    if (step === 90) {
      // Clockwise 90°: (x, y) -> (1 - y, x); old bl becomes tl
      const rotPt = (p) => ({ x: 1 - p.y, y: p.x });
      return {
        tl: rotPt(quad.bl),
        tr: rotPt(quad.tl),
        br: rotPt(quad.tr),
        bl: rotPt(quad.br),
      };
    }
    if (step === 270) {
      // Counter-clockwise 90°: (x, y) -> (y, 1 - x); old tr becomes tl
      const rotPt = (p) => ({ x: p.y, y: 1 - p.x });
      return {
        tl: rotPt(quad.tr),
        tr: rotPt(quad.br),
        br: rotPt(quad.bl),
        bl: rotPt(quad.tl),
      };
    }
    // 180°
    const rotPt = (p) => ({ x: 1 - p.x, y: 1 - p.y });
    return {
      tl: rotPt(quad.br),
      tr: rotPt(quad.bl),
      br: rotPt(quad.tl),
      bl: rotPt(quad.tr),
    };
  }

  /**
   * Perspective Warp (Heckbert Unit-Square-to-Quad Projective Homography + Bilinear Interpolation)
   */
  function warpPerspective(sourceCanvas, normQuad, maxDim = CONSTANTS.PREVIEW_MAX_DIM) {
    const srcW = sourceCanvas.width;
    const srcH = sourceCanvas.height;

    // Fast GPU/2D-canvas shortcut when quad is an axis-aligned rectangle (e.g., Full Image or rectangular crop)
    const rectEps = 1e-3;
    if (
      Math.abs(normQuad.tl.y - normQuad.tr.y) < rectEps &&
      Math.abs(normQuad.bl.y - normQuad.br.y) < rectEps &&
      Math.abs(normQuad.tl.x - normQuad.bl.x) < rectEps &&
      Math.abs(normQuad.tr.x - normQuad.br.x) < rectEps &&
      normQuad.tr.x > normQuad.tl.x + rectEps &&
      normQuad.bl.y > normQuad.tl.y + rectEps
    ) {
      const rx0 = Math.max(0, Math.min(srcW - 1, Math.min(normQuad.tl.x, normQuad.bl.x) * srcW));
      const ry0 = Math.max(0, Math.min(srcH - 1, Math.min(normQuad.tl.y, normQuad.tr.y) * srcH));
      const rx1 = Math.max(rx0 + 1, Math.min(srcW, Math.max(normQuad.tr.x, normQuad.br.x) * srcW));
      const ry1 = Math.max(ry0 + 1, Math.min(srcH, Math.max(normQuad.bl.y, normQuad.br.y) * srcH));
      const cropW = rx1 - rx0;
      const cropH = ry1 - ry0;
      let rW = Math.max(48, Math.round(cropW));
      let rH = Math.max(48, Math.round(cropH));
      if (maxDim && Math.max(rW, rH) > maxDim) {
        const s = maxDim / Math.max(rW, rH);
        rW = Math.max(48, Math.round(rW * s));
        rH = Math.max(48, Math.round(rH * s));
      }
      const rectCanvas = document.createElement("canvas");
      rectCanvas.width = rW;
      rectCanvas.height = rH;
      const rectCtx = rectCanvas.getContext("2d", { willReadFrequently: true });
      rectCtx.imageSmoothingEnabled = true;
      rectCtx.imageSmoothingQuality = "high";
      rectCtx.drawImage(sourceCanvas, rx0, ry0, cropW, cropH, 0, 0, rW, rH);
      return rectCanvas;
    }

    const p0 = { x: normQuad.tl.x * srcW, y: normQuad.tl.y * srcH };
    const p1 = { x: normQuad.tr.x * srcW, y: normQuad.tr.y * srcH };
    const p2 = { x: normQuad.br.x * srcW, y: normQuad.br.y * srcH };
    const p3 = { x: normQuad.bl.x * srcW, y: normQuad.bl.y * srcH };

    const wTop = Math.sqrt((p1.x - p0.x) * (p1.x - p0.x) + (p1.y - p0.y) * (p1.y - p0.y));
    const wBot = Math.sqrt((p2.x - p3.x) * (p2.x - p3.x) + (p2.y - p3.y) * (p2.y - p3.y));
    const hLeft = Math.sqrt((p3.x - p0.x) * (p3.x - p0.x) + (p3.y - p0.y) * (p3.y - p0.y));
    const hRight = Math.sqrt((p2.x - p1.x) * (p2.x - p1.x) + (p2.y - p1.y) * (p2.y - p1.y));

    let outW = Math.max(48, Math.round(Math.max(wTop, wBot)));
    let outH = Math.max(48, Math.round(Math.max(hLeft, hRight)));

    if (maxDim && Math.max(outW, outH) > maxDim) {
      const s = maxDim / Math.max(outW, outH);
      outW = Math.max(48, Math.round(outW * s));
      outH = Math.max(48, Math.round(outH * s));
    }

    // Mipmap pre-downscale if shrinking significantly (>1.75x) to keep fine text crisp
    let workSrc = sourceCanvas;
    let tempMip = null;
    const isInteractiveScale = Boolean(maxDim && maxDim <= 1000);
    const avgRatio = Math.min(wTop / outW, hLeft / outH);
    if (avgRatio > 1.75) {
      const oversample = isInteractiveScale ? 1.15 : 1.4;
      const mipScale = Math.min(1, (outW * oversample) / Math.max(1, Math.max(wTop, wBot)));
      if (mipScale < 0.85) {
        tempMip = document.createElement("canvas");
        tempMip.width = Math.max(32, Math.round(srcW * mipScale));
        tempMip.height = Math.max(32, Math.round(srcH * mipScale));
        const mCtx = tempMip.getContext("2d", { willReadFrequently: true });
        mCtx.imageSmoothingEnabled = true;
        // High Lanczos/bicubic smoothing is critical for PDF export (>1000px), whereas bilinear ("low") is ~5x faster for screen previews/thumbs
        mCtx.imageSmoothingQuality = isInteractiveScale ? "low" : "high";
        mCtx.drawImage(sourceCanvas, 0, 0, tempMip.width, tempMip.height);
        workSrc = tempMip;
      }
    }

    const wSrcW = workSrc.width;
    const wSrcH = workSrc.height;
    const sCtx = workSrc.getContext("2d", { willReadFrequently: true });
    const srcData = sCtx.getImageData(0, 0, wSrcW, wSrcH).data;

    if (tempMip) {
      tempMip.width = 0;
      tempMip.height = 0;
    }

    // Quad vertices in workSrc pixel coordinates
    const x0 = normQuad.tl.x * (wSrcW - 1);
    const y0 = normQuad.tl.y * (wSrcH - 1);
    const x1 = normQuad.tr.x * (wSrcW - 1);
    const y1 = normQuad.tr.y * (wSrcH - 1);
    const x2 = normQuad.br.x * (wSrcW - 1);
    const y2 = normQuad.br.y * (wSrcH - 1);
    const x3 = normQuad.bl.x * (wSrcW - 1);
    const y3 = normQuad.bl.y * (wSrcH - 1);

    // Closed-form projective homography mapping (u, v) in [0,1]^2 -> (sx, sy)
    const dx1 = x1 - x2;
    const dx2 = x3 - x2;
    const sxSum = x0 - x1 + x2 - x3;
    const dy1 = y1 - y2;
    const dy2 = y3 - y2;
    const sySum = y0 - y1 + y2 - y3;

    let a, b, c, d, e, f, g, h;
    const denom = dx1 * dy2 - dx2 * dy1;

    if (Math.abs(denom) < 1e-6 || (Math.abs(sxSum) < 1e-4 && Math.abs(sySum) < 1e-4)) {
      // Affine fallback
      a = x1 - x0;
      b = x3 - x0;
      c = x0;
      d = y1 - y0;
      e = y3 - y0;
      f = y0;
      g = 0;
      h = 0;
    } else {
      g = (sxSum * dy2 - sySum * dx2) / denom;
      h = (dx1 * sySum - dy1 * sxSum) / denom;
      a = x1 - x0 + g * x1;
      b = x3 - x0 + h * x3;
      c = x0;
      d = y1 - y0 + g * y1;
      e = y3 - y0 + h * y3;
      f = y0;
    }

    const outCanvas = document.createElement("canvas");
    outCanvas.width = outW;
    outCanvas.height = outH;
    const outCtx = outCanvas.getContext("2d", { willReadFrequently: true });
    const outImg = outCtx.createImageData(outW, outH);
    const dst = outImg.data;

    const maxSx = wSrcW - 1;
    const maxSy = wSrcH - 1;
    const wSrcW4 = wSrcW * 4;
    const invW = 1 / outW;
    const invH = 1 / outH;

    for (let y = 0; y < outH; y++) {
      const v = (y + 0.5) * invH;
      const bv_c = b * v + c;
      const ev_f = e * v + f;
      const hv_1 = h * v + 1.0;
      let dstIdx = y * outW * 4;

      for (let x = 0; x < outW; x++) {
        const u = (x + 0.5) * invW;
        const wFactor = g * u + hv_1;
        const invWFactor = wFactor !== 0 ? 1.0 / wFactor : 1.0;
        let sx = (a * u + bv_c) * invWFactor;
        let sy = (d * u + ev_f) * invWFactor;

        if (sx < 0) sx = 0;
        else if (sx > maxSx) sx = maxSx;
        if (sy < 0) sy = 0;
        else if (sy > maxSy) sy = maxSy;

        const ix = sx | 0;
        const iy = sy | 0;
        const ix4 = ix * 4;
        const ix1_4 = (ix < maxSx ? ix + 1 : maxSx) * 4;
        const row0 = iy * wSrcW4;
        const row1 = (iy < maxSy ? iy + 1 : maxSy) * wSrcW4;

        const fx = sx - ix;
        const fy = sy - iy;
        const invFx = 1 - fx;
        const invFy = 1 - fy;
        const w00 = invFx * invFy;
        const w10 = fx * invFy;
        const w01 = invFx * fy;
        const w11 = fx * fy;

        const p00 = row0 + ix4;
        const p10 = row0 + ix1_4;
        const p01 = row1 + ix4;
        const p11 = row1 + ix1_4;

        dst[dstIdx] =
          (srcData[p00] * w00 +
            srcData[p10] * w10 +
            srcData[p01] * w01 +
            srcData[p11] * w11 +
            0.5) |
          0;
        dst[dstIdx + 1] =
          (srcData[p00 + 1] * w00 +
            srcData[p10 + 1] * w10 +
            srcData[p01 + 1] * w01 +
            srcData[p11 + 1] * w11 +
            0.5) |
          0;
        dst[dstIdx + 2] =
          (srcData[p00 + 2] * w00 +
            srcData[p10 + 2] * w10 +
            srcData[p01 + 2] * w01 +
            srcData[p11 + 2] * w11 +
            0.5) |
          0;
        dst[dstIdx + 3] = 255;
        dstIdx += 4;
      }
    }

    outCtx.putImageData(outImg, 0, 0);
    return outCanvas;
  }

  /**
   * Fast separable box blur on Uint8Array.
   */
  function boxBlurUint8(src, w, h, radius) {
    const tmp = new Float32Array(w * h);
    const out = new Uint8Array(w * h);
    const invSpan = 1 / (2 * radius + 1);

    // Horizontal
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let sum = 0;
      for (let k = -radius; k <= radius; k++) {
        const cx = Math.max(0, Math.min(w - 1, k));
        sum += src[row + cx];
      }
      for (let x = 0; x < w; x++) {
        tmp[row + x] = sum * invSpan;
        const addX = Math.min(w - 1, x + radius + 1);
        const remX = Math.max(0, x - radius);
        sum += src[row + addX] - src[row + remX];
      }
    }

    // Vertical
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) {
        const cy = Math.max(0, Math.min(h - 1, k));
        sum += tmp[cy * w + x];
      }
      for (let y = 0; y < h; y++) {
        out[y * w + x] = Math.min(255, Math.max(0, Math.round(sum * invSpan)));
        const addY = Math.min(h - 1, y + radius + 1);
        const remY = Math.max(0, y - radius);
        sum += tmp[addY * w + x] - tmp[remY * w + x];
      }
    }
    return out;
  }

  /**
   * Estimate smooth per-channel background illumination map L_R, L_G, L_B
   * using dual-scale morphological dilation + box smoothing.
   */
  function estimateIlluminationMap(warpedCanvas) {
    const cached = illumCache.get(warpedCanvas);
    if (cached) return cached;

    const morph1DPass = PDFScan.edgeDetector.morph1DPass;
    const maxIllum = 360;
    const scale = Math.min(1, maxIllum / Math.max(warpedCanvas.width, warpedCanvas.height));
    const iw = Math.max(24, Math.round(warpedCanvas.width * scale));
    const ih = Math.max(24, Math.round(warpedCanvas.height * scale));

    const c = document.createElement("canvas");
    c.width = iw;
    c.height = ih;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(warpedCanvas, 0, 0, iw, ih);
    const data = ctx.getImageData(0, 0, iw, ih).data;
    c.width = 0;
    c.height = 0;

    const n = iw * ih;
    const chR = new Uint8Array(n);
    const chG = new Uint8Array(n);
    const chB = new Uint8Array(n);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      chR[i] = data[p];
      chG[i] = data[p + 1];
      chB[i] = data[p + 2];
    }

    const rLocal = Math.max(6, Math.round(Math.min(iw, ih) * 0.036));
    const rWide = Math.max(18, Math.round(Math.min(iw, ih) * 0.14));
    const blurR = 3;
    const tmp = new Uint8Array(n);
    const localMax = new Uint8Array(n);
    const wideMax = new Uint8Array(n);
    const morphIdxQ = new Int32Array(Math.max(iw, ih) + 2);

    const processChannel = (ch) => {
      morph1DPass(ch, tmp, iw, ih, rLocal, true, true, morphIdxQ);
      morph1DPass(tmp, localMax, iw, ih, rLocal, true, false, morphIdxQ);

      morph1DPass(ch, tmp, iw, ih, rWide, true, true, morphIdxQ);
      morph1DPass(tmp, wideMax, iw, ih, rWide, true, false, morphIdxQ);

      const smoothLocal = boxBlurUint8(localMax, iw, ih, blurR);
      const smoothWide = boxBlurUint8(wideMax, iw, ih, blurR + 2);

      // Blend gently toward wide envelope only when a dark solid photo/banner causes localMax to dip sharply
      const eff = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const l = smoothLocal[i];
        const wv = smoothWide[i];
        let val = l;
        if (l < wv * 0.56) {
          val = l * 0.65 + wv * 0.35;
        }
        eff[i] = val < 38 ? 38 : Math.round(val);
      }
      return eff;
    };

    const result = {
      iw,
      ih,
      lR: processChannel(chR),
      lG: processChannel(chG),
      lB: processChannel(chB),
    };
    illumCache.set(warpedCanvas, result);
    return result;
  }

  function buildBrightnessContrastLUT(brightness, contrast) {
    const lut = new Uint8Array(256);
    const bOffset = brightness * 1.4;
    const cFactor = (259 * (contrast * 2.2 + 255)) / (255 * (259 - contrast * 2.2));
    for (let i = 0; i < 256; i++) {
      const v = cFactor * (i + bOffset - 128) + 128;
      lut[i] = v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
    }
    return lut;
  }

  function applyUnsharpMask(data, w, h, amount) {
    if (amount <= 0 || w < 3 || h < 3) return;
    const copy = new Uint8ClampedArray(data);
    const k = (amount / 100) * 0.52;
    const rowStride = w * 4;

    for (let y = 1; y < h - 1; y++) {
      let idx = y * rowStride + 4;
      let upIdx = idx - rowStride;
      let dnIdx = idx + rowStride;
      for (let x = 1; x < w - 1; x++) {
        const cR = copy[idx];
        const cG = copy[idx + 1];
        const cB = copy[idx + 2];

        const avgR = (copy[upIdx] + copy[dnIdx] + copy[idx - 4] + copy[idx + 4]) * 0.25;
        const avgG = (copy[upIdx + 1] + copy[dnIdx + 1] + copy[idx - 3] + copy[idx + 5]) * 0.25;
        const avgB = (copy[upIdx + 2] + copy[dnIdx + 2] + copy[idx - 2] + copy[idx + 6]) * 0.25;

        const sR = cR + (cR - avgR) * k;
        const sG = cG + (cG - avgG) * k;
        const sB = cB + (cB - avgB) * k;

        data[idx] = sR < 0 ? 0 : sR > 255 ? 255 : sR | 0;
        data[idx + 1] = sG < 0 ? 0 : sG > 255 ? 255 : sG | 0;
        data[idx + 2] = sB < 0 ? 0 : sB > 255 ? 255 : sB | 0;

        idx += 4;
        upIdx += 4;
        dnIdx += 4;
      }
    }
  }

  /**
   * Apply Doc Scanner Enhancement (Shadow Removal + White Paper Normalization + Mode Filter + Sharpness)
   */
  function enhanceScannedCanvas(warpedCanvas, filter = "magic", adjustments = CONSTANTS.DEFAULT_ADJUSTMENTS) {
    const w = warpedCanvas.width;
    const h = warpedCanvas.height;
    const outCanvas = document.createElement("canvas");
    outCanvas.width = w;
    outCanvas.height = h;
    const outCtx = outCanvas.getContext("2d", { willReadFrequently: true });
    outCtx.drawImage(warpedCanvas, 0, 0);

    const shadowStrength = Math.max(0, Math.min(100, adjustments.shadowRemoval ?? 88)) / 100;
    const brightness = adjustments.brightness ?? 0;
    const contrast = adjustments.contrast ?? 0;
    const sharpness = adjustments.sharpness ?? 0;

    if (filter === "original" && brightness === 0 && contrast === 0 && sharpness === 0) {
      return outCanvas;
    }

    const imgData = outCtx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const n = w * h;

    // 1. Shadow & Illumination Normalization (for magic, crisp, grayscale, bw)
    if (filter !== "original") {
      const illum = shadowStrength > 0 ? estimateIlluminationMap(warpedCanvas) : null;
      const iw = illum ? illum.iw : 0;
      const ih = illum ? illum.ih : 0;
      const lR = illum ? illum.lR : null;
      const lG = illum ? illum.lG : null;
      const lB = illum ? illum.lB : null;
      const sxScale = illum ? (iw - 1) / Math.max(1, w - 1) : 0;
      const syScale = illum ? (ih - 1) / Math.max(1, h - 1) : 0;

      const normLuma = filter === "bw" ? new Float32Array(n) : null;

      for (let y = 0; y < h; y++) {
        const iyF = illum ? y * syScale : 0;
        const iy0 = iyF | 0;
        const iy1 = illum && iy0 < ih - 1 ? iy0 + 1 : ih - 1;
        const fy = iyF - iy0;
        const invFy = 1 - fy;
        const row0 = iy0 * iw;
        const row1 = iy1 * iw;
        const rowOff = y * w;

        for (let x = 0; x < w; x++) {
          const p = (rowOff + x) * 4;
          const r0 = d[p];
          const g0 = d[p + 1];
          const b0 = d[p + 2];

          let nr = r0;
          let ng = g0;
          let nb = b0;

          if (illum) {
            const ixF = x * sxScale;
            const ix0 = ixF | 0;
            const ix1 = ix0 < iw - 1 ? ix0 + 1 : iw - 1;
            const fx = ixF - ix0;
            const invFx = 1 - fx;

            const w00 = invFx * invFy;
            const w10 = fx * invFy;
            const w01 = invFx * fy;
            const w11 = fx * fy;

            const q00 = row0 + ix0;
            const q10 = row0 + ix1;
            const q01 = row1 + ix0;
            const q11 = row1 + ix1;

            const bgR = lR[q00] * w00 + lR[q10] * w10 + lR[q01] * w01 + lR[q11] * w11;
            const bgG = lG[q00] * w00 + lG[q10] * w10 + lG[q01] * w01 + lG[q11] * w11;
            const bgB = lB[q00] * w00 + lB[q10] * w10 + lB[q01] * w01 + lB[q11] * w11;

            // Background division (lifts shadows and neutralizes yellow/blue paper casts)
            const divR = Math.min(255, (r0 / bgR) * 255);
            const divG = Math.min(255, (g0 / bgG) * 255);
            const divB = Math.min(255, (b0 / bgB) * 255);

            nr = r0 + (divR - r0) * shadowStrength;
            ng = g0 + (divG - g0) * shadowStrength;
            nb = b0 + (divB - b0) * shadowStrength;
          }

          const luma = 0.299 * nr + 0.587 * ng + 0.114 * nb;

          if (filter === "bw") {
            normLuma[rowOff + x] = luma;
            continue;
          }

          if (filter === "grayscale") {
            // Smooth white paper shoulder + dark ink depth
            let gVal = luma;
            if (gVal >= 216) {
              gVal = 255;
            } else if (gVal > 186) {
              const t = (gVal - 186) / 30;
              const s = t * t * (3 - 2 * t);
              gVal = gVal + (255 - gVal) * s;
            } else if (gVal < 135) {
              gVal = Math.max(0, (gVal - 12) * 1.06);
            }
            const gv = Math.min(255, Math.max(0, gVal | 0));
            d[p] = gv;
            d[p + 1] = gv;
            d[p + 2] = gv;
          } else {
            // "magic" or "crisp" color document scan
            const maxC = Math.max(nr, ng, nb);
            const minC = Math.min(nr, ng, nb);
            const chroma = maxC - minC;

            const shoulderLow = filter === "crisp" ? 182 : 196;
            const shoulderHigh = filter === "crisp" ? 216 : 226;

            // Smooth paper whitening where pixel is bright and neutral (low saturation)
            if (luma > shoulderLow && chroma < 38) {
              const lT = Math.min(1, (luma - shoulderLow) / (shoulderHigh - shoulderLow));
              const cT = 1 - Math.max(0, chroma - 12) / 26;
              const whiten = lT * lT * (3 - 2 * lT) * Math.min(1, cT);
              nr = nr + (255 - nr) * whiten;
              ng = ng + (255 - ng) * whiten;
              nb = nb + (255 - nb) * whiten;
            }

            if (filter === "crisp") {
              // Deepen dark ink & gently boost pen/stamp saturation
              const avg = (nr + ng + nb) / 3;
              const satBoost = 1.2;
              nr = avg + (nr - avg) * satBoost;
              ng = avg + (ng - avg) * satBoost;
              nb = avg + (nb - avg) * satBoost;

              if (luma < 155) {
                nr *= 0.88;
                ng *= 0.88;
                nb *= 0.88;
              }
            }

            d[p] = nr < 0 ? 0 : nr > 255 ? 255 : nr | 0;
            d[p + 1] = ng < 0 ? 0 : ng > 255 ? 255 : ng | 0;
            d[p + 2] = nb < 0 ? 0 : nb > 255 ? 255 : nb | 0;
          }
        }
      }

      // Integral-Image Adaptive Local Binarization for B&W Doc mode
      if (filter === "bw" && normLuma) {
        const stride = w + 1;
        const sat = new Float64Array(stride * (h + 1));
        for (let y = 0; y < h; y++) {
          let rowSum = 0;
          const srcRow = y * w;
          const satPrev = y * stride;
          const satCur = (y + 1) * stride;
          for (let x = 0; x < w; x++) {
            rowSum += normLuma[srcRow + x];
            sat[satCur + x + 1] = sat[satPrev + x + 1] + rowSum;
          }
        }

        const winR = Math.max(12, Math.round(Math.min(w, h) * 0.025));
        const soft = 14;

        for (let y = 0; y < h; y++) {
          const y0 = Math.max(0, y - winR);
          const y1 = Math.min(h - 1, y + winR);
          const sy0 = y0 * stride;
          const sy1 = (y1 + 1) * stride;
          const rowOff = y * w;

          for (let x = 0; x < w; x++) {
            const x0 = Math.max(0, x - winR);
            const x1 = Math.min(w - 1, x + winR);
            const count = (x1 - x0 + 1) * (y1 - y0 + 1);
            const sum =
              sat[sy1 + x1 + 1] -
              sat[sy0 + x1 + 1] -
              sat[sy1 + x0] +
              sat[sy0 + x0];
            const mean = sum / count;
            const val = normLuma[rowOff + x];

            let outVal;
            // Spotless white guard in blank page margins
            if (mean > 228 && val > 214) {
              outVal = 255;
            } else {
              const thresh = Math.min(218, Math.max(40, mean * 0.87 - 4));
              if (val <= thresh - soft) {
                outVal = 0;
              } else if (val >= thresh + soft) {
                outVal = 255;
              } else {
                const t = (val - (thresh - soft)) / (2 * soft);
                const s = t * t * (3 - 2 * t);
                outVal = Math.round(s * 255);
              }
            }
            const p = (rowOff + x) * 4;
            d[p] = outVal;
            d[p + 1] = outVal;
            d[p + 2] = outVal;
          }
        }
      }
    }

    // 2. Brightness & Contrast LUT (skip in B&W unless user explicitly changed beyond default)
    if (brightness !== 0 || contrast !== 0) {
      const effB = filter === "bw" ? Math.round(brightness * 0.5) : brightness;
      const effC = filter === "bw" ? Math.round(contrast * 0.5) : contrast;
      if (effB !== 0 || effC !== 0) {
        const lut = buildBrightnessContrastLUT(effB, effC);
        for (let i = 0; i < d.length; i += 4) {
          d[i] = lut[d[i]];
          d[i + 1] = lut[d[i + 1]];
          d[i + 2] = lut[d[i + 2]];
        }
      }
    }

    // 3. Crisp Text Unsharp Mask
    if (sharpness > 0) {
      applyUnsharpMask(d, w, h, sharpness);
    }

    outCtx.putImageData(imgData, 0, 0);
    return outCanvas;
  }

  function rotateCanvas(srcCanvas, deltaDeg) {
    const step = ((deltaDeg % 360) + 360) % 360;
    if (step === 0 || !srcCanvas || !srcCanvas.width || !srcCanvas.height) {
      return srcCanvas;
    }
    const swap = step === 90 || step === 270;
    const out = document.createElement("canvas");
    out.width = swap ? srcCanvas.height : srcCanvas.width;
    out.height = swap ? srcCanvas.width : srcCanvas.height;
    const ctx = out.getContext("2d", { willReadFrequently: true });
    ctx.translate(out.width / 2, out.height / 2);
    ctx.rotate((step * Math.PI) / 180);
    ctx.drawImage(srcCanvas, -srcCanvas.width / 2, -srcCanvas.height / 2);
    return out;
  }

  function generateThumbnailDataUrl(canvas, maxDim = 240) {
    if (!canvas || !canvas.width || !canvas.height) return null;
    const scale = Math.min(1, maxDim / Math.max(canvas.width, canvas.height));
    const tw = Math.max(16, Math.round(canvas.width * scale));
    const th = Math.max(16, Math.round(canvas.height * scale));
    const tc = document.createElement("canvas");
    tc.width = tw;
    tc.height = th;
    const ctx = tc.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "medium";
    ctx.drawImage(canvas, 0, 0, tw, th);
    const url = tc.toDataURL("image/jpeg", 0.78);
    tc.width = 0;
    tc.height = 0;
    return url;
  }

  PDFScan.imageProcessor = {
    decodeBlobToCanvas,
    ingestImageFile,
    rotateNormalizedQuad,
    rotateCanvas,
    warpPerspective,
    enhanceScannedCanvas,
    generateThumbnailDataUrl,
  };
})();
