/**
 * PDFMaster - Scan PDF (Doc Scanner & Shadow Removal Studio)
 * Module: camera.js
 * Live In-Browser Camera Document Viewfinder:
 *  - Real-time live page boundary tracking overlay
 *  - Optional Steady Auto-Capture mode with configurable delay
 *  - Torch/Flash toggle, Grid overlay
 *  - Clean stream teardown + seamless fallback to native camera/upload
 */
(function () {
  "use strict";

  window.PDFScan = window.PDFScan || {};
  const PDFScan = window.PDFScan;
  const DOM = PDFScan.DOM;

  const cam = {
    isOpen: false,
    stream: null,
    streamToken: 0,
    torchOn: false,
    torchSupported: false,
    gridOn: true,
    autoCapture: false,
    autoCaptureDelayMs: 2000,
    detectTimer: null,
    lastQuad: null,
    steadyCount: 0,
    steadySince: 0,
    capturedInSession: 0,
    isCapturing: false,
    lastCaptureAt: 0,
  };

  function clearEdgeOverlay() {
    const overlay = DOM.cameraEdgeOverlay;
    if (!overlay) return;
    try {
      const ctx = overlay.getContext("2d");
      if (ctx && overlay.width && overlay.height) {
        ctx.clearRect(0, 0, overlay.width, overlay.height);
      }
    } catch (_) {}
  }

  function stopStream() {
    cam.streamToken++;
    if (cam.detectTimer) {
      clearTimeout(cam.detectTimer);
      cam.detectTimer = null;
    }
    if (cam.stream) {
      try {
        cam.stream.getTracks().forEach((t) => t.stop());
      } catch (_) {}
      cam.stream = null;
    }
    if (DOM.cameraVideo) {
      DOM.cameraVideo.srcObject = null;
    }
    clearEdgeOverlay();
    cam.torchOn = false;
    cam.torchSupported = false;
    if (DOM.cameraTorchBtn) {
      DOM.cameraTorchBtn.classList.remove("active");
      DOM.cameraTorchBtn.style.display = "none";
    }
  }

  function updateCameraBadges() {
    if (DOM.cameraDoneBadge) {
      DOM.cameraDoneBadge.textContent = String(cam.capturedInSession);
      DOM.cameraDoneBadge.style.display = cam.capturedInSession > 0 ? "inline-flex" : "none";
    }
    if (DOM.cameraDoneBtn) {
      DOM.cameraDoneBtn.style.display = cam.capturedInSession > 0 ? "inline-flex" : "none";
    }
  }

  function setStatusPill(text, tone = "neutral") {
    const el = DOM.cameraStatusPill;
    if (!el) return;
    el.textContent = text;
    el.dataset.tone = tone;
  }

  function quadMovementDelta(q1, q2) {
    if (!q1 || !q2) return 1;
    let sum = 0;
    for (const k of ["tl", "tr", "br", "bl"]) {
      sum += Math.hypot(q1[k].x - q2[k].x, q1[k].y - q2[k].y);
    }
    return sum * 0.25;
  }

  /** Compute the rendered `object-fit: contain` bounds of a video element. */
  function computeContainedRect(videoWidth, videoHeight, cw, ch) {
    if (!videoWidth || !videoHeight || !cw || !ch) {
      return { x: 0, y: 0, width: cw, height: ch };
    }
    const vRatio = videoWidth / videoHeight;
    const cRatio = cw / ch;
    if (vRatio > cRatio) {
      const width = cw;
      const height = cw / vRatio;
      return { x: 0, y: (ch - height) / 2, width, height };
    }
    const height = ch;
    const width = ch * vRatio;
    return { x: (cw - width) / 2, y: 0, width, height };
  }

  /** Fit the 3x3 guide grid strictly over the active camera feed rectangle. */
  function syncGuideGridRect() {
    const grid = DOM.cameraGuideGrid;
    const video = DOM.cameraVideo;
    if (!grid) return;

    const videoHidden = !video || video.style.display === "none";
    if (!cam.gridOn || videoHidden) {
      grid.style.display = "none";
      return;
    }

    grid.style.display = "block";
    const viewport = video.parentElement;
    const vpRect = viewport ? viewport.getBoundingClientRect() : video.getBoundingClientRect();
    const vidRect = video.getBoundingClientRect();
    if (!vidRect.width || !vidRect.height) return;

    const contained = computeContainedRect(
      video.videoWidth,
      video.videoHeight,
      vidRect.width,
      vidRect.height,
    );
    grid.style.left = `${(vidRect.left - vpRect.left + contained.x).toFixed(2)}px`;
    grid.style.top = `${(vidRect.top - vpRect.top + contained.y).toFixed(2)}px`;
    grid.style.width = `${contained.width.toFixed(2)}px`;
    grid.style.height = `${contained.height.toFixed(2)}px`;
  }

  function drawLiveOverlay(detection) {
    const video = DOM.cameraVideo;
    const overlay = DOM.cameraEdgeOverlay;
    if (!video || !overlay || !video.videoWidth || !video.videoHeight) return;

    const rect = video.getBoundingClientRect();
    const cw = Math.max(100, Math.round(rect.width));
    const ch = Math.max(100, Math.round(rect.height));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    if (overlay.width !== Math.round(cw * dpr) || overlay.height !== Math.round(ch * dpr)) {
      overlay.width = Math.round(cw * dpr);
      overlay.height = Math.round(ch * dpr);
      overlay.style.width = cw + "px";
      overlay.style.height = ch + "px";
    }

    const ctx = overlay.getContext("2d");
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    if (!detection || detection.method === "inset-fallback" || detection.confidence < 0.24) {
      cam.steadyCount = 0;
      cam.steadySince = 0;
      cam.lastQuad = null;
      setStatusPill("Point camera at document — edges auto-track", "neutral");
      ctx.restore();
      return;
    }

    // Compute object-fit: contain viewport rectangle inside video element
    const { x: rx, y: ry, width: rw, height: rh } = computeContainedRect(
      video.videoWidth,
      video.videoHeight,
      cw,
      ch,
    );

    const q = detection.quad;
    const map = (p) => ({ x: rx + p.x * rw, y: ry + p.y * rh });
    const tl = map(q.tl);
    const tr = map(q.tr);
    const br = map(q.br);
    const bl = map(q.bl);

    // Smooth subtle polygon highlight
    ctx.beginPath();
    ctx.moveTo(tl.x, tl.y);
    ctx.lineTo(tr.x, tr.y);
    ctx.lineTo(br.x, br.y);
    ctx.lineTo(bl.x, bl.y);
    ctx.closePath();

    const isSteady = cam.lastQuad && quadMovementDelta(cam.lastQuad, q) < 0.022;
    if (isSteady) {
      cam.steadyCount++;
    } else {
      cam.steadyCount = 0;
    }
    cam.lastQuad = q;

    const locked = cam.steadyCount >= 3;
    ctx.fillStyle = locked ? "rgba(16, 185, 129, 0.16)" : "rgba(232, 55, 42, 0.14)";
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = locked ? "#10b981" : "#e8372a";
    ctx.stroke();

    for (const pt of [tl, tr, br, bl]) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = locked ? "#10b981" : "#e8372a";
      ctx.stroke();
    }

    if (cam.autoCapture) {
      const sinceLastCapture = Date.now() - cam.lastCaptureAt;
      if (sinceLastCapture < 1000) {
        cam.steadySince = 0;
        setStatusPill("Preparing next auto-capture…", "neutral");
      } else if (isSteady) {
        if (!cam.steadySince) cam.steadySince = Date.now();
        const remainingMs = cam.autoCaptureDelayMs - (Date.now() - cam.steadySince);
        if (remainingMs <= 0 && cam.steadyCount >= 2) {
          setStatusPill("Document locked — capturing…", "ready");
          cam.steadySince = 0;
          ctx.restore();
          captureFrame();
          return;
        }
        const secsLeft = Math.max(1, Math.ceil(remainingMs / 1000));
        setStatusPill(`Hold steady — capturing in ${secsLeft}s…`, "ready");
      } else {
        cam.steadySince = 0;
        setStatusPill("Align document inside frame", "neutral");
      }
    } else {
      cam.steadySince = 0;
      setStatusPill(
        locked ? "Page edges locked — tap shutter" : "Page detected — tap shutter",
        locked ? "ready" : "neutral",
      );
    }

    ctx.restore();
  }

  function startDetectionLoop(token = cam.streamToken) {
    if (cam.detectTimer) {
      clearTimeout(cam.detectTimer);
      cam.detectTimer = null;
    }
    const tick = () => {
      cam.detectTimer = null;
      if (!cam.isOpen || token !== cam.streamToken) return;
      if (!cam.isCapturing && DOM.cameraVideo && DOM.cameraVideo.readyState >= 2) {
        try {
          const res = PDFScan.edgeDetector.detectDocumentQuad(DOM.cameraVideo, 260);
          if (!cam.isOpen || token !== cam.streamToken) return;
          drawLiveOverlay(res);
        } catch (_) {}
      }
      if (cam.isOpen && token === cam.streamToken) {
        cam.detectTimer = setTimeout(tick, 150);
      }
    };
    cam.detectTimer = setTimeout(tick, 150);
  }

  function releaseUnusedStream(stream) {
    if (!stream) return;
    try {
      stream.getTracks().forEach((t) => t.stop());
    } catch (_) {}
    if (cam.stream === stream) {
      cam.stream = null;
    }
  }

  async function startCameraStream() {
    stopStream();
    const token = cam.streamToken;
    if (!cam.isOpen) return;

    if (DOM.cameraFallbackBox) DOM.cameraFallbackBox.style.display = "none";
    if (DOM.cameraVideo) DOM.cameraVideo.style.display = "block";
    syncGuideGridRect();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showCameraFallback(
        "Live camera viewfinder requires HTTPS or a supported browser. Use Native Camera or Upload Photo instead.",
      );
      return;
    }

    setStatusPill("Starting camera…", "neutral");

    try {
      const constraints = {
        audio: false,
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      if (!cam.isOpen || token !== cam.streamToken) {
        releaseUnusedStream(stream);
        return;
      }

      cam.stream = stream;
      if (DOM.cameraVideo) {
        DOM.cameraVideo.srcObject = stream;
        await DOM.cameraVideo.play().catch(() => {});
        if (!cam.isOpen || token !== cam.streamToken) {
          releaseUnusedStream(stream);
          return;
        }
        syncGuideGridRect();
      }

      // Check torch capability
      const track = stream.getVideoTracks()[0];
      if (track && typeof track.getCapabilities === "function") {
        const caps = track.getCapabilities();
        cam.torchSupported = Boolean(caps && caps.torch);
      }
      if (DOM.cameraTorchBtn) {
        DOM.cameraTorchBtn.style.display = cam.torchSupported ? "inline-flex" : "none";
      }

      setStatusPill("Point camera at document", "neutral");
      startDetectionLoop(token);
    } catch (err) {
      if (!cam.isOpen || token !== cam.streamToken) return;
      console.warn("[PDFScan] Camera error:", err);
      const msg =
        err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError")
          ? "Camera permission was denied. Allow camera access in your browser, or take/upload a photo below."
          : "No active camera detected or permission blocked. You can still use your device camera or upload photos.";
      showCameraFallback(msg);
    }
  }

  function showCameraFallback(reason) {
    if (DOM.cameraVideo) DOM.cameraVideo.style.display = "none";
    syncGuideGridRect();
    if (DOM.cameraFallbackBox) {
      DOM.cameraFallbackBox.style.display = "flex";
      const p = DOM.cameraFallbackBox.querySelector("p");
      if (p && reason) p.textContent = reason;
    }
    setStatusPill("Camera unavailable", "warn");
  }

  async function captureFrame() {
    if (!cam.isOpen || cam.isCapturing || !DOM.cameraVideo) return;
    const video = DOM.cameraVideo;
    if (!video.videoWidth || !video.videoHeight) return;

    cam.isCapturing = true;
    cam.lastCaptureAt = Date.now();
    cam.steadyCount = 0;
    cam.steadySince = 0;

    try {
      // Visual shutter flash
      if (DOM.cameraModal) {
        DOM.cameraModal.classList.add("shutter-flash");
        setTimeout(() => DOM.cameraModal.classList.remove("shutter-flash"), 180);
      }

      const c = document.createElement("canvas");
      c.width = video.videoWidth;
      c.height = video.videoHeight;
      const ctx = c.getContext("2d");
      ctx.drawImage(video, 0, 0, c.width, c.height);

      const blob = await new Promise((resolve) => c.toBlob(resolve, "image/jpeg", 0.92));
      c.width = 0;
      c.height = 0;

      if (blob) {
        const file = new File([blob], `Scan_${Date.now()}.jpg`, { type: "image/jpeg" });
        cam.capturedInSession++;
        updateCameraBadges();
        if (PDFScan.ui && PDFScan.ui.ingestFiles) {
          await PDFScan.ui.ingestFiles([file], { keepCurrentStage: false });
        }
        PDFScan.storage.showToast(`Captured page #${cam.capturedInSession}`, "success", 2000);
      }
    } catch (err) {
      console.warn("[PDFScan] Capture error:", err);
      PDFScan.storage.showToast("Failed to capture frame. Please try again.", "error");
    } finally {
      cam.isCapturing = false;
      cam.lastCaptureAt = Date.now();
    }
  }

  async function toggleTorch() {
    if (!cam.stream || !cam.torchSupported) return;
    const track = cam.stream.getVideoTracks()[0];
    if (!track) return;
    const token = cam.streamToken;
    try {
      cam.torchOn = !cam.torchOn;
      await track.applyConstraints({ advanced: [{ torch: cam.torchOn }] });
      if (!cam.isOpen || token !== cam.streamToken) return;
      if (DOM.cameraTorchBtn) DOM.cameraTorchBtn.classList.toggle("active", cam.torchOn);
    } catch (_) {
      if (!cam.isOpen || token !== cam.streamToken) return;
      cam.torchOn = false;
      PDFScan.storage.showToast("Flash toggle not supported on this device.", "info");
    }
  }

  async function openCameraModal() {
    if (!DOM.cameraModal) return;
    cam.isOpen = true;
    cam.capturedInSession = 0;
    cam.steadyCount = 0;
    cam.steadySince = 0;
    cam.lastQuad = null;
    updateCameraBadges();
    DOM.cameraModal.classList.add("active");
    document.body.style.overflow = "hidden";
    syncGuideGridRect();
    await startCameraStream();
  }

  function closeCameraModal() {
    cam.isOpen = false;
    stopStream();
    if (DOM.cameraModal) {
      DOM.cameraModal.classList.remove("active");
      DOM.cameraModal.classList.remove("shutter-flash");
    }
    document.body.style.overflow = "";
  }

  function setAutoCaptureDelay(delayMs) {
    const parsed = Number(delayMs);
    if (!Number.isFinite(parsed) || parsed < 500) return;
    cam.autoCaptureDelayMs = parsed;
    cam.steadySince = 0;

    if (DOM.cameraAutoDelaySwitch) {
      const buttons = DOM.cameraAutoDelaySwitch.querySelectorAll("[data-delay]");
      buttons.forEach((btn) => {
        const isSelected = Number(btn.dataset.delay) === parsed;
        btn.classList.toggle("active", isSelected);
        btn.setAttribute("aria-pressed", String(isSelected));
      });
    }

    const secsLabel = `${parsed / 1000}s`;
    PDFScan.storage.showToast(`Auto-capture delay set to ${secsLabel}`, "info", 1800);
  }

  function initEvents() {
    DOM.openCameraBtn?.addEventListener("click", openCameraModal);
    DOM.addMoreCameraBtn?.addEventListener("click", openCameraModal);
    DOM.closeCameraBtn?.addEventListener("click", closeCameraModal);
    DOM.cameraDoneBtn?.addEventListener("click", closeCameraModal);

    DOM.cameraShutterBtn?.addEventListener("click", captureFrame);

    DOM.cameraTorchBtn?.addEventListener("click", toggleTorch);

    DOM.cameraGridBtn?.addEventListener("click", () => {
      cam.gridOn = !cam.gridOn;
      DOM.cameraGridBtn.classList.toggle("active", cam.gridOn);
      syncGuideGridRect();
    });

    if (DOM.cameraVideo) {
      DOM.cameraVideo.addEventListener("loadedmetadata", syncGuideGridRect);
      DOM.cameraVideo.addEventListener("resize", syncGuideGridRect);
      if (typeof ResizeObserver === "function") {
        const ro = new ResizeObserver(() => {
          if (cam.isOpen) syncGuideGridRect();
        });
        ro.observe(DOM.cameraVideo);
      }
    }
    window.addEventListener("resize", () => {
      if (cam.isOpen) syncGuideGridRect();
    });

    DOM.cameraAutoCaptureBtn?.addEventListener("click", () => {
      cam.autoCapture = !cam.autoCapture;
      cam.steadyCount = 0;
      cam.steadySince = 0;
      DOM.cameraAutoCaptureBtn.classList.toggle("active", cam.autoCapture);
      DOM.cameraAutoCaptureBtn.setAttribute("aria-pressed", String(cam.autoCapture));
      DOM.cameraAutoControl?.classList.toggle("is-auto", cam.autoCapture);
      const delaySec = cam.autoCaptureDelayMs / 1000;
      PDFScan.storage.showToast(
        cam.autoCapture
          ? `Auto-Capture enabled (${delaySec}s delay): hold steady over document`
          : "Manual shutter mode",
        "info",
        2400,
      );
    });

    DOM.cameraAutoDelaySwitch?.addEventListener("click", (e) => {
      const btn = e.target && e.target.closest ? e.target.closest("[data-delay]") : null;
      if (!btn) return;
      setAutoCaptureDelay(btn.dataset.delay);
    });

    DOM.cameraFallbackUploadBtn?.addEventListener("click", () => {
      closeCameraModal();
      DOM.fileInput?.click();
    });

    DOM.cameraFallbackNativeBtn?.addEventListener("click", () => {
      closeCameraModal();
      DOM.cameraInput?.click();
    });

    window.addEventListener("keydown", (e) => {
      if (!cam.isOpen) return;
      if (e.key === "Escape") closeCameraModal();
      else if (e.key === " " || e.key === "Enter") {
        if (e.target && e.target.closest && e.target.closest("button:not(#cameraShutterBtn)")) {
          return;
        }
        e.preventDefault();
        captureFrame();
      }
    });
  }

  PDFScan.camera = {
    initEvents,
    openCameraModal,
    closeCameraModal,
    stopStream,
    syncGuideGridRect,
  };
})();
