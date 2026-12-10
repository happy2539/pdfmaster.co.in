/**
 * PDFMaster - Redact PDF: Hardware Capability Profiler & Bounded Canvas Pool
 * Tunes canvas dimensions, DPR caps, and GC yields for smooth performance on 2GB+ low-end devices.
 */
(function () {
  "use strict";

  window.PDFRedact = window.PDFRedact || {};
  const R = window.PDFRedact;

  const canvasPool = [];

  R.detectHardware = function () {
    const rawDevMem = navigator.deviceMemory;
    const cores = navigator.hardwareConcurrency || 4;
    let heapLimitMb = 0;

    if (window.performance && window.performance.memory) {
      heapLimitMb = Math.round(window.performance.memory.jsHeapSizeLimit / 1048576);
    }

    let ramGb = 4;
    if (typeof rawDevMem === "number" && rawDevMem > 0) {
      ramGb = rawDevMem;
      if (rawDevMem >= 8 && (heapLimitMb > 3500 || cores >= 12)) {
        ramGb = 16;
      }
    } else if (heapLimitMb > 3500 || cores >= 12) {
      ramGb = 16;
    } else if (heapLimitMb > 2000 || cores >= 8) {
      ramGb = 8;
    } else if (heapLimitMb > 1000 || cores >= 4) {
      ramGb = 4;
    } else {
      ramGb = 2;
    }

    if (ramGb <= 2) {
      return {
        tier: "Low-RAM",
        ramGb: ramGb,
        cores: cores,
        maxStageDpr: 1.35,
        maxCanvasDim: 1800,
        defaultExportDpi: 200,
        maxPoolCapacity: 2,
        workerFlushInterval: 2,
        interPageYieldMs: 12,
      };
    }

    if (ramGb <= 4) {
      return {
        tier: "Balanced",
        ramGb: ramGb,
        cores: cores,
        maxStageDpr: 1.75,
        maxCanvasDim: 2400,
        defaultExportDpi: 200,
        maxPoolCapacity: 4,
        workerFlushInterval: 4,
        interPageYieldMs: 4,
      };
    }

    return {
      tier: "High-Perf",
      ramGb: ramGb,
      cores: cores,
      maxStageDpr: 2.0,
      maxCanvasDim: 3200,
      defaultExportDpi: 200,
      maxPoolCapacity: 6,
      workerFlushInterval: 6,
      interPageYieldMs: 0,
    };
  };

  R.acquireCanvas = function (width, height) {
    const hw = R.state.hardware || R.detectHardware();
    let slot;
    if (canvasPool.length > 0) {
      slot = canvasPool.pop();
    } else {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { alpha: false });
      slot = { canvas: canvas, ctx: ctx };
    }

    let w = Math.max(1, Math.round(width));
    let h = Math.max(1, Math.round(height));
    const maxDim = hw.maxCanvasDim || 2400;
    if (w > maxDim || h > maxDim) {
      const ratio = Math.min(maxDim / w, maxDim / h);
      w = Math.max(1, Math.round(w * ratio));
      h = Math.max(1, Math.round(h * ratio));
    }

    if (slot.canvas.width !== w || slot.canvas.height !== h) {
      slot.canvas.width = w;
      slot.canvas.height = h;
    }
    return slot;
  };

  R.releaseCanvas = function (slot) {
    if (!slot) return;
    const hw = R.state.hardware || { maxPoolCapacity: 3 };
    if (canvasPool.length < hw.maxPoolCapacity) {
      canvasPool.push(slot);
    } else if (slot.canvas) {
      slot.canvas.width = 1;
      slot.canvas.height = 1;
    }
  };

  R.purgeCanvasPool = function () {
    while (canvasPool.length > 0) {
      const slot = canvasPool.pop();
      if (slot && slot.canvas) {
        slot.canvas.width = 1;
        slot.canvas.height = 1;
      }
    }
  };

  R.isMemoryPressured = function () {
    try {
      const m = window.performance && window.performance.memory;
      if (!m || !m.jsHeapSizeLimit) return false;
      return m.usedJSHeapSize / m.jsHeapSizeLimit > 0.72;
    } catch (_) {
      return false;
    }
  };
})();
