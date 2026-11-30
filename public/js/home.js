// Show the back-to-top button only after the visitor scrolls down.
const backToTop = document.getElementById("backToTop");
const pageTop = document.getElementById("page-top");

function updateBackToTop() {
    // Keep the focused button visible until keyboard focus moves away.
    backToTop.hidden = window.scrollY <= 400 && document.activeElement !== backToTop;
}

window.addEventListener("scroll", updateBackToTop, { passive: true });
window.addEventListener("pageshow", updateBackToTop);
backToTop.addEventListener("blur", updateBackToTop);
updateBackToTop();

// Return to the beginning of the page and restore keyboard focus.
backToTop.addEventListener("click", () => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    pageTop.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: reduceMotion ? "instant" : "smooth" });
});
