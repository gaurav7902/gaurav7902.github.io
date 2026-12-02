import {$, $$, esc, repoUrl} from "./utils.js";
import {setupFilter} from "./filter.js";
import {PROJECTS, GROUP_PROJECTS} from "../data/projects.js";

const previews = {
    "BuyNest-Ecom-Website": {
        kind: "commerce",
        art: '<div class="preview-window"><i></i><div class="commerce-items"><b></b><b></b><b></b></div><em></em></div><div class="preview-receipt"><i></i><i></i><i></i></div>',
    },
    "learning-management-sys": {
        kind: "learning",
        art: '<div class="preview-window"><div class="preview-video"><b></b></div><i></i><em></em></div><div class="preview-playlist"><i></i><i></i><i></i></div>',
    },
    "graph-visualizer": {
        kind: "graph",
        art: '<div class="preview-network"><i></i><i></i><i></i><i></i><b></b><b></b><b></b><b></b><b></b></div>',
    },
    "onedrive-dl": {
        kind: "terminal",
        art: '<div class="preview-panel preview-terminal"><span>›_</span><i></i><i></i><i></i></div>',
    },
    jobsense: {
        kind: "search",
        art: '<div class="preview-panel preview-search"><span></span><i></i><i></i><i></i></div>',
    },
    QualityTube: {
        kind: "player",
        art: '<div class="preview-panel preview-player"><span></span><i></i></div>',
    },
};

export function projectArt(project) {
    const preview = previews[project.r];
    if (!preview) return "";
    return `<div class="project-art" data-preview="${preview.kind}" aria-hidden="true">${preview.art}</div>`;
}

function card(project) {
    const category = project.category || project.k;
    const demo = project.homepage
        ? `<a href="${esc(project.homepage)}" target="_blank" rel="noopener noreferrer" aria-label="Demo for ${esc(project.t)}">Demo <span aria-hidden="true">↗</span></a>`
        : "";
    return `<article class="project" data-repo="${esc(project.r)}" data-category="${esc(category)}" ${project.featured ? "data-featured" : ""} style="--project-color: var(--${project.c})">
        ${projectArt(project)}
        <div class="project-body">
            <p class="project-category">${esc(category)}</p>
            <h3><button class="card-hit" type="button" data-project="${esc(project.r)}">${esc(project.t)}</button></h3>
            <p class="project-description">${esc(project.d)}</p>
            <ul class="tags">${project.tags.map((tag) => `<li>${esc(tag)}</li>`).join("")}</ul>
            <div class="project-links">
                ${demo}
                <a href="${esc(repoUrl(project))}" target="_blank" rel="noopener noreferrer" aria-label="Source for ${esc(project.t)}">Source <span aria-hidden="true">↗</span></a>
            </div>
        </div>
    </article>`;
}

export function initProjects() {
    const grid = $("#projects-grid");
    grid.innerHTML = PROJECTS.map(card).join("");
    $("#group-projects-grid").innerHTML = GROUP_PROJECTS.map(card).join("");

    setupFilter({
        box: $("#project-filters"),
        cards: $$(".project", grid),
        keysOf: (el) => [
            el.dataset.category,
            ...("featured" in el.dataset ? ["Featured"] : []),
        ],
        lead: ["Featured"],
        initial: "Featured",
        onCount: (shown, total) =>
            ($("#project-count").textContent = `${shown} of ${total} projects`),
    });
}
