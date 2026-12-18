/* ═══════════ Theme Toggle ═══════════ */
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

/* ═══════════ Hamburger Menu ═══════════ */
const hamburgerBtn = document.getElementById("hamburgerBtn");
const navDropdown = document.getElementById("navDropdown");
const navOverlay = document.getElementById("navOverlay");

function openMenu() {
  hamburgerBtn.classList.add("open");
  navDropdown.classList.add("open");
  navOverlay.classList.add("active");
  hamburgerBtn.setAttribute("aria-expanded", "true");
}
function closeMenu() {
  hamburgerBtn.classList.remove("open");
  navDropdown.classList.remove("open");
  navOverlay.classList.remove("active");
  hamburgerBtn.setAttribute("aria-expanded", "false");
}
hamburgerBtn.addEventListener("click", () => {
  hamburgerBtn.classList.contains("open") ? closeMenu() : openMenu();
});
navOverlay.addEventListener("click", closeMenu);
navDropdown
  .querySelectorAll("a")
  .forEach((a) => a.addEventListener("click", closeMenu));

/* ═══════════ Back to Top ═══════════ */
const b2t = document.getElementById("b2t");
window.addEventListener(
  "scroll",
  () => {
    b2t.classList.toggle("show", window.scrollY > 400);
  },
  { passive: true },
);
b2t.addEventListener("click", () =>
  window.scrollTo({ top: 0, behavior: "smooth" }),
);

/* ═══════════ TOC Active State ═══════════ */
const sections = document.querySelectorAll(".policy-section[id]");
const tocLinks = document.querySelectorAll(".toc-list a");
const tocObserver = new IntersectionObserver(
  (entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        tocLinks.forEach((link) => link.classList.remove("active"));
        const active = document.querySelector(
          `.toc-list a[href="#${entry.target.id}"]`,
        );
        if (active) active.classList.add("active");
      }
    });
  },
  { rootMargin: "-30% 0px -60% 0px" },
);
sections.forEach((s) => tocObserver.observe(s));

/* ═══════════ Smooth Scroll for Anchor Links ═══════════ */
document.querySelectorAll('a[href^="#"]').forEach((a) => {
  a.addEventListener("click", (e) => {
    const href = a.getAttribute("href");
    if (href === "#") return;
    const target = document.querySelector(href);
    if (target) {
      e.preventDefault();
      target.scrollIntoView({ behavior: "smooth" });
    }
  });
});

