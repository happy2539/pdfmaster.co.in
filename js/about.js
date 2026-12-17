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
const mobileNav = document.getElementById("mobileNav");

hamburgerBtn.addEventListener("click", () => {
  mobileNav.classList.toggle("open");
});
mobileNav.querySelectorAll("a").forEach((a) => {
  a.addEventListener("click", () => mobileNav.classList.remove("open"));
});

/* ── Back to top ── */
const b2t = document.getElementById("b2t");
window.addEventListener("scroll", () => {
  b2t.classList.toggle("show", window.scrollY > 400);
});
b2t.addEventListener("click", () =>
  window.scrollTo({ top: 0, behavior: "smooth" }),
);
