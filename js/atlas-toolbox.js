import {$, $$} from "./utils.js";

export function connectToolbox(entries, onHighlight) {
    const toolbox = $("#skills");
    const status = $(".toolbox-atlas-status", toolbox);
    const statusText = $("[role='status']", status);
    const clearButton = $("[data-clear-skill]", status);
    let pinned;
    let hovered;

    function update() {
        status.hidden = !pinned;
        statusText.textContent = pinned
            ? `${pinned.label} highlighted in Project Atlas.`
            : "";
        onHighlight(hovered || pinned, pinned);
    }

    function clear() {
        pinned?.button.setAttribute("aria-pressed", "false");
        pinned = hovered = undefined;
        update();
    }

    for (const item of $$(".skill li", toolbox)) {
        const label = item.textContent.trim();
        const tags = label.toLowerCase().split(" / ");
        if (tags.includes("css")) tags.push("css3");
        const nodes = new Set(
            entries.filter((node) =>
                node.project?.tags.some((tag) =>
                    tags.includes(tag.toLowerCase()),
                ),
            ),
        );
        if (!nodes.size) continue;

        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.setAttribute("aria-pressed", "false");
        button.setAttribute("aria-controls", "atlas-map");
        const skill = {label, nodes, button};
        item.replaceChildren(button);
        button.addEventListener("pointerenter", (event) => {
            if (event.pointerType === "touch") return;
            hovered = skill;
            onHighlight(hovered, pinned);
        });
        button.addEventListener("pointerleave", () => {
            if (hovered !== skill) return;
            hovered = undefined;
            onHighlight(pinned, pinned);
        });
        button.addEventListener("click", () => {
            const next = pinned === skill ? undefined : skill;
            pinned?.button.setAttribute("aria-pressed", "false");
            pinned = next;
            hovered = undefined;
            pinned?.button.setAttribute("aria-pressed", "true");
            update();
        });
    }

    clearButton.addEventListener("click", () => {
        const button = pinned?.button;
        clear();
        button?.focus();
    });
    return clear;
}
