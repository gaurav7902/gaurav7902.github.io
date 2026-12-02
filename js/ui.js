import {$, $$} from "./utils.js";

const root = document.documentElement;
const themeColors = {light: "#f4f5ed", dark: "#101410"};

function applyTheme(theme) {
    root.dataset.theme = theme;
    $(".theme-toggle").setAttribute("aria-pressed", String(theme === "dark"));
    $('meta[name="theme-color"]').setAttribute("content", themeColors[theme]);
}

export function toggleTheme() {
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    try {
        localStorage.setItem("theme", next);
    } catch {}
    applyTheme(next);
}

let toastTimer;

export function toast(message) {
    const el = $("#toast");
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        el.classList.remove("show");
        el.textContent = "";
    }, 2200);
}

export async function copyEmail() {
    const address = $(".email-link").textContent;
    try {
        await navigator.clipboard.writeText(address);
        toast("Email copied");
    } catch {
        toast(address);
    }
}

function initBackdropDismiss() {
    if ("closedBy" in HTMLDialogElement.prototype) return;

    for (const dialog of $$('dialog[closedby="any"]')) {
        let startedOutside = false;
        function outside({clientX, clientY}) {
            const {left, right, top, bottom} = dialog.getBoundingClientRect();
            return (
                clientX < left ||
                clientX > right ||
                clientY < top ||
                clientY > bottom
            );
        }
        dialog.addEventListener("pointerdown", (event) => {
            startedOutside = outside(event);
        });
        dialog.addEventListener("pointerup", (event) => {
            if (
                startedOutside &&
                outside(event) &&
                dialog.dispatchEvent(new Event("cancel", {cancelable: true}))
            ) {
                dialog.close();
            }
            startedOutside = false;
        });
    }
}

function initSectionReveal() {
    if (
        !("IntersectionObserver" in window) ||
        matchMedia("(prefers-reduced-motion: reduce)").matches
    )
        return;
    const observer = new IntersectionObserver(
        (entries) => {
            for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                if (!document.hidden)
                    entry.target.setAttribute("data-section-reveal", "");
                observer.unobserve(entry.target);
            }
        },
        {rootMargin: "0px 0px -10%"},
    );
    for (const heading of $$(
        "main > .section > .section-head, .contact-inner",
    )) {
        observer.observe(heading);
    }
}

export function initUI() {
    applyTheme(root.dataset.theme);
    $(".theme-toggle").addEventListener("click", toggleTheme);
    $(".header-tools").hidden = false;
    const copy = $("[data-copy-email]");
    copy.hidden = false;
    copy.addEventListener("click", copyEmail);
    initBackdropDismiss();
    initSectionReveal();
}
