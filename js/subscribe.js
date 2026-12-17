// ===== THEME =====
const root = document.documentElement;
const themeBtn = document.getElementById("themeToggle");
const THEME_KEY = "pdfmaster-theme";

const sunSVG = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>`;
const moonSVG = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;

function applyTheme(theme) {
  const next = theme === "dark" ? "dark" : "light";
  root.setAttribute("data-theme", next);
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch (_) {}
  if (themeBtn) {
    themeBtn.innerHTML = next === "dark" ? sunSVG : moonSVG;
    themeBtn.setAttribute(
      "aria-label",
      next === "dark" ? "Switch to light mode" : "Switch to dark mode",
    );
  }
}

window.PDFMasterApplyTheme = applyTheme;

(function () {
  const initial =
    root.getAttribute("data-theme") ||
    localStorage.getItem(THEME_KEY) ||
    "light";
  applyTheme(initial);
})();

if (themeBtn) {
  themeBtn.addEventListener("click", () => {
    try {
      sessionStorage.setItem("pdfmaster_user_toggled_theme", "true");
    } catch (_) {}
    applyTheme(root.getAttribute("data-theme") === "dark" ? "light" : "dark");
  });
}

// ===== HAMBURGER =====
const hamburger = document.getElementById("hamburger");
const mobileMenu = document.getElementById("mobileMenu");
hamburger.addEventListener("click", () => {
  const open = mobileMenu.classList.toggle("open");
  hamburger.classList.toggle("open", open);
  hamburger.setAttribute("aria-expanded", open);
});

// ===== BACK TO TOP =====
const btt = document.getElementById("btt");
window.addEventListener(
  "scroll",
  () => {
    btt.classList.toggle("show", window.scrollY > 400);
  },
  { passive: true },
);
btt.addEventListener("click", () =>
  window.scrollTo({ top: 0, behavior: "smooth" }),
);

// ===== WORKER ENDPOINTS & PANELS =====
const WORKER_BASE_URL = "https://email-collector.gamingwithhappy39.workers.dev";
const SUBSCRIBE_ENDPOINT = `${WORKER_BASE_URL}/subscribe`;
const VERIFY_ENDPOINT = `${WORKER_BASE_URL}/verify`;
const UNSUBSCRIBE_PREVIEW_ENDPOINT = `${WORKER_BASE_URL}/unsubscribe/preview`;
const UNSUBSCRIBE_ENDPOINT = `${WORKER_BASE_URL}/unsubscribe`;

const formPanel = document.getElementById("subscribeFormPanel");
const pendingPanel = document.getElementById("pendingVerifyPanel");
const verifyPanel = document.getElementById("verifyStatusPanel");

const formRenderedAt = Date.now();
let turnstileWidgetId = null;
let turnstileToken = "";

// ===== OPTIONAL TURNSTILE INTEGRATION (if data-sitekey configured) =====
function initOptionalTurnstile() {
  const container = document.getElementById("turnstileContainer");
  if (!container) return;
  const siteKey =
    (container.getAttribute("data-sitekey") || "").trim() ||
    (window.PDFMASTER_TURNSTILE_SITEKEY || "").trim();
  if (!siteKey) return;

  container.hidden = false;

  function renderWidget() {
    if (typeof window.turnstile === "undefined") {
      setTimeout(renderWidget, 200);
      return;
    }
    if (turnstileWidgetId !== null) return;
    try {
      turnstileWidgetId = window.turnstile.render("#turnstileContainer", {
        sitekey: siteKey,
        theme: "auto",
        callback: (tok) => {
          turnstileToken = tok || "";
        },
        "expired-callback": () => {
          turnstileToken = "";
        },
        "error-callback": () => {
          turnstileToken = "";
        },
      });
    } catch (_) {}
  }

  if (typeof window.turnstile === "undefined") {
    const script = document.createElement("script");
    script.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.onload = renderWidget;
    document.head.appendChild(script);
  } else {
    renderWidget();
  }
}

initOptionalTurnstile();

// ===== UI HELPERS =====
function showPanel(panelName) {
  if (formPanel) formPanel.hidden = panelName !== "form";
  if (pendingPanel) pendingPanel.hidden = panelName !== "pending";
  if (verifyPanel) verifyPanel.hidden = panelName !== "verify";
}

function showAlert(msg) {
  const el = document.getElementById("formAlert");
  document.getElementById("formAlertMsg").textContent = msg;
  el.classList.add("show");
}

function hideAlert() {
  document.getElementById("formAlert").classList.remove("show");
}

function setError(fieldId, errId, show) {
  const fieldEl = document.getElementById(fieldId);
  const errEl = document.getElementById(errId);
  if (fieldEl) fieldEl.classList.toggle("error", show);
  if (errEl) errEl.classList.toggle("show", show);
}

function isValidNameClient(v) {
  if (!v || v.length > 60) return false;
  return !/[<>]|https?:\/\/|www\./i.test(v);
}

function validateEmail(v) {
  if (!v || v.length > 254 || v.includes("..")) return false;
  return /^[^\s@<>()[\]\\,;:\"]+@[^\s@<>()[\]\\,;:\"]+\.[^\s@<>()[\]\\,;:\"]{2,}$/.test(
    v,
  );
}

function validateMobileClient(v) {
  if (!v) return true;
  if (v.length > 20 || !/^[+\d\s().-]+$/.test(v)) return false;
  const digits = v.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}

function resetFormInputs() {
  ["firstName", "lastName", "email", "mobile", "hpCheckField"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  const useCaseEl = document.getElementById("useCase");
  if (useCaseEl) useCaseEl.value = "";
  setError("firstName", "firstNameErr", false);
  setError("email", "emailErr", false);
  setError("mobile", "mobileErr", false);
  hideAlert();
  if (turnstileWidgetId !== null && typeof window.turnstile !== "undefined") {
    try {
      window.turnstile.reset(turnstileWidgetId);
    } catch (_) {}
  }
  turnstileToken = "";
}

window.addEventListener("pageshow", () => {
  const hpEl = document.getElementById("hpCheckField");
  if (hpEl) hpEl.value = "";
});

// ===== VERIFICATION & UNSUBSCRIBE POPUP HANDLERS =====
const tokenMemory = { verify: "", unsub: "" };

function extractTokenFromPage(paramName, globalKey, memKey) {
  if (window[globalKey]) {
    tokenMemory[memKey] = String(window[globalKey]).trim();
    try {
      delete window[globalKey];
    } catch (_) {
      window[globalKey] = "";
    }
    return tokenMemory[memKey];
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const token = (params.get(paramName) || "").trim();
    if (token) {
      tokenMemory[memKey] = token;
      params.delete(paramName);
      const qs = params.toString();
      const cleanUrl =
        window.location.pathname + (qs ? "?" + qs : "") + window.location.hash;
      window.history.replaceState(null, "", cleanUrl);
    }
  } catch (_) {}
  return tokenMemory[memKey];
}

async function postTokenJson(endpoint, token) {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  let data = {};
  try {
    const parsed = await res.json();
    if (parsed && typeof parsed === "object") data = parsed;
  } catch (_) {}
  return { res, data };
}

function setVerifyPanelState({
  loading = false,
  badge = "",
  title = "",
  desc = "",
  showActions = false,
  canRetry = false,
}) {
  const iconWrap = document.getElementById("verifyIconWrap");
  const spinner = document.getElementById("verifySpinner");
  const errIcon = document.getElementById("verifyErrIcon");
  const badgeEl = document.getElementById("verifyStatusBadge");
  const titleEl = document.getElementById("verifyStatusTitle");
  const descEl = document.getElementById("verifyStatusDesc");
  const actionsEl = document.getElementById("verifyStatusActions");
  const retryBtn = document.getElementById("retryVerifyBtn");

  if (iconWrap) iconWrap.classList.toggle("is-error", !loading);
  if (spinner) spinner.hidden = !loading;
  if (errIcon) errIcon.hidden = loading;
  if (badgeEl) badgeEl.textContent = badge;
  if (titleEl) titleEl.textContent = title;
  if (descEl) descEl.textContent = desc;
  if (actionsEl) actionsEl.hidden = !showActions;
  if (retryBtn) retryBtn.hidden = !canRetry;
}

async function runEmailVerification(token) {
  if (!token) return;
  showPanel("verify");
  prefetchThankYouPage();

  setVerifyPanelState({
    loading: true,
    badge: "Verifying Email",
    title: "Confirming Your Subscription…",
    desc: "Please wait a moment while we verify your link and activate your subscription.",
    showActions: false,
  });

  try {
    const { res, data } = await postTokenJson(VERIFY_ENDPOINT, token);

    if (res.ok && data.success && data.verified) {
      tokenMemory.verify = "";
      const thankYouTarget = window.location.pathname.endsWith(".html")
        ? "/thank-you.html"
        : "/thank-you";
      window.location.href = thankYouTarget;
      return;
    }

    const canRetry = res.status >= 500;
    if (!canRetry) {
      tokenMemory.verify = "";
    }
    setVerifyPanelState({
      loading: false,
      badge: "Verification Failed",
      title: "Unable to Verify Link",
      desc:
        data.message ||
        "This verification link is invalid or has expired. Please subscribe again.",
      showActions: true,
      canRetry,
    });
  } catch (_) {
    setVerifyPanelState({
      loading: false,
      badge: "Connection Issue",
      title: "Verification Interrupted",
      desc: "A network error occurred while verifying your email. Please try again.",
      showActions: true,
      canRetry: true,
    });
  }
}

document.getElementById("retryVerifyBtn")?.addEventListener("click", () => {
  if (tokenMemory.verify) {
    runEmailVerification(tokenMemory.verify);
  } else {
    showPanel("form");
  }
});

document.getElementById("backToSubscribeBtn")?.addEventListener("click", () => {
  tokenMemory.verify = "";
  resetFormInputs();
  showPanel("form");
});

// ===== CENTERED UNSUBSCRIBE CONFIRMATION POP-UP MODAL =====
let savedBodyOverflow = "";
let savedBodyPaddingRight = "";
let unsubModalBusy = false;
let unsubMaskedEmailCache = "";
let unsubRetryMode = "";

function openUnsubModal() {
  const backdrop = document.getElementById("unsubModalBackdrop");
  const modal = document.getElementById("unsubModal");
  if (!backdrop) return;
  if (backdrop.hidden) {
    const scrollbarW =
      window.innerWidth -
      (document.documentElement?.clientWidth || window.innerWidth);
    if (document.body?.style) {
      savedBodyOverflow = document.body.style.overflow || "";
      savedBodyPaddingRight = document.body.style.paddingRight || "";
      if (scrollbarW > 0) {
        document.body.style.paddingRight = `${scrollbarW}px`;
      }
      document.body.style.overflow = "hidden";
    }
    backdrop.hidden = false;
  }
  if (modal && typeof modal.focus === "function") {
    modal.focus({ preventScroll: true });
  }
}

function closeUnsubModal() {
  if (unsubModalBusy) return;
  const backdrop = document.getElementById("unsubModalBackdrop");
  if (!backdrop || backdrop.hidden) return;
  backdrop.hidden = true;
  if (document.body?.style) {
    document.body.style.overflow = savedBodyOverflow;
    document.body.style.paddingRight = savedBodyPaddingRight;
  }
  tokenMemory.unsub = "";
  unsubMaskedEmailCache = "";
  unsubRetryMode = "";
}

function setUnsubModalState({
  mode = "loading",
  badge = "",
  title = "",
  desc = "",
  maskedEmail = "",
  note = "",
  showActions = false,
  showConfirm = false,
  deleting = false,
  showExplore = false,
  canRetry = false,
  retryLabel = "Try Again",
  cancelLabel = "Cancel",
}) {
  const iconWrap = document.getElementById("unsubModalIconWrap");
  const spinner = document.getElementById("unsubModalSpinner");
  const confirmIcon = document.getElementById("unsubConfirmIcon");
  const okIcon = document.getElementById("unsubOkIcon");
  const errIcon = document.getElementById("unsubErrIcon");
  const badgeEl = document.getElementById("unsubModalBadge");
  const titleEl = document.getElementById("unsubModalTitle");
  const descEl = document.getElementById("unsubModalDesc");
  const emailPill = document.getElementById("unsubEmailPill");
  const maskedEmailEl = document.getElementById("unsubMaskedEmail");
  const noteEl = document.getElementById("unsubModalNote");
  const actionsEl = document.getElementById("unsubModalActions");
  const confirmBtn = document.getElementById("confirmUnsubBtn");
  const confirmBtnText = document.getElementById("confirmUnsubBtnText");
  const exploreBtn = document.getElementById("unsubExploreBtn");
  const retryBtn = document.getElementById("retryUnsubModalBtn");
  const retryText = document.getElementById("retryUnsubModalBtnText");
  const cancelBtn = document.getElementById("cancelUnsubBtn");
  const closeBtn = document.getElementById("closeUnsubModalBtn");

  const isLoading = mode === "loading";
  const isConfirm = mode === "confirm";
  const isSuccess = mode === "success";
  const isError = mode === "error";

  if (iconWrap) {
    iconWrap.classList.toggle("is-error", isError);
    iconWrap.classList.toggle("is-success", isSuccess);
  }
  if (spinner) spinner.hidden = !isLoading;
  if (confirmIcon) confirmIcon.hidden = !isConfirm;
  if (okIcon) okIcon.hidden = !isSuccess;
  if (errIcon) errIcon.hidden = !isError;
  if (badgeEl) {
    badgeEl.textContent = badge;
    badgeEl.classList.toggle("is-success", isSuccess);
  }
  if (titleEl) titleEl.textContent = title;
  if (descEl) descEl.textContent = desc;
  if (emailPill && maskedEmailEl) {
    maskedEmailEl.textContent = maskedEmail;
    emailPill.hidden = !maskedEmail;
  }
  if (noteEl) {
    noteEl.textContent = note;
    noteEl.hidden = !note;
  }
  if (actionsEl) actionsEl.hidden = !showActions;
  if (confirmBtn) {
    confirmBtn.hidden = !showConfirm;
    confirmBtn.disabled = deleting;
    confirmBtn.classList.toggle("loading", deleting);
  }
  if (confirmBtnText) {
    confirmBtnText.textContent = deleting
      ? "Unsubscribing…"
      : "Yes, Unsubscribe";
  }
  if (exploreBtn) exploreBtn.hidden = !showExplore;
  if (retryBtn) retryBtn.hidden = !canRetry;
  if (retryText) retryText.textContent = retryLabel;
  if (cancelBtn) {
    cancelBtn.textContent = cancelLabel;
    cancelBtn.disabled = deleting;
  }
  if (closeBtn) closeBtn.disabled = deleting;
}

async function openUnsubscribeConfirmModal(token) {
  if (!token) return;
  openUnsubModal();
  unsubRetryMode = "";
  setUnsubModalState({
    mode: "loading",
    badge: "Unsubscribe Request",
    title: "Loading Your Preferences…",
    desc: "Please wait a moment while we verify your unsubscribe link.",
    showActions: true,
    cancelLabel: "Cancel",
  });

  try {
    const { res, data } = await postTokenJson(
      UNSUBSCRIBE_PREVIEW_ENDPOINT,
      token,
    );

    if (res.ok && data.success && data.maskedEmail) {
      unsubMaskedEmailCache = String(data.maskedEmail);
      setUnsubModalState({
        mode: "confirm",
        badge: "Confirm Opt-Out",
        title: "Unsubscribe from PDFMaster?",
        desc: "Click confirm below to permanently stop newsletter emails and erase subscriber details for:",
        maskedEmail: unsubMaskedEmailCache,
        note: "One-click guarantee: Confirming immediately erases your details from our active list — no login or survey required.",
        showActions: true,
        showConfirm: true,
        cancelLabel: "Cancel",
      });
      return;
    }

    const canRetry = res.status >= 500;
    if (!canRetry) {
      tokenMemory.unsub = "";
    } else {
      unsubRetryMode = "preview";
    }
    setUnsubModalState({
      mode: "error",
      badge: "Unsubscribe Failed",
      title: "Unable to Verify Link",
      desc:
        data.message ||
        "This unsubscribe link is invalid or has already been used.",
      note: !canRetry
        ? 'Already unsubscribed earlier or still receiving emails? Email support@pdfmaster.co.in with subject "Unsubscribe".'
        : "",
      showActions: true,
      canRetry,
      retryLabel: "Try Again",
      cancelLabel: "Close",
    });
  } catch (_) {
    unsubRetryMode = "preview";
    setUnsubModalState({
      mode: "error",
      badge: "Connection Issue",
      title: "Connection Interrupted",
      desc: "A network error occurred while checking your unsubscribe link. Please try again.",
      showActions: true,
      canRetry: true,
      retryLabel: "Try Again",
      cancelLabel: "Close",
    });
  }
}

async function confirmUnsubscribeDeletion() {
  const token = tokenMemory.unsub;
  if (!token || unsubModalBusy) return;

  unsubModalBusy = true;
  unsubRetryMode = "";
  setUnsubModalState({
    mode: "confirm",
    badge: "Processing Opt-Out",
    title: "Unsubscribe from PDFMaster?",
    desc: "Removing your email and erasing your subscriber profile for:",
    maskedEmail: unsubMaskedEmailCache,
    note: "Please wait a moment while we process your request…",
    showActions: true,
    showConfirm: true,
    deleting: true,
    cancelLabel: "Cancel",
  });

  try {
    const { res, data } = await postTokenJson(UNSUBSCRIBE_ENDPOINT, token);
    unsubModalBusy = false;

    if (res.ok && data.success && data.unsubscribed) {
      tokenMemory.unsub = "";
      setUnsubModalState({
        mode: "success",
        badge: "Unsubscribed",
        title: "You Have Been Unsubscribed",
        desc:
          data.message ||
          "You have been unsubscribed. Your details have been removed from our mailing list.",
        maskedEmail: unsubMaskedEmailCache,
        note: "Privacy confirmation: Your email address and subscriber profile have been erased from our active list. You will not receive future newsletters.",
        showActions: true,
        showExplore: true,
        cancelLabel: "Done",
      });
      return;
    }

    const canRetry = res.status >= 500;
    if (!canRetry) {
      tokenMemory.unsub = "";
    } else {
      unsubRetryMode = "delete";
    }
    setUnsubModalState({
      mode: "error",
      badge: "Unsubscribe Failed",
      title: "Unable to Complete Opt-Out",
      desc:
        data.message ||
        "This unsubscribe link is invalid or has already been used.",
      note: !canRetry
        ? 'Already unsubscribed earlier or still receiving emails? Email support@pdfmaster.co.in with subject "Unsubscribe".'
        : "",
      showActions: true,
      canRetry,
      retryLabel: "Try Unsubscribe Again",
      cancelLabel: "Close",
    });
  } catch (_) {
    unsubModalBusy = false;
    unsubRetryMode = "delete";
    setUnsubModalState({
      mode: "error",
      badge: "Connection Issue",
      title: "Unsubscribe Interrupted",
      desc: "A network error occurred while removing your email. Please try again.",
      showActions: true,
      canRetry: true,
      retryLabel: "Try Unsubscribe Again",
      cancelLabel: "Close",
    });
  }
}

document.getElementById("confirmUnsubBtn")?.addEventListener("click", () => {
  confirmUnsubscribeDeletion();
});

document.getElementById("retryUnsubModalBtn")?.addEventListener("click", () => {
  if (unsubRetryMode === "delete" && tokenMemory.unsub) {
    confirmUnsubscribeDeletion();
  } else if (tokenMemory.unsub) {
    openUnsubscribeConfirmModal(tokenMemory.unsub);
  } else {
    closeUnsubModal();
  }
});

["closeUnsubModalBtn", "cancelUnsubBtn"].forEach((btnId) => {
  document.getElementById(btnId)?.addEventListener("click", () => {
    closeUnsubModal();
  });
});

document
  .getElementById("unsubModalBackdrop")
  ?.addEventListener("click", (e) => {
    if (e.target && e.target.id === "unsubModalBackdrop") {
      closeUnsubModal();
    }
  });

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    closeUnsubModal();
  }
});

document.getElementById("resetFormBtn")?.addEventListener("click", () => {
  resetFormInputs();
  showPanel("form");
});

// ===== FORM SUBMISSION (PHASE 1: SEND VERIFICATION EMAIL) =====
document.getElementById("submitBtn").addEventListener("click", async () => {
  hideAlert();

  const firstName = document.getElementById("firstName").value.trim();
  const lastName = document.getElementById("lastName").value.trim();
  const email = document.getElementById("email").value.trim();
  const mobile = document.getElementById("mobile").value.trim();
  const useCase = document.getElementById("useCase").value;
  const hpCheck = (document.getElementById("hpCheckField")?.value || "").trim();

  let valid = true;

  if (!isValidNameClient(firstName)) {
    setError("firstName", "firstNameErr", true);
    valid = false;
  } else {
    setError("firstName", "firstNameErr", false);
  }

  if (!validateEmail(email)) {
    setError("email", "emailErr", true);
    valid = false;
  } else {
    setError("email", "emailErr", false);
  }

  if (!validateMobileClient(mobile)) {
    setError("mobile", "mobileErr", true);
    valid = false;
  } else {
    setError("mobile", "mobileErr", false);
  }

  if (!valid) return;

  const btn = document.getElementById("submitBtn");
  btn.classList.add("loading");
  btn.disabled = true;

  try {
    const payload = {
      firstName,
      lastName,
      email,
      mobile,
      useCase,
      hpCheck,
      formRenderedAt,
    };
    if (turnstileToken) {
      payload.turnstileToken = turnstileToken;
    }

    const res = await fetch(SUBSCRIBE_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    let data = {};
    try {
      const parsed = await res.json();
      if (parsed && typeof parsed === "object") {
        data = parsed;
      }
    } catch (_) {
      data = {};
    }

    if (res.ok && data.success) {
      resetFormInputs();
      if (data.message) {
        const msgEl = document.getElementById("pendingVerifyMsg");
        if (msgEl) msgEl.textContent = data.message;
      }
      showPanel("pending");
    } else if (res.status === 429) {
      showAlert(
        data.message || "Too many submissions. Please try again later.",
      );
    } else {
      showAlert(data.message || "Something went wrong. Please try again.");
    }
  } catch (_) {
    showAlert("Network error. Please check your connection and try again.");
  } finally {
    btn.classList.remove("loading");
    btn.disabled = false;
    if (turnstileWidgetId !== null && typeof window.turnstile !== "undefined") {
      try {
        window.turnstile.reset(turnstileWidgetId);
      } catch (_) {}
    }
    turnstileToken = "";
  }
});

// ===== PRE-DOWNLOAD THANK-YOU PAGE =====
let thankYouPrefetched = false;

function prefetchThankYouPage() {
  if (thankYouPrefetched) return;
  thankYouPrefetched = true;

  const targetUrls = ["/thank-you", "/thank-you.html"];
  const assetUrls = ["/css/thank-you.css", "/js/thank-you.js"];

  if (
    typeof HTMLScriptElement !== "undefined" &&
    HTMLScriptElement.supports &&
    HTMLScriptElement.supports("speculationrules")
  ) {
    try {
      const specScript = document.createElement("script");
      specScript.type = "speculationrules";
      specScript.textContent = JSON.stringify({
        prerender: [
          {
            source: "list",
            urls: targetUrls,
            eagerness: "immediate",
          },
        ],
      });
      document.head.appendChild(specScript);
    } catch (_) {}
  }

  [
    { url: "/thank-you", as: "document" },
    { url: "/thank-you.html", as: "document" },
    { url: "/css/thank-you.css", as: "style" },
    { url: "/js/thank-you.js", as: "script" },
  ].forEach(({ url, as }) => {
    try {
      const link = document.createElement("link");
      link.rel = "prefetch";
      link.href = url;
      if (as) link.as = as;
      document.head.appendChild(link);
    } catch (_) {}
  });

  try {
    const prerenderLink = document.createElement("link");
    prerenderLink.rel = "prerender";
    prerenderLink.href = "/thank-you";
    document.head.appendChild(prerenderLink);
  } catch (_) {}

  [...targetUrls, ...assetUrls].forEach((url) => {
    try {
      fetch(url, { priority: "low" }).catch(() => {});
    } catch (_) {}
  });

  if ("caches" in window) {
    caches
      .keys()
      .then((keys) => {
        const pagesKey = keys.find((k) => k.startsWith("pdfmaster-pages-"));
        if (pagesKey) {
          caches.open(pagesKey).then((cache) => {
            targetUrls.forEach((url) => cache.add(url).catch(() => {}));
          });
        }
      })
      .catch(() => {});
  }

  if (navigator.serviceWorker && navigator.serviceWorker.controller) {
    targetUrls.forEach((url) => {
      try {
        navigator.serviceWorker.controller.postMessage({
          type: "PRECACHE_PAGE",
          url: url,
        });
      } catch (_) {}
    });
  }
}

const formFieldIds = ["firstName", "lastName", "email", "mobile", "useCase"];
formFieldIds.forEach((id) => {
  const el = document.getElementById(id);
  if (!el) return;
  ["focus", "input", "change", "keydown"].forEach((evt) => {
    el.addEventListener(evt, prefetchThankYouPage, {
      once: true,
      passive: true,
    });
  });
  if (id !== "useCase") {
    el.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        document.getElementById("submitBtn").click();
      }
    });
  }
});

const formCard = document.querySelector(".form-card");
if (formCard) {
  ["focusin", "input", "change"].forEach((evt) => {
    formCard.addEventListener(evt, prefetchThankYouPage, {
      once: true,
      passive: true,
    });
  });
}

// Clear errors on input
[
  ["firstName", "firstNameErr"],
  ["email", "emailErr"],
  ["mobile", "mobileErr"],
].forEach(([id, errId]) => {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener("input", () => {
    el.classList.remove("error");
    const errEl = document.getElementById(errId);
    if (errEl) errEl.classList.remove("show");
    hideAlert();
  });
});

// Check if arrived via unsubscribe (?unsub=...) or verification (?verify=...) link
const initialUnsubToken = extractTokenFromPage(
  "unsub",
  "__pdfmasterUnsubToken",
  "unsub",
);
const initialVerifyToken = extractTokenFromPage(
  "verify",
  "__pdfmasterVerifyToken",
  "verify",
);
if (initialUnsubToken) {
  openUnsubscribeConfirmModal(initialUnsubToken);
} else if (initialVerifyToken) {
  runEmailVerification(initialVerifyToken);
}
