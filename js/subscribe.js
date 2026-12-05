// ===== THEME =====
const root = document.documentElement;
const themeBtn = document.getElementById("themeToggle");
const THEME_KEY = "pdfmaster-theme";

const sunSVG = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>`;
const moonSVG = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;

function applyTheme(theme) {
  root.setAttribute("data-theme", theme);
  localStorage.setItem(THEME_KEY, theme);
  themeBtn.innerHTML = theme === "dark" ? sunSVG : moonSVG;
  themeBtn.setAttribute(
    "aria-label",
    theme === "dark" ? "Switch to light mode" : "Switch to dark mode",
  );
}

(function () {
  const saved = localStorage.getItem(THEME_KEY);
  const pref = window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
  applyTheme(saved || pref);
})();

themeBtn.addEventListener("click", () => {
  applyTheme(root.getAttribute("data-theme") === "dark" ? "light" : "dark");
});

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

// ===== EMAIL VERIFICATION HANDLER (WHEN CLICKING EMAIL BUTTON) =====
let inMemoryVerifyToken = "";

function extractVerifyTokenFromPage() {
  if (window.__pdfmasterVerifyToken) {
    inMemoryVerifyToken = String(window.__pdfmasterVerifyToken).trim();
    try {
      delete window.__pdfmasterVerifyToken;
    } catch (_) {
      window.__pdfmasterVerifyToken = "";
    }
    return inMemoryVerifyToken;
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const token = (params.get("verify") || "").trim();
    if (token) {
      inMemoryVerifyToken = token;
      params.delete("verify");
      const qs = params.toString();
      const cleanUrl =
        window.location.pathname + (qs ? "?" + qs : "") + window.location.hash;
      window.history.replaceState(null, "", cleanUrl);
    }
  } catch (_) {}
  return inMemoryVerifyToken;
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
    const res = await fetch(VERIFY_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });

    let data = {};
    try {
      const parsed = await res.json();
      if (parsed && typeof parsed === "object") data = parsed;
    } catch (_) {}

    if (res.ok && data.success && data.verified) {
      inMemoryVerifyToken = "";
      const thankYouTarget = window.location.pathname.endsWith(".html")
        ? "/thank-you.html"
        : "/thank-you";
      window.location.href = thankYouTarget;
      return;
    }

    const canRetry = res.status >= 500;
    if (!canRetry) {
      inMemoryVerifyToken = "";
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
  if (inMemoryVerifyToken) {
    runEmailVerification(inMemoryVerifyToken);
  } else {
    showPanel("form");
  }
});

document.getElementById("backToSubscribeBtn")?.addEventListener("click", () => {
  inMemoryVerifyToken = "";
  resetFormInputs();
  showPanel("form");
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

// Check if arrived via email verification button (?verify=...)
const initialVerifyToken = extractVerifyTokenFromPage();
if (initialVerifyToken) {
  runEmailVerification(initialVerifyToken);
}
