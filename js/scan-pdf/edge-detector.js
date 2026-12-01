/**
 * PDFMaster - Scan PDF (Doc Scanner & Shadow Removal Studio)
 * Module: edge-detector.js
 * Pure TypedArray Multi-Hypothesis Document Boundary Detector:
 *  - Log-luminance + Chrominance Sobel gradients (illumination & shadow invariant)
 *  - Morphological closing to suppress interior printed/handwritten text
 *  - Strategy 1: Multi-threshold paper silhouette (Otsu + center paper color) -> Convex Hull -> RDP quad
 *  - Strategy 2: Gradient-oriented Hough Transform -> Orthogonal 4-line quad fitting
 *  - Unified physical edge-alignment scorer + weighted line-snap corner refinement
 */
(function () {
  "use strict";

  window.PDFScan = window.PDFScan || {};
  const PDFScan = window.PDFScan;

  // Precomputed log-luminance LUT for illumination-invariant gradients
  const LOG_LUT = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    LOG_LUT[i] = Math.log(i + 18) * 52.0;
  }

  // Precomputed 1-degree Hough trig tables
  const HOUGH_COS_T = new Float32Array(180);
  const HOUGH_SIN_T = new Float32Array(180);
  for (let t = 0; t < 180; t++) {
    const rad = (t * Math.PI) / 180;
    HOUGH_COS_T[t] = Math.cos(rad);
    HOUGH_SIN_T[t] = Math.sin(rad);
  }

  /**
   * Order 4 points strictly clockwise starting from Top-Left: [tl, tr, br, bl].
   */
  function orderQuadPoints(pts) {
    if (!pts || pts.length !== 4) return null;
    let cx = 0;
    let cy = 0;
    for (let i = 0; i < 4; i++) {
      cx += pts[i].x;
      cy += pts[i].y;
    }
    cx *= 0.25;
    cy *= 0.25;

    // Sort clockwise around centroid in screen coords (y downward)
    const sorted = pts
      .map((p) => ({
        x: p.x,
        y: p.y,
        ang: Math.atan2(p.y - cy, p.x - cx),
      }))
      .sort((a, b) => a.ang - b.ang);

    // Find vertex closest to top-left corner (minimizing x + y)
    let tlIdx = 0;
    let minSum = Infinity;
    for (let i = 0; i < 4; i++) {
      const s = sorted[i].x + sorted[i].y;
      if (s < minSum) {
        minSum = s;
        tlIdx = i;
      }
    }

    return {
      tl: { x: sorted[tlIdx].x, y: sorted[tlIdx].y },
      tr: { x: sorted[(tlIdx + 1) % 4].x, y: sorted[(tlIdx + 1) % 4].y },
      br: { x: sorted[(tlIdx + 2) % 4].x, y: sorted[(tlIdx + 2) % 4].y },
      bl: { x: sorted[(tlIdx + 3) % 4].x, y: sorted[(tlIdx + 3) % 4].y },
    };
  }

  /**
   * Check whether an ordered quad [tl, tr, br, bl] is strictly convex and passes basic geometry checks.
   */
  function validateQuad(quad, w, h, minAreaRatio = 0.1, maxAreaRatio = 0.985) {
    if (!quad) return { valid: false };
    const pts = [quad.tl, quad.tr, quad.br, quad.bl];

    // Check bounds with tiny margin
    const marginX = w * 0.12;
    const marginY = h * 0.12;
    for (const p of pts) {
      if (
        !Number.isFinite(p.x) ||
        !Number.isFinite(p.y) ||
        p.x < -marginX ||
        p.x > w + marginX ||
        p.y < -marginY ||
        p.y > h + marginY
      ) {
        return { valid: false };
      }
    }

    // Cross product of consecutive clockwise edges must all be positive (in screen coords)
    let minAngleCos = -1;
    let maxAngleCos = 1;
    for (let i = 0; i < 4; i++) {
      const p0 = pts[i];
      const p1 = pts[(i + 1) % 4];
      const p2 = pts[(i + 2) % 4];
      const v1x = p1.x - p0.x;
      const v1y = p1.y - p0.y;
      const v2x = p2.x - p1.x;
      const v2y = p2.y - p1.y;
      const cross = v1x * v2y - v1y * v2x;
      if (cross <= 1e-3) return { valid: false };

      const len1 = Math.hypot(v1x, v1y);
      const len2 = Math.hypot(v2x, v2y);
      if (len1 < Math.min(w, h) * 0.12 || len2 < Math.min(w, h) * 0.12) {
        return { valid: false };
      }
      // Interior angle cosine at p1
      const cosTheta = (-v1x * v2x - v1y * v2y) / (len1 * len2);
      if (cosTheta > minAngleCos) minAngleCos = cosTheta;
      if (cosTheta < maxAngleCos) maxAngleCos = cosTheta;
    }

    // Reject ultra-sharp (< 34 deg) or ultra-flat (> 148 deg) corners
    if (minAngleCos > 0.83 || maxAngleCos < -0.85) {
      return { valid: false };
    }

    // Shoelace area
    let area = 0;
    for (let i = 0; i < 4; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % 4];
      area += a.x * b.y - b.x * a.y;
    }
    area = Math.abs(area) * 0.5;
    const areaRatio = area / Math.max(1, w * h);
    if (areaRatio < minAreaRatio || areaRatio > maxAreaRatio) {
      return { valid: false };
    }

    return { valid: true, area, areaRatio, minAngleCos, maxAngleCos };
  }

  function clampQuadNormalized(quad, w, h) {
    const clamp = (v, max) => Math.max(0.0, Math.min(1.0, v / max));
    return {
      tl: { x: clamp(quad.tl.x, w), y: clamp(quad.tl.y, h) },
      tr: { x: clamp(quad.tr.x, w), y: clamp(quad.tr.y, h) },
      br: { x: clamp(quad.br.x, w), y: clamp(quad.br.y, h) },
      bl: { x: clamp(quad.bl.x, w), y: clamp(quad.bl.y, h) },
    };
  }

  function defaultInsetQuad(inset = 0.06) {
    return {
      tl: { x: inset, y: inset },
      tr: { x: 1 - inset, y: inset },
      br: { x: 1 - inset, y: 1 - inset },
      bl: { x: inset, y: 1 - inset },
    };
  }

  /**
   * Separable 1D sliding max or min using monotonic deque (O(1) per pixel).
   */
  function morph1DPass(src, dst, w, h, radius, isMax, horizontal, idxQBuf) {
    const idxQ = idxQBuf || new Int32Array(Math.max(w, h) + 2);
    if (horizontal) {
      for (let y = 0; y < h; y++) {
        const rowOff = y * w;
        let head = 0;
        let tail = 0;
        // Prime first radius elements
        const primeEnd = Math.min(w, radius);
        for (let x = 0; x < primeEnd; x++) {
          const val = src[rowOff + x];
          while (
            tail > head &&
            (isMax ? src[rowOff + idxQ[tail - 1]] <= val : src[rowOff + idxQ[tail - 1]] >= val)
          ) {
            tail--;
          }
          idxQ[tail++] = x;
        }
        for (let x = 0; x < w; x++) {
          const rx = x + radius;
          if (rx < w) {
            const val = src[rowOff + rx];
            while (
              tail > head &&
              (isMax ? src[rowOff + idxQ[tail - 1]] <= val : src[rowOff + idxQ[tail - 1]] >= val)
            ) {
              tail--;
            }
            idxQ[tail++] = rx;
          }
          if (idxQ[head] < x - radius) head++;
          dst[rowOff + x] = src[rowOff + idxQ[head]];
        }
      }
    } else {
      for (let x = 0; x < w; x++) {
        let head = 0;
        let tail = 0;
        const primeEnd = Math.min(h, radius);
        for (let y = 0; y < primeEnd; y++) {
          const val = src[y * w + x];
          while (
            tail > head &&
            (isMax ? src[idxQ[tail - 1] * w + x] <= val : src[idxQ[tail - 1] * w + x] >= val)
          ) {
            tail--;
          }
          idxQ[tail++] = y;
        }
        for (let y = 0; y < h; y++) {
          const ry = y + radius;
          if (ry < h) {
            const val = src[ry * w + x];
            while (
              tail > head &&
              (isMax ? src[idxQ[tail - 1] * w + x] <= val : src[idxQ[tail - 1] * w + x] >= val)
            ) {
              tail--;
            }
            idxQ[tail++] = ry;
          }
          if (idxQ[head] < y - radius) head++;
          dst[y * w + x] = src[idxQ[head] * w + x];
        }
      }
    }
  }

  function morphClose(src, w, h, radius, tmpBuf, dilBuf, outBuf, idxQBuf) {
    const n = w * h;
    const tmp = tmpBuf || new Uint8Array(n);
    const dil = dilBuf || new Uint8Array(n);
    const out = outBuf || new Uint8Array(n);
    const idxQ = idxQBuf || new Int32Array(Math.max(w, h) + 2);
    morph1DPass(src, tmp, w, h, radius, true, true, idxQ);
    morph1DPass(tmp, dil, w, h, radius, true, false, idxQ);
    morph1DPass(dil, tmp, w, h, radius, false, true, idxQ);
    morph1DPass(tmp, out, w, h, radius, false, false, idxQ);
    return out;
  }

  function gaussian3x3(src, w, h, outBuf) {
    const out = outBuf || new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      const rowM = (y > 0 ? y - 1 : 0) * w;
      const row0 = y * w;
      const rowP = (y < h - 1 ? y + 1 : h - 1) * w;
      for (let x = 0; x < w; x++) {
        const xm = x > 0 ? x - 1 : 0;
        const xp = x < w - 1 ? x + 1 : w - 1;
        const sum =
          src[rowM + xm] +
          2 * src[rowM + x] +
          src[rowM + xp] +
          2 * src[row0 + xm] +
          4 * src[row0 + x] +
          2 * src[row0 + xp] +
          src[rowP + xm] +
          2 * src[rowP + x] +
          src[rowP + xp];
        out[row0 + x] = sum >> 4;
      }
    }
    return out;
  }

  /**
   * Compute multi-channel log-luminance + color Sobel gradients and NMS edge map.
   */
  function computeEdgeMaps(closedR, closedG, closedB, closedLuma, w, h) {
    const n = w * h;
    const gx = new Float32Array(n);
    const gy = new Float32Array(n);
    const mag = new Float32Array(n);
    const nms = new Float32Array(n);

    for (let y = 1; y < h - 1; y++) {
      const ym = (y - 1) * w;
      const y0 = y * w;
      const yp = (y + 1) * w;
      for (let x = 1; x < w - 1; x++) {
        const xm = x - 1;
        const xp = x + 1;

        const i00 = ym + xm;
        const i01 = ym + x;
        const i02 = ym + xp;
        const i10 = y0 + xm;
        const i12 = y0 + xp;
        const i20 = yp + xm;
        const i21 = yp + x;
        const i22 = yp + xp;

        // Log-luminance Sobel (shadow & lighting invariant)
        const l00 = LOG_LUT[closedLuma[i00]];
        const l01 = LOG_LUT[closedLuma[i01]];
        const l02 = LOG_LUT[closedLuma[i02]];
        const l10 = LOG_LUT[closedLuma[i10]];
        const l12 = LOG_LUT[closedLuma[i12]];
        const l20 = LOG_LUT[closedLuma[i20]];
        const l21 = LOG_LUT[closedLuma[i21]];
        const l22 = LOG_LUT[closedLuma[i22]];

        const lgx = (l02 + 2 * l12 + l22) - (l00 + 2 * l10 + l20);
        const lgy = (l20 + 2 * l21 + l22) - (l00 + 2 * l01 + l02);

        // Shadow-invariant log-color channel gradients (catches white paper vs wood/tan table in shadow too)
        const r00 = LOG_LUT[closedR[i00]];
        const r01 = LOG_LUT[closedR[i01]];
        const r02 = LOG_LUT[closedR[i02]];
        const r10 = LOG_LUT[closedR[i10]];
        const r12 = LOG_LUT[closedR[i12]];
        const r20 = LOG_LUT[closedR[i20]];
        const r21 = LOG_LUT[closedR[i21]];
        const r22 = LOG_LUT[closedR[i22]];
        const rGx = (r02 + 2 * r12 + r22) - (r00 + 2 * r10 + r20);
        const rGy = (r20 + 2 * r21 + r22) - (r00 + 2 * r01 + r02);

        const g00 = LOG_LUT[closedG[i00]];
        const g01 = LOG_LUT[closedG[i01]];
        const g02 = LOG_LUT[closedG[i02]];
        const g10 = LOG_LUT[closedG[i10]];
        const g12 = LOG_LUT[closedG[i12]];
        const g20 = LOG_LUT[closedG[i20]];
        const g21 = LOG_LUT[closedG[i21]];
        const g22 = LOG_LUT[closedG[i22]];
        const gGx = (g02 + 2 * g12 + g22) - (g00 + 2 * g10 + g20);
        const gGy = (g20 + 2 * g21 + g22) - (g00 + 2 * g01 + g02);

        const b00 = LOG_LUT[closedB[i00]];
        const b01 = LOG_LUT[closedB[i01]];
        const b02 = LOG_LUT[closedB[i02]];
        const b10 = LOG_LUT[closedB[i10]];
        const b12 = LOG_LUT[closedB[i12]];
        const b20 = LOG_LUT[closedB[i20]];
        const b21 = LOG_LUT[closedB[i21]];
        const b22 = LOG_LUT[closedB[i22]];
        const bGx = (b02 + 2 * b12 + b22) - (b00 + 2 * b10 + b20);
        const bGy = (b20 + 2 * b21 + b22) - (b00 + 2 * b01 + b02);

        // Pick dominant log-chrominance vector so direction stays accurate
        let cGx = rGx;
        let cGy = rGy;
        let cNorm = Math.abs(rGx) + Math.abs(rGy);
        const gNorm = Math.abs(gGx) + Math.abs(gGy);
        const bNorm = Math.abs(bGx) + Math.abs(bGy);
        if (gNorm > cNorm) {
          cNorm = gNorm;
          cGx = gGx;
          cGy = gGy;
        }
        if (bNorm > cNorm) {
          cNorm = bNorm;
          cGx = bGx;
          cGy = bGy;
        }

        const lgNorm = Math.sqrt(lgx * lgx + lgy * lgy);
        const cWeight = 0.52;
        let dx = lgx;
        let dy = lgy;
        if (cNorm * cWeight > lgNorm * 0.48) {
          // Align sign if compatible, else blend along dominant gradient vector
          const dot = lgx * cGx + lgy * cGy;
          const sign = dot < 0 ? -1 : 1;
          dx = lgx + sign * cGx * cWeight;
          dy = lgy + sign * cGy * cWeight;
        }

        const idx = y0 + x;
        gx[idx] = dx;
        gy[idx] = dy;
        mag[idx] = Math.sqrt(dx * dx + dy * dy);
      }
    }

    // Non-maximum suppression via exact slope-octant checks (avoids slow Math.atan2 per pixel)
    const TAN_22_5 = 0.41421356237309503;
    const TAN_67_5 = 2.414213562373095;
    for (let y = 2; y < h - 2; y++) {
      const y0 = y * w;
      for (let x = 2; x < w - 2; x++) {
        const idx = y0 + x;
        const m = mag[idx];
        if (m < 4.0) continue;
        const dx = gx[idx];
        const dy = gy[idx];
        const ax = dx < 0 ? -dx : dx;
        const ay = dy < 0 ? -dy : dy;

        let m1 = 0;
        let m2 = 0;
        if (ay < ax * TAN_22_5) {
          m1 = mag[idx - 1];
          m2 = mag[idx + 1];
        } else if (ay >= ax * TAN_67_5) {
          m1 = mag[idx - w];
          m2 = mag[idx + w];
        } else if ((dy >= 0 && dx >= 0) || (dy < 0 && dx < 0)) {
          m1 = mag[idx - w + 1];
          m2 = mag[idx + w - 1];
        } else {
          m1 = mag[idx - w - 1];
          m2 = mag[idx + w + 1];
        }

        if (m >= m1 && m >= m2) {
          nms[idx] = m;
        }
      }
    }

    return { gx, gy, mag, nms };
  }

  function computeOtsuThreshold(values) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < values.length; i++) hist[values[i]]++;
    const total = values.length;
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sumB = 0;
    let wB = 0;
    let maxVar = -1;
    let bestT = 128;
    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (wB === 0) continue;
      const wF = total - wB;
      if (wF === 0) break;
      sumB += t * hist[t];
      const mB = sumB / wB;
      const mF = (sum - sumB) / wF;
      const diff = mB - mF;
      const between = wB * wF * diff * diff;
      if (between > maxVar) {
        maxVar = between;
        bestT = t;
      }
    }
    return bestT;
  }

  /**
   * Convex hull via Andrew's Monotone Chain.
   */
  function convexHull(points) {
    if (points.length <= 3) return points.slice();
    const sorted = points.slice().sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

    const lower = [];
    for (const p of sorted) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
        lower.pop();
      }
      lower.push(p);
    }

    const upper = [];
    for (let i = sorted.length - 1; i >= 0; i--) {
      const p = sorted[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
        upper.pop();
      }
      upper.push(p);
    }

    lower.pop();
    upper.pop();
    return lower.concat(upper);
  }

  function pointLineDist(p, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-8) return Math.hypot(p.x - a.x, p.y - a.y);
    return Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / Math.sqrt(lenSq);
  }

  function rdpOpen(pts, eps) {
    if (pts.length <= 2) return pts.slice();
    let maxD = -1;
    let idx = 0;
    const first = pts[0];
    const last = pts[pts.length - 1];
    for (let i = 1; i < pts.length - 1; i++) {
      const d = pointLineDist(pts[i], first, last);
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > eps) {
      const left = rdpOpen(pts.slice(0, idx + 1), eps);
      const right = rdpOpen(pts.slice(idx), eps);
      return left.slice(0, -1).concat(right);
    }
    return [first, last];
  }

  function simplifyConvexHullToQuad(hull, w, h) {
    if (!hull || hull.length < 4) return null;
    if (hull.length === 4) return orderQuadPoints(hull);

    // Find pair of vertices with max distance to split closed hull cleanly
    let idxA = 0;
    let idxB = Math.floor(hull.length / 2);
    let maxDist = -1;
    for (let i = 0; i < hull.length; i++) {
      for (let j = i + 1; j < hull.length; j++) {
        const d = (hull[i].x - hull[j].x) ** 2 + (hull[i].y - hull[j].y) ** 2;
        if (d > maxDist) {
          maxDist = d;
          idxA = i;
          idxB = j;
        }
      }
    }

    const half1 = [];
    for (let i = idxA; i !== idxB; i = (i + 1) % hull.length) half1.push(hull[i]);
    half1.push(hull[idxB]);

    const half2 = [];
    for (let i = idxB; i !== idxA; i = (i + 1) % hull.length) half2.push(hull[i]);
    half2.push(hull[idxA]);

    const diag = Math.sqrt(maxDist);
    let bestPoly = null;
    for (let epsRatio = 0.015; epsRatio <= 0.14; epsRatio += 0.01) {
      const eps = diag * epsRatio;
      const s1 = rdpOpen(half1, eps);
      const s2 = rdpOpen(half2, eps);
      const merged = s1.slice(0, -1).concat(s2.slice(0, -1));
      if (merged.length === 4) {
        bestPoly = merged;
        break;
      }
      if (merged.length >= 4 && merged.length <= 7) {
        bestPoly = merged;
      }
    }

    if (!bestPoly || bestPoly.length < 4) return null;
    if (bestPoly.length === 4) return orderQuadPoints(bestPoly);

    // Reduce 5-7 vertices to 4 maximizing quad area
    const n = bestPoly.length;
    let bestArea = -1;
    let best4 = null;
    for (let a = 0; a < n - 3; a++) {
      for (let b = a + 1; b < n - 2; b++) {
        for (let c = b + 1; c < n - 1; c++) {
          for (let d = c + 1; d < n; d++) {
            const cand = [bestPoly[a], bestPoly[b], bestPoly[c], bestPoly[d]];
            let area = 0;
            for (let k = 0; k < 4; k++) {
              const p1 = cand[k];
              const p2 = cand[(k + 1) % 4];
              area += p1.x * p2.y - p2.x * p1.y;
            }
            area = Math.abs(area) * 0.5;
            if (area > bestArea) {
              bestArea = area;
              best4 = cand;
            }
          }
        }
      }
    }
    return best4 ? orderQuadPoints(best4) : null;
  }

  /**
   * Extract largest connected component boundary from binary mask (0/1).
   */
  function extractQuadFromMask(mask, w, h) {
    const n = w * h;
    const visited = new Uint8Array(n);
    const queue = new Int32Array(n);
    let bestPixels = null;
    let bestScore = -1;

    const cx = w * 0.5;
    const cy = h * 0.5;

    for (let i = 0; i < n; i++) {
      if (mask[i] !== 1 || visited[i]) continue;
      let head = 0;
      let tail = 0;
      queue[tail++] = i;
      visited[i] = 1;

      const boundary = [];
      let sumX = 0;
      let sumY = 0;
      let borderTouch = 0;

      while (head < tail) {
        const idx = queue[head++];
        const x = idx % w;
        const y = (idx - x) / w;
        sumX += x;
        sumY += y;

        let isEdge = false;
        if (x === 0 || x === w - 1 || y === 0 || y === h - 1) {
          isEdge = true;
          borderTouch++;
        } else if (
          mask[idx - 1] === 0 ||
          mask[idx + 1] === 0 ||
          mask[idx - w] === 0 ||
          mask[idx + w] === 0
        ) {
          isEdge = true;
        }
        if (isEdge) boundary.push({ x, y });

        if (x > 0 && mask[idx - 1] === 1 && !visited[idx - 1]) {
          visited[idx - 1] = 1;
          queue[tail++] = idx - 1;
        }
        if (x < w - 1 && mask[idx + 1] === 1 && !visited[idx + 1]) {
          visited[idx + 1] = 1;
          queue[tail++] = idx + 1;
        }
        if (y > 0 && mask[idx - w] === 1 && !visited[idx - w]) {
          visited[idx - w] = 1;
          queue[tail++] = idx - w;
        }
        if (y < h - 1 && mask[idx + w] === 1 && !visited[idx + w]) {
          visited[idx + w] = 1;
          queue[tail++] = idx + w;
        }
      }

      const area = tail;
      const areaRatio = area / n;
      if (areaRatio < 0.08 || areaRatio > 0.96 || boundary.length < 20) continue;

      // Favor components centered near the photo rather than edge strips
      const mx = sumX / area;
      const my = sumY / area;
      const centerDist = Math.hypot((mx - cx) / w, (my - cy) / h);
      const borderPenalty = borderTouch / (2 * (w + h));
      const score = areaRatio * (1.15 - centerDist * 0.7) * (1 - borderPenalty * 0.45);
      if (score > bestScore) {
        bestScore = score;
        bestPixels = boundary;
      }
    }

    if (!bestPixels) return null;
    const hull = convexHull(bestPixels);
    const quad = simplifyConvexHullToQuad(hull, w, h);
    if (!quad) return null;
    const val = validateQuad(quad, w, h);
    return val.valid ? quad : null;
  }

  /**
   * Generate candidate masks (Otsu + Center Paper Color Similarity) and extract quads.
   */
  function generateContourCandidates(closedR, closedG, closedB, closedLuma, w, h) {
    const n = w * h;
    const candidates = [];

    // 1. Paper Score = Luma - 0.35 * Chroma
    const paperScore = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const r = closedR[i];
      const g = closedG[i];
      const b = closedB[i];
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      paperScore[i] = Math.max(0, Math.min(255, Math.round(closedLuma[i] - chroma * 0.35)));
    }

    const otsuT = computeOtsuThreshold(paperScore);
    const otsuMask = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      otsuMask[i] = paperScore[i] >= otsuT ? 1 : 0;
    }
    const qOtsu = extractQuadFromMask(otsuMask, w, h);
    if (qOtsu) candidates.push({ quad: qOtsu, source: "contour-otsu" });

    // 2. Center-Box Paper Color Similarity Mask
    // Sample central 34% box assuming document mostly passes through center
    const x0 = Math.floor(w * 0.33);
    const x1 = Math.floor(w * 0.67);
    const y0 = Math.floor(h * 0.33);
    const y1 = Math.floor(h * 0.67);
    const sampleR = [];
    const sampleG = [];
    const sampleB = [];
    for (let y = y0; y < y1; y += 2) {
      for (let x = x0; x < x1; x += 2) {
        const idx = y * w + x;
        sampleR.push(closedR[idx]);
        sampleG.push(closedG[idx]);
        sampleB.push(closedB[idx]);
      }
    }
    sampleR.sort((a, b) => a - b);
    sampleG.sort((a, b) => a - b);
    sampleB.sort((a, b) => a - b);
    // 70th percentile picks paper even if some text/dark ink exists in center
    const pIdx = Math.floor(sampleR.length * 0.7);
    const refR = sampleR[pIdx] || 220;
    const refG = sampleG[pIdx] || 220;
    const refB = sampleB[pIdx] || 220;

    // Try 2 tolerance radii for center-color paper mask
    for (const tol of [32, 50]) {
      const colorMask = new Uint8Array(n);
      const tolSq = tol * tol * 3;
      for (let i = 0; i < n; i++) {
        const dr = closedR[i] - refR;
        const dg = closedG[i] - refG;
        const db = closedB[i] - refB;
        const distSq = dr * dr + dg * dg + db * db;
        colorMask[i] = distSq <= tolSq ? 1 : 0;
      }
      const qCol = extractQuadFromMask(colorMask, w, h);
      if (qCol) candidates.push({ quad: qCol, source: "contour-color" });
    }

    // 3. Shadow-Invariant Normalized Chromaticity & Saturation Mask
    const sampleRn = [];
    const sampleGn = [];
    const sampleBn = [];
    const sampleSat = [];
    for (let y = y0; y < y1; y += 2) {
      for (let x = x0; x < x1; x += 2) {
        const idx = y * w + x;
        const r = closedR[idx];
        const g = closedG[idx];
        const b = closedB[idx];
        const sum = Math.max(24, r + g + b);
        const mx = Math.max(r, g, b);
        const mn = Math.min(r, g, b);
        sampleRn.push(r / sum);
        sampleGn.push(g / sum);
        sampleBn.push(b / sum);
        sampleSat.push((mx - mn) / Math.max(24, mx));
      }
    }
    sampleRn.sort((a, b) => a - b);
    sampleGn.sort((a, b) => a - b);
    sampleBn.sort((a, b) => a - b);
    sampleSat.sort((a, b) => a - b);
    const medIdx = Math.floor(sampleRn.length * 0.5);
    const refRn = sampleRn[medIdx] || 0.333;
    const refGn = sampleGn[medIdx] || 0.333;
    const refBn = sampleBn[medIdx] || 0.333;
    const refSat = sampleSat[Math.floor(sampleSat.length * 0.35)] || 0.08;

    for (const cTol of [0.075, 0.115]) {
      const chromaMask = new Uint8Array(n);
      const maxSat = Math.max(0.18, refSat + cTol * 1.15);
      for (let i = 0; i < n; i++) {
        const r = closedR[i];
        const g = closedG[i];
        const b = closedB[i];
        if (closedLuma[i] < 28) continue;
        const sum = Math.max(24, r + g + b);
        const mx = Math.max(r, g, b);
        const mn = Math.min(r, g, b);
        const sat = (mx - mn) / Math.max(24, mx);
        const dChrom =
          Math.abs(r / sum - refRn) +
          Math.abs(g / sum - refGn) +
          Math.abs(b / sum - refBn);
        chromaMask[i] = dChrom <= cTol && sat <= maxSat ? 1 : 0;
      }
      const qChrom = extractQuadFromMask(chromaMask, w, h);
      if (qChrom) candidates.push({ quad: qChrom, source: "contour-chroma" });
    }

    // 4. Shadow-Flattened Local Illumination Otsu Mask
    const rWide = Math.max(14, Math.round(Math.min(w, h) * 0.14));
    const tmpW = new Uint8Array(n);
    const wideMax = new Uint8Array(n);
    morph1DPass(closedLuma, tmpW, w, h, rWide, true, true);
    morph1DPass(tmpW, wideMax, w, h, rWide, true, false);
    const flatScore = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const env = Math.max(36, wideMax[i]);
      flatScore[i] = Math.min(255, Math.round((closedLuma[i] / env) * 240));
    }
    const flatT = computeOtsuThreshold(flatScore);
    const flatMask = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      flatMask[i] = flatScore[i] >= flatT ? 1 : 0;
    }
    const qFlat = extractQuadFromMask(flatMask, w, h);
    if (qFlat) candidates.push({ quad: qFlat, source: "contour-flat" });

    return candidates;
  }

  /**
   * Gradient-Oriented Hough Transform + Orthogonal Line Pair Intersection.
   */
  function generateHoughCandidates(edges, w, h) {
    const { gx, gy, nms } = edges;
    const n = w * h;

    // Adaptive edge threshold from non-zero NMS magnitudes
    const nonZero = [];
    for (let i = 0; i < n; i++) {
      if (nms[i] > 6.0) nonZero.push(nms[i]);
    }
    if (nonZero.length < 30) return [];
    nonZero.sort((a, b) => a - b);
    // Cap upper threshold so dark-shadowed document boundaries are never drowned out by sunlit highlights
    const thresh = Math.max(12.0, Math.min(44.0, nonZero[Math.floor(nonZero.length * 0.56)]));

    let edgePts = [];
    for (let y = 3; y < h - 3; y++) {
      for (let x = 3; x < w - 3; x++) {
        const idx = y * w + x;
        if (nms[idx] >= thresh) {
          edgePts.push({
            x,
            y,
            m: nms[idx],
            ang: Math.atan2(gy[idx], gx[idx]),
          });
        }
      }
    }

    // Spatially fair subsample so dense text in one region cannot starve boundary edges elsewhere
    if (edgePts.length > 4200) {
      const strong = edgePts.slice().sort((a, b) => b.m - a.m).slice(0, 2100);
      const stride = Math.max(2, Math.floor(edgePts.length / 2100));
      const strided = [];
      for (let i = 0; i < edgePts.length && strided.length < 2100; i += stride) {
        strided.push(edgePts[i]);
      }
      edgePts = strong.concat(strided);
    }

    const numTheta = 180; // 1 deg step
    const diag = Math.ceil(Math.hypot(w, h));
    const rhoStep = 2;
    const rhoOffset = diag;
    const numRho = Math.ceil((diag * 2) / rhoStep) + 2;
    const acc = new Float32Array(numTheta * numRho);

    const cosT = HOUGH_COS_T;
    const sinT = HOUGH_SIN_T;

    // Oriented voting: each edge pixel votes only within +-10 deg of its gradient normal
    for (let i = 0; i < edgePts.length; i++) {
      const p = edgePts[i];
      let deg = Math.round((p.ang * 180) / Math.PI);
      while (deg < 0) deg += 180;
      while (deg >= 180) deg -= 180;
      const weight = Math.sqrt(p.m);

      for (let dt = -10; dt <= 10; dt++) {
        const t = (deg + dt + 180) % 180;
        const rho = p.x * cosT[t] + p.y * sinT[t];
        const rIdx = Math.round((rho + rhoOffset) / rhoStep);
        if (rIdx >= 0 && rIdx < numRho) {
          acc[t * numRho + rIdx] += weight;
        }
      }
    }

    // Find top peaks with NMS in (theta, rho) space (handling 0/180 wraparound!)
    const peaks = [];
    for (let t = 0; t < numTheta; t++) {
      for (let r = 1; r < numRho - 1; r++) {
        const v = acc[t * numRho + r];
        if (v < 45) continue;
        peaks.push({
          t,
          r,
          rho: r * rhoStep - rhoOffset,
          nx: cosT[t],
          ny: sinT[t],
          v,
        });
      }
    }
    peaks.sort((a, b) => b.v - a.v);

    const lines = [];
    for (let i = 0; i < peaks.length && lines.length < 18; i++) {
      const cand = peaks[i];
      let duplicate = false;
      for (const kept of lines) {
        const dot = cand.nx * kept.nx + cand.ny * kept.ny;
        // Account for 180-degree antiparallel normal equivalence: (theta, rho) == (theta+180, -rho)
        const alignedDot = Math.abs(dot);
        if (alignedDot > 0.978) {
          // Within ~12 degrees
          const effectiveRhoDiff =
            dot >= 0 ? Math.abs(cand.rho - kept.rho) : Math.abs(cand.rho + kept.rho);
          if (effectiveRhoDiff < Math.max(14, Math.min(w, h) * 0.055)) {
            duplicate = true;
            break;
          }
        }
      }
      if (!duplicate) lines.push(cand);
    }

    if (lines.length < 4) return [];

    const intersect = (l1, l2) => {
      const det = l1.nx * l2.ny - l2.nx * l1.ny;
      if (Math.abs(det) < 0.25) return null; // Nearly parallel lines
      const x = (l1.rho * l2.ny - l2.rho * l1.ny) / det;
      const y = (l1.nx * l2.rho - l2.nx * l1.rho) / det;
      return { x, y };
    };

    const lineSeparation = (l1, l2) => {
      const dot = l1.nx * l2.nx + l1.ny * l2.ny;
      return dot >= 0 ? Math.abs(l1.rho - l2.rho) : Math.abs(l1.rho + l2.rho);
    };

    // Group pairs of roughly parallel lines and intersect orthogonal pairs
    const candidates = [];
    const minSep = Math.min(w, h) * 0.18;

    for (let i = 0; i < lines.length; i++) {
      for (let j = i + 1; j < lines.length; j++) {
        const l1 = lines[i];
        const l2 = lines[j];
        if (Math.abs(l1.nx * l2.nx + l1.ny * l2.ny) < 0.78) continue; // Not parallel enough (~<38 deg)
        if (lineSeparation(l1, l2) < minSep) continue;

        for (let a = 0; a < lines.length; a++) {
          if (a === i || a === j) continue;
          const l3 = lines[a];
          if (Math.abs(l1.nx * l3.nx + l1.ny * l3.ny) > 0.68) continue; // Must be roughly orthogonal

          for (let b = a + 1; b < lines.length; b++) {
            if (b === i || b === j) continue;
            const l4 = lines[b];
            if (Math.abs(l3.nx * l4.nx + l3.ny * l4.ny) < 0.78) continue;
            if (lineSeparation(l3, l4) < minSep) continue;

            const p1 = intersect(l1, l3);
            const p2 = intersect(l1, l4);
            const p3 = intersect(l2, l4);
            const p4 = intersect(l2, l3);
            if (!p1 || !p2 || !p3 || !p4) continue;

            const ordered = orderQuadPoints([p1, p2, p3, p4]);
            const val = validateQuad(ordered, w, h);
            if (val.valid) {
              candidates.push({ quad: ordered, source: "hough" });
              if (candidates.length >= 120) return candidates;
            }
          }
        }
      }
    }

    return candidates;
  }

  /**
   * Score any valid convex quad on actual edge alignment, interior-vs-exterior paper contrast, and geometry.
   */
  function scoreQuad(quad, edges, closedR, closedG, closedB, closedLuma, w, h) {
    const val = validateQuad(quad, w, h);
    if (!val.valid) return { total: -1, edgeScore: 0 };

    const { gx, gy, nms } = edges;
    const pts = [quad.tl, quad.tr, quad.br, quad.bl];
    const sideScores = [];
    let contrastScoreSum = 0;
    const samplesPerSide = 26;

    for (let s = 0; s < 4; s++) {
      const a = pts[s];
      const b = pts[(s + 1) % 4];
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const len = Math.hypot(ex, ey);
      if (len < 8) return { total: -1, edgeScore: 0 };

      // Outward/inward normals (for clockwise screen quad, inward normal is (-ey, ex)/len)
      const inNx = -ey / len;
      const inNy = ex / len;

      let alignedHits = 0;
      let sideContrast = 0;
      let validSamples = 0;

      for (let k = 1; k < samplesPerSide; k++) {
        const t = k / samplesPerSide;
        const sx = a.x + ex * t;
        const sy = a.y + ey * t;

        // If edge lies right on image border (<2px), give partial neutral support
        if (sx < 2 || sx >= w - 2 || sy < 2 || sy >= h - 2) {
          alignedHits += 0.28;
          validSamples++;
          continue;
        }

        // Search +-3px normal strip for aligned edge
        let bestAligned = 0;
        for (let off = -3; off <= 3; off++) {
          const px = Math.round(sx + inNx * off);
          const py = Math.round(sy + inNy * off);
          if (px < 1 || px >= w - 1 || py < 1 || py >= h - 1) continue;
          const idx = py * w + px;
          const m = nms[idx];
          if (m > 8) {
            const align = Math.abs((gx[idx] * inNx + gy[idx] * inNy) / m);
            if (align > 0.68) {
              const contrib = Math.min(1.0, (m / 36.0) * align);
              if (contrib > bestAligned) bestAligned = contrib;
            }
          }
        }
        alignedHits += bestAligned;

        // Shadow-invariant log-luminance + chromaticity step inside vs outside the boundary
        const ix = Math.max(0, Math.min(w - 1, Math.round(sx + inNx * 5)));
        const iy = Math.max(0, Math.min(h - 1, Math.round(sy + inNy * 5)));
        const ox = Math.max(0, Math.min(w - 1, Math.round(sx - inNx * 5)));
        const oy = Math.max(0, Math.min(h - 1, Math.round(sy - inNy * 5)));
        const iIdx = iy * w + ix;
        const oIdx = oy * w + ox;

        const logDiff = LOG_LUT[closedLuma[iIdx]] - LOG_LUT[closedLuma[oIdx]];
        const iSum = Math.max(24, closedR[iIdx] + closedG[iIdx] + closedB[iIdx]);
        const oSum = Math.max(24, closedR[oIdx] + closedG[oIdx] + closedB[oIdx]);
        const chromJump =
          Math.abs(closedR[iIdx] / iSum - closedR[oIdx] / oSum) +
          Math.abs(closedG[iIdx] / iSum - closedG[oIdx] / oSum) +
          Math.abs(closedB[iIdx] / iSum - closedB[oIdx] / oSum);

        // Reward genuine paper-to-background boundary (brightness ratio + color change),
        // without over-rewarding pure-shadow edges (where chromJump ~ 0)
        const step = Math.max(-0.35, Math.min(0.7, logDiff / 26.0)) + Math.min(0.55, chromJump * 2.8);
        sideContrast += Math.min(1.0, step);

        validSamples++;
      }

      const sScore = validSamples > 0 ? alignedHits / validSamples : 0;
      sideScores.push(sScore);
      contrastScoreSum += validSamples > 0 ? Math.max(0, sideContrast / validSamples) : 0;
    }

    const sortedSides = sideScores.slice().sort((a, b) => a - b);
    const meanSide = (sortedSides[0] + sortedSides[1] + sortedSides[2] + sortedSides[3]) * 0.25;
    // Soft-min penalizes hallucinating an edge across blank paper
    const edgeScore = 0.52 * meanSide + 0.28 * sortedSides[1] + 0.20 * sortedSides[0];
    const contrastScore = contrastScoreSum * 0.25;

    // Geometric prior: favor fuller rectangular sheets over shadow-clipped sub-regions
    const areaPrior =
      val.areaRatio >= 0.35 && val.areaRatio <= 0.92
        ? 1.0
        : val.areaRatio < 0.35
          ? 0.45 + 0.55 * (val.areaRatio / 0.35)
          : 0.9;
    const anglePrior = 1.0 - Math.max(0, Math.max(val.minAngleCos, -val.maxAngleCos) - 0.30) * 0.65;

    const total = edgeScore * 0.54 + contrastScore * 0.22 + areaPrior * 0.14 + anglePrior * 0.10;
    return { total, edgeScore, contrastScore, sideScores };
  }

  /**
   * Refine a winning quad by snapping each of the 4 sides along local aligned gradient peaks.
   */
  function refineQuadByLineSnap(quad, edges, w, h) {
    const pts = [quad.tl, quad.tr, quad.br, quad.bl];
    const { gx, gy, nms } = edges;
    const fittedLines = [];

    for (let s = 0; s < 4; s++) {
      const a = pts[s];
      const b = pts[(s + 1) % 4];
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const len = Math.hypot(ex, ey);
      const nx = -ey / len;
      const ny = ex / len;

      const snapped = [];
      const steps = 22;
      for (let k = 2; k <= steps - 2; k++) {
        const t = k / steps;
        const sx = a.x + ex * t;
        const sy = a.y + ey * t;
        if (sx < 3 || sx >= w - 3 || sy < 3 || sy >= h - 3) continue;

        let bestScore = 0;
        let bestPt = null;
        for (let off = -7; off <= 7; off++) {
          const px = Math.round(sx + nx * off);
          const py = Math.round(sy + ny * off);
          if (px < 1 || px >= w - 1 || py < 1 || py >= h - 1) continue;
          const idx = py * w + px;
          const m = nms[idx];
          if (m > 10) {
            const align = Math.abs((gx[idx] * nx + gy[idx] * ny) / m);
            if (align > 0.72) {
              const sc = m * align * (1 - Math.abs(off) * 0.03);
              if (sc > bestScore) {
                bestScore = sc;
                bestPt = { x: px, y: py, w: m };
              }
            }
          }
        }
        if (bestPt) snapped.push(bestPt);
      }

      if (snapped.length < 6) {
        // Keep original line equation
        const rho = nx * a.x + ny * a.y;
        fittedLines.push({ nx, ny, rho });
        continue;
      }

      // Weighted Total Least Squares (2D PCA) for line normal & offset
      let sw = 0;
      let mx = 0;
      let my = 0;
      for (const p of snapped) {
        sw += p.w;
        mx += p.x * p.w;
        my += p.y * p.w;
      }
      mx /= sw;
      my /= sw;

      let cxx = 0;
      let cyy = 0;
      let cxy = 0;
      for (const p of snapped) {
        const dx = p.x - mx;
        const dy = p.y - my;
        cxx += p.w * dx * dx;
        cyy += p.w * dy * dy;
        cxy += p.w * dx * dy;
      }

      // Eigenvector corresponding to smallest eigenvalue of [[cxx, cxy], [cxy, cyy]]
      const theta = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
      // Tangent vector is (cos theta, sin theta); normal is (-sin theta, cos theta)
      let fnx = -Math.sin(theta);
      let fny = Math.cos(theta);
      if (fnx * nx + fny * ny < 0) {
        fnx = -fnx;
        fny = -fny;
      }
      // Reject wild orientation drift (>12 deg from initial edge)
      if (fnx * nx + fny * ny < 0.978) {
        const rho = nx * a.x + ny * a.y;
        fittedLines.push({ nx, ny, rho });
      } else {
        const rho = fnx * mx + fny * my;
        fittedLines.push({ nx: fnx, ny: fny, rho });
      }
    }

    const intersect = (l1, l2) => {
      const det = l1.nx * l2.ny - l2.nx * l1.ny;
      if (Math.abs(det) < 0.25) return null;
      return {
        x: (l1.rho * l2.ny - l2.rho * l1.ny) / det,
        y: (l1.nx * l2.rho - l2.nx * l1.rho) / det,
      };
    };

    const tl = intersect(fittedLines[3], fittedLines[0]);
    const tr = intersect(fittedLines[0], fittedLines[1]);
    const br = intersect(fittedLines[1], fittedLines[2]);
    const bl = intersect(fittedLines[2], fittedLines[3]);
    if (!tl || !tr || !br || !bl) return quad;

    const refined = orderQuadPoints([tl, tr, br, bl]);
    const val = validateQuad(refined, w, h);
    return val.valid ? refined : quad;
  }

  /**
   * Main Document Boundary Detection API
   * @param {HTMLCanvasElement|HTMLImageElement|HTMLVideoElement} source
   * @param {number} [workMaxDim=420]
   * @returns {{ quad: {tl,tr,br,bl}, confidence: number, method: string, elapsedMs: number }}
   */
  function detectDocumentQuad(source, workMaxDim = 260) {
    const t0 = performance.now();
    try {
      const srcW = source.videoWidth || source.naturalWidth || source.width;
      const srcH = source.videoHeight || source.naturalHeight || source.height;
      if (!srcW || !srcH) {
        return {
          quad: defaultInsetQuad(0.06),
          confidence: 0,
          method: "inset-fallback",
          elapsedMs: 0,
        };
      }

      const scale = Math.min(1, workMaxDim / Math.max(srcW, srcH));
      const w = Math.max(48, Math.round(srcW * scale));
      const h = Math.max(48, Math.round(srcH * scale));

      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(source, 0, 0, w, h);
      const rgba = ctx.getImageData(0, 0, w, h).data;
      // Release temp canvas immediately
      canvas.width = 0;
      canvas.height = 0;

      const n = w * h;
      const rArr = new Uint8Array(n);
      const gArr = new Uint8Array(n);
      const bArr = new Uint8Array(n);
      const lumaArr = new Uint8Array(n);

      for (let i = 0, p = 0; i < n; i++, p += 4) {
        const r = rgba[p];
        const g = rgba[p + 1];
        const b = rgba[p + 2];
        rArr[i] = r;
        gArr[i] = g;
        bArr[i] = b;
        lumaArr[i] = (r * 77 + g * 150 + b * 29) >> 8;
      }

      // Suppress printed/handwritten interior ink via morphological closing (shared scratch buffers)
      const closeR = Math.max(2, Math.round(Math.min(w, h) * 0.009));
      const morphTmp = new Uint8Array(n);
      const morphDil = new Uint8Array(n);
      const morphOut = new Uint8Array(n);
      const morphIdxQ = new Int32Array(Math.max(w, h) + 2);

      const closedR = new Uint8Array(n);
      const closedG = new Uint8Array(n);
      const closedB = new Uint8Array(n);
      const closedLuma = new Uint8Array(n);

      morphClose(rArr, w, h, closeR, morphTmp, morphDil, morphOut, morphIdxQ);
      gaussian3x3(morphOut, w, h, closedR);
      morphClose(gArr, w, h, closeR, morphTmp, morphDil, morphOut, morphIdxQ);
      gaussian3x3(morphOut, w, h, closedG);
      morphClose(bArr, w, h, closeR, morphTmp, morphDil, morphOut, morphIdxQ);
      gaussian3x3(morphOut, w, h, closedB);
      morphClose(lumaArr, w, h, closeR, morphTmp, morphDil, morphOut, morphIdxQ);
      gaussian3x3(morphOut, w, h, closedLuma);

      const edges = computeEdgeMaps(closedR, closedG, closedB, closedLuma, w, h);

      const contourCandidates = generateContourCandidates(
        closedR,
        closedG,
        closedB,
        closedLuma,
        w,
        h,
      );
      const houghCandidates = generateHoughCandidates(edges, w, h);

      const allCandidates = contourCandidates.concat(houghCandidates);

      let bestCandidate = null;
      let bestResult = { total: -1, edgeScore: 0 };

      for (const cand of allCandidates) {
        const res = scoreQuad(cand.quad, edges, closedR, closedG, closedB, closedLuma, w, h);
        if (res.total > bestResult.total) {
          bestResult = res;
          bestCandidate = cand;
        }
      }

      // Fallback inset quad if low confidence or nothing detected
      if (!bestCandidate || bestResult.edgeScore < 0.14) {
        const inset = defaultInsetQuad(0.06);
        return {
          quad: inset,
          confidence: Math.max(0, Math.min(1, bestResult.edgeScore || 0.1)),
          method: "inset-fallback",
          elapsedMs: Math.round(performance.now() - t0),
        };
      }

      // Refine winning quad via normal edge snapping
      const snapped = refineQuadByLineSnap(bestCandidate.quad, edges, w, h);
      const snappedRes = scoreQuad(snapped, edges, closedR, closedG, closedB, closedLuma, w, h);
      const finalQuadPx = snappedRes.total >= bestResult.total ? snapped : bestCandidate.quad;
      const finalScore = Math.max(bestResult.total, snappedRes.total);

      const normQuad = clampQuadNormalized(finalQuadPx, w, h);
      const ordered = orderQuadPoints([normQuad.tl, normQuad.tr, normQuad.br, normQuad.bl]);

      return {
        quad: ordered,
        confidence: Math.max(0, Math.min(1, Number((finalScore * 1.35).toFixed(2)))),
        method: bestCandidate.source,
        elapsedMs: Math.round(performance.now() - t0),
      };
    } catch (err) {
      console.warn("[PDFScan] Edge detection fallback:", err);
      return {
        quad: defaultInsetQuad(0.06),
        confidence: 0,
        method: "inset-fallback",
        elapsedMs: Math.round(performance.now() - t0),
      };
    }
  }

  /**
   * Check whether a normalized quad [tl, tr, br, bl] is strictly convex with minimum area.
   */
  function isNormalizedQuadConvex(quad, minArea = 0.008) {
    if (!quad) return false;
    const pts = [quad.tl, quad.tr, quad.br, quad.bl];
    for (let i = 0; i < 4; i++) {
      const p0 = pts[i];
      const p1 = pts[(i + 1) % 4];
      const p2 = pts[(i + 2) % 4];
      const cross = (p1.x - p0.x) * (p2.y - p1.y) - (p1.y - p0.y) * (p2.x - p1.x);
      if (cross <= 0.0008) return false;
    }
    let area = 0;
    for (let i = 0; i < 4; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % 4];
      area += a.x * b.y - b.x * a.y;
    }
    return Math.abs(area) * 0.5 >= minArea;
  }

  PDFScan.edgeDetector = {
    detectDocumentQuad,
    orderQuadPoints,
    defaultInsetQuad,
    isNormalizedQuadConvex,
    morph1DPass,
  };
})();
