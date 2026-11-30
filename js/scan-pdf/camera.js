/**
 * PDFMaster - Scan PDF (Doc Scanner & Shadow Removal Studio)
 * Module: camera.js
 * Live In-Browser Camera Document Viewfinder:
 *  - Real-time live page boundary tracking overlay
 *  - Optional Steady Auto-Capture mode
 *  - Camera switch (Rear / Front), Torch/Flash toggle, Grid overlay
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
    facingMode: "environment",
    torchOn: false,
    torchSupported: false,
    gridOn: true,
    autoCapture: false,
    detectTimer: null,
    lastQuad: null,
    steadyCount: 0,
    capturedInSession: 0,
    isCapturing: false,
    lastCaptureAt: 0,
  };

  function stopStream() {
    if (cam.detectTimer) {
      clearInterval(cam.detectTimer);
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
    cam.torchOn = false;
    cam.torchSupported = false;
    if (DOM.cameraTorchBtn) DOM.cameraTorchBtn.classList.remove("active");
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
      cam.lastQuad = null;
      setStatusPill("Point camera at document — edges auto-track", "neutral");
      ctx.restore();
      return;
    }

    // Compute object-fit: contain viewport rectangle inside video element
    const vRatio = video.videoWidth / video.videoHeight;
    const cRatio = cw / ch;
    let rw, rh, rx, ry;
    if (vRatio > cRatio) {
      rw = cw;
      rh = cw / vRatio;
      rx = 0;
      ry = (ch - rh) / 2;
    } else {
      rh = ch;
      rw = ch * vRatio;
      rx = (cw - rw) / 2;
      ry = 0;
    }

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
      if (locked && Date.now() - cam.lastCaptureAt > 1800) {
        setStatusPill("Document locked — capturing…", "ready");
        ctx.restore();
        captureFrame();
        return;
      } else {
        setStatusPill(
          isSteady ? "Hold steady for auto-capture…" : "Align document inside frame",
          isSteady ? "ready" : "neutral",
        );
      }
    } else {
      setStatusPill(
        locked ? "Page edges locked — tap shutter" : "Page detected — tap shutter",
        locked ? "ready" : "neutral",
      );
    }

    ctx.restore();
  }

  function startDetectionLoop() {
    if (cam.detectTimer) clearInterval(cam.detectTimer);
    cam.detectTimer = setInterval(() => {
      if (!cam.isOpen || cam.isCapturing || !DOM.cameraVideo) return;
      if (DOM.cameraVideo.readyState < 2) return;
      try {
        const res = PDFScan.edgeDetector.detectDocumentQuad(DOM.cameraVideo, 260);
        drawLiveOverlay(res);
      } catch (_) {}
    }, 150);
  }

  async function startCameraStream() {
    stopStream();
    if (DOM.cameraFallbackBox) DOM.cameraFallbackBox.style.display = "none";
    if (DOM.cameraVideo) DOM.cameraVideo.style.display = "block";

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
          facingMode: { ideal: cam.facingMode },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      if (!cam.isOpen) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      cam.stream = stream;
      if (DOM.cameraVideo) {
        DOM.cameraVideo.srcObject = stream;
        await DOM.cameraVideo.play().catch(() => {});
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
      startDetectionLoop();
    } catch (err) {
      console.warn("[PDFScan] Camera error:", err);
      const msg =
        err && err.name === "NotAllowedError"
          ? "Camera permission was denied. Allow camera access in your browser, or take/upload a photo below."
          : "No active camera detected or permission blocked. You can still use your device camera or upload photos.";
      showCameraFallback(msg);
    }
  }

  function showCameraFallback(reason) {
    if (DOM.cameraVideo) DOM.cameraVideo.style.display = "none";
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
    }
  }

  async function toggleTorch() {
    if (!cam.stream || !cam.torchSupported) return;
    const track = cam.stream.getVideoTracks()[0];
    if (!track) return;
    try {
      cam.torchOn = !cam.torchOn;
      await track.applyConstraints({ advanced: [{ torch: cam.torchOn }] });
      if (DOM.cameraTorchBtn) DOM.cameraTorchBtn.classList.toggle("active", cam.torchOn);
    } catch (_) {
      cam.torchOn = false;
      PDFScan.storage.showToast("Flash toggle not supported on this device.", "info");
    }
  }

  async function openCameraModal() {
    if (!DOM.cameraModal) return;
    cam.isOpen = true;
    cam.capturedInSession = 0;
    cam.steadyCount = 0;
    cam.lastQuad = null;
    updateCameraBadges();
    DOM.cameraModal.classList.add("active");
    document.body.style.overflow = "hidden";
    if (DOM.cameraGuideGrid) {
      DOM.cameraGuideGrid.style.display = cam.gridOn ? "block" : "none";
    }
    await startCameraStream();
  }

  function closeCameraModal() {
    cam.isOpen = false;
    stopStream();
    if (DOM.cameraModal) DOM.cameraModal.classList.remove("active");
    document.body.style.overflow = "";
  }

  function initEvents() {
    DOM.openCameraBtn?.addEventListener("click", openCameraModal);
    DOM.addMoreCameraBtn?.addEventListener("click", openCameraModal);
    DOM.closeCameraBtn?.addEventListener("click", closeCameraModal);
    DOM.cameraDoneBtn?.addEventListener("click", closeCameraModal);

    DOM.cameraShutterBtn?.addEventListener("click", captureFrame);

    DOM.cameraSwitchBtn?.addEventListener("click", async () => {
      cam.facingMode = cam.facingMode === "environment" ? "user" : "environment";
      await startCameraStream();
    });

    DOM.cameraTorchBtn?.addEventListener("click", toggleTorch);

    DOM.cameraGridBtn?.addEventListener("click", () => {
      cam.gridOn = !cam.gridOn;
      DOM.cameraGridBtn.classList.toggle("active", cam.gridOn);
      if (DOM.cameraGuideGrid) {
        DOM.cameraGuideGrid.style.display = cam.gridOn ? "block" : "none";
      }
    });

    DOM.cameraAutoCaptureBtn?.addEventListener("click", () => {
      cam.autoCapture = !cam.autoCapture;
      cam.steadyCount = 0;
      DOM.cameraAutoCaptureBtn.classList.toggle("active", cam.autoCapture);
      PDFScan.storage.showToast(
        cam.autoCapture ? "Auto-Capture enabled: hold steady over document" : "Manual shutter mode",
        "info",
        2400,
      );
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
  };
})();
