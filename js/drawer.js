import {$, $$, esc, ago, repoUrl} from "./utils.js";
import {onGitHub} from "./github.js";
import {projectArt} from "./projects.js";
import {PROJECTS, GROUP_PROJECTS} from "../data/projects.js";

const projectsByRepo = new Map(
    [...PROJECTS, ...GROUP_PROJECTS].map((project) => [
        project.r.toLowerCase(),
        project,
    ]),
);
let github;
let active;
let visible = [];
let previousHash = "";

function render(project) {
    const drawer = $("#drawer");
    const repo = github?.repositories?.find(
        (item) => item.name.toLowerCase() === project.r.toLowerCase(),
    );
    const facts = [
        ["Language", repo?.language],
        ["Stars", repo?.stars],
        ["Pushed", repo?.pushed_at && ago(repo.pushed_at)],
        ["Topics", repo?.topics?.join(", ")],
    ].filter(([, value]) => value != null && value !== "");
    const liveAction = project.homepage
        ? `<a class="btn btn-primary" href="${esc(project.homepage)}" target="_blank" rel="noopener noreferrer">Live demo <span aria-hidden="true">↗</span></a>`
        : "";

    const content = $(".drawer-content", drawer);
    const focus = document.activeElement;
    const href = content.contains(focus) ? focus.getAttribute("href") : null;
    drawer.style.setProperty("--project-color", `var(--${project.c})`);
    content.innerHTML = `
        ${projectArt(project)}
        <div class="drawer-overview">
            <p class="project-category">${esc(project.category || project.k)}</p>
            <h2 id="drawer-title">${esc(project.t)}</h2>
            <p id="drawer-description" class="drawer-description">${esc(project.d)}</p>
            <ul class="tags">${project.tags.map((tag) => `<li>${esc(tag)}</li>`).join("")}</ul>
            ${facts.length ? `<dl class="drawer-facts">${facts.map(([name, value]) => `<div><dt>${esc(name)}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl>` : ""}
            <div class="drawer-actions">
                ${liveAction}
                <a class="btn" href="${esc(repoUrl(project))}" target="_blank" rel="noopener noreferrer">GitHub repo <span aria-hidden="true">↗</span></a>
            </div>
        </div>`;
    if (href)
        $$("a", content)
            .find((link) => link.getAttribute("href") === href)
            ?.focus({preventScroll: true});
}

function setProject(project) {
    const drawer = $("#drawer");
    active = project;
    render(project);
    $(".drawer-content", drawer).scrollTop = 0;
    const index = visible.indexOf(project);
    $(".drawer-position", drawer).textContent =
        `${index + 1} of ${visible.length}`;
    $("[data-prev]", drawer).setAttribute("aria-disabled", String(index <= 0));
    $("[data-next]", drawer).setAttribute(
        "aria-disabled",
        String(index >= visible.length - 1),
    );
    history.replaceState(null, "", `#project-${project.r}`);
}

export function openProject(repo, invoker) {
    const project = projectsByRepo.get(String(repo).toLowerCase());
    if (!project) return;
    const card = $(`.card-hit[data-project="${CSS.escape(project.r)}"]`);
    if (!card) return;

    const grid = card.closest(".projects-grid");
    visible = $$(".project", grid)
        .filter((item) => !item.hidden || item.dataset.repo === project.r)
        .map((item) => projectsByRepo.get(item.dataset.repo.toLowerCase()));

    const dialog = $("#drawer");
    if (!dialog.open) {
        previousHash = location.hash.startsWith("#project-")
            ? ""
            : location.hash;
        invoker?.focus({preventScroll: true});
    }
    dialog.removeAttribute("data-closing");
    setProject(project);
    if (!dialog.open) dialog.showModal();
}

export function initDrawer() {
    const dialog = $("#drawer");
    onGitHub((data) => {
        github = data;
        if (dialog.open && active) render(active);
    });

    document.addEventListener("click", (event) => {
        const button = event.target.closest("[data-project]");
        if (button) openProject(button.dataset.project, button);
    });

    function move(step) {
        if (dialog.hasAttribute("data-closing")) return;
        const next = visible[visible.indexOf(active) + step];
        if (next) setProject(next);
    }

    function dismiss(event) {
        if (!event.cancelable) return;
        event.preventDefault();
        if (dialog.hasAttribute("data-closing")) return;
        dialog.setAttribute("data-closing", "");

        // Keep the dialog modal until its exit fade finishes.
        const fade = dialog
            .getAnimations()
            .find((animation) => animation.transitionProperty === "opacity");
        function close() {
            if (!dialog.hasAttribute("data-closing")) return;
            dialog.removeAttribute("data-closing");
            dialog.close();
        }
        if (fade) fade.finished.then(close, close);
        else close();
    }

    $("form", dialog).addEventListener("submit", dismiss);
    dialog.addEventListener("cancel", dismiss);
    $("[data-prev]", dialog).addEventListener("click", () => move(-1));
    $("[data-next]", dialog).addEventListener("click", () => move(1));
    dialog.addEventListener("keydown", (event) => {
        if (event.key === "Escape") dismiss(event);
        if (event.key === "ArrowLeft") move(-1);
        if (event.key === "ArrowRight") move(1);
    });
    dialog.addEventListener("close", () => {
        if (location.hash.startsWith("#project-")) {
            history.replaceState(
                null,
                "",
                `${location.pathname}${location.search}${previousHash}`,
            );
        }
        active = null;
    });

    function openFromHash() {
        const match = location.hash.match(/^#project-(.+)$/i);
        if (!match) return;
        try {
            openProject(decodeURIComponent(match[1]));
        } catch (error) {
            if (!(error instanceof URIError)) throw error;
        }
    }

    addEventListener("hashchange", openFromHash);
    openFromHash();
}
