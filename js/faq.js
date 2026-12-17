/* ── Theme Toggle ── */
const btn = document.getElementById("themeBtn");
const sunIcon = document.getElementById("sunIcon");
const moonIcon = document.getElementById("moonIcon");
const root = document.documentElement;

function applyTheme(theme) {
  const next = theme === "dark" ? "dark" : "light";
  root.setAttribute("data-theme", next);
  try {
    localStorage.setItem("pdfmaster-theme", next);
  } catch (_) {}
  if (next === "dark") {
    sunIcon.style.display = "block";
    moonIcon.style.display = "none";
  } else {
    sunIcon.style.display = "none";
    moonIcon.style.display = "block";
  }
}

window.PDFMasterApplyTheme = applyTheme;

const initial =
  root.getAttribute("data-theme") ||
  localStorage.getItem("pdfmaster-theme") ||
  "light";
applyTheme(initial);

btn.addEventListener("click", () => {
  const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
  try {
    sessionStorage.setItem("pdfmaster_user_toggled_theme", "true");
  } catch (_) {}
  applyTheme(next);
});

/* ── Hamburger ── */
const hamburgerBtn = document.getElementById("hamburgerBtn");
const navDropdown = document.getElementById("navDropdown");
const navOverlay = document.getElementById("navOverlay");
const openMenu = () => {
  hamburgerBtn.classList.add("open");
  navDropdown.classList.add("open");
  navOverlay.classList.add("active");
  hamburgerBtn.setAttribute("aria-expanded", "true");
};
const closeMenu = () => {
  hamburgerBtn.classList.remove("open");
  navDropdown.classList.remove("open");
  navOverlay.classList.remove("active");
  hamburgerBtn.setAttribute("aria-expanded", "false");
};
hamburgerBtn.addEventListener("click", () =>
  hamburgerBtn.classList.contains("open") ? closeMenu() : openMenu(),
);
navOverlay.addEventListener("click", closeMenu);
navDropdown
  .querySelectorAll("a")
  .forEach((a) => a.addEventListener("click", closeMenu));

/* ── Category filter ── */
const allItems = Array.from(document.querySelectorAll(".faq-item"));
const allGroups = Array.from(document.querySelectorAll(".faq-group"));
const tabs = document.querySelectorAll(".ctab");
const noResults = document.getElementById("noResults");

function applyFilter(cat) {
  let visible = 0;
  allItems.forEach((item) => {
    const show = cat === "all" || item.dataset.cat === cat;
    item.style.display = show ? "" : "none";
    if (show) visible++;
  });
  allGroups.forEach((g) => {
    g.style.display = cat === "all" || g.dataset.group === cat ? "" : "none";
  });
  noResults.classList.toggle("show", visible === 0);
}

tabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    tabs.forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");
    applyFilter(tab.dataset.cat);
    document.getElementById("faqSearch").value = "";
    document.getElementById("searchCount").textContent = "";
  });
});

/* ── Live search ── */
const searchInput = document.getElementById("faqSearch");
const searchCount = document.getElementById("searchCount");

searchInput.addEventListener("input", () => {
  const q = searchInput.value.trim().toLowerCase();
  tabs.forEach((t) => t.classList.remove("active"));
  document.querySelector('[data-cat="all"]').classList.add("active");

  if (!q) {
    allItems.forEach((i) => (i.style.display = ""));
    allGroups.forEach((g) => (g.style.display = ""));
    noResults.classList.remove("show");
    searchCount.textContent = "";
    return;
  }

  let found = 0;
  const groupsWithHits = new Set();
  allItems.forEach((item) => {
    const qText = (item.dataset.q || "").toLowerCase();
    const qBtn = item.querySelector(".faq-q").textContent.toLowerCase();
    const qAns =
      (item.querySelector(".faq-a-inner") || {}).textContent?.toLowerCase() ||
      "";
    const match = qText.includes(q) || qBtn.includes(q) || qAns.includes(q);
    item.style.display = match ? "" : "none";
    if (match) {
      found++;
      groupsWithHits.add(item.dataset.cat);
    }
  });
  allGroups.forEach((g) => {
    g.style.display = groupsWithHits.has(g.dataset.group) ? "" : "none";
  });
  noResults.classList.toggle("show", found === 0);
  searchCount.textContent =
    found > 0 ? `${found} question${found !== 1 ? "s" : ""} found` : "";
});

/* ── Accordion ── */
document.querySelectorAll(".faq-q").forEach((q) => {
  q.addEventListener("click", () => {
    const item = q.closest(".faq-item");
    const wasOpen = item.classList.contains("open");
    document.querySelectorAll(".faq-item.open").forEach((i) => {
      i.classList.remove("open");
      i.querySelector(".faq-q").setAttribute("aria-expanded", "false");
    });
    if (!wasOpen) {
      item.classList.add("open");
      q.setAttribute("aria-expanded", "true");
    }
  });
});


/* ── Smooth scroll ── */
document.querySelectorAll('a[href^="#"]').forEach((a) => {
  a.addEventListener("click", (e) => {
    const t = document.querySelector(a.getAttribute("href"));
    if (t) {
      e.preventDefault();
      t.scrollIntoView({ behavior: "smooth" });
    }
  });
});

/* ── Back to top ── */
const b2t = document.getElementById("b2t");
window.addEventListener(
  "scroll",
  () => b2t.classList.toggle("show", scrollY > 400),
  { passive: true },
);
b2t.addEventListener("click", () =>
  window.scrollTo({ top: 0, behavior: "smooth" }),
);

/* ── Auto-count badges ── */
const counts = { all: allItems.length };
allItems.forEach((i) => {
  const c = i.dataset.cat;
  counts[c] = (counts[c] || 0) + 1;
});
Object.entries(counts).forEach(([cat, n]) => {
  const el = document.getElementById(`cnt-${cat}`);
  if (el) el.textContent = n;
});
const totalEl = document.getElementById("totalFaqs");
if (totalEl) totalEl.textContent = allItems.length;
