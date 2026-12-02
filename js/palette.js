import {$, $$, USER, esc} from "./utils.js";
import {copyEmail, toggleTheme} from "./ui.js";
import {PROJECTS, GROUP_PROJECTS} from "../data/projects.js";
import {openProject} from "./drawer.js";

const nav = (label, hash) => ({
    label,
    group: "Navigate",
    run: () => {
        if (location.hash === hash) $(hash).scrollIntoView();
        else location.hash = hash;
    },
});

const link = (label, url, group = "Link") => ({
    label,
    group,
    run: () => window.open(url, "_blank", "noopener"),
});

const projects = [...PROJECTS, ...GROUP_PROJECTS].flatMap((project) => [
    {label: project.t, group: "Project", run: () => openProject(project.r)},
    ...(project.homepage
        ? [link(`Live demo: ${project.t}`, project.homepage, "Demo")]
        : []),
]);

const commands = [
    nav("Go to Work", "#projects"),
    nav("Go to About", "#about"),
    nav("Go to Project Atlas", "#atlas-title"),
    nav("Go to Group projects", "#group-projects"),
    nav("Go to Open source", "#contributions"),
    nav("Go to Toolbox", "#skills"),
    nav("Go to Experience", "#experience"),
    nav("Go to Contact", "#contact"),
    {label: "Toggle dark / light theme", group: "Action", run: toggleTheme},
    {label: "Copy email address", group: "Action", run: copyEmail},
    link("GitHub", `https://github.com/${USER}`),
    link("LinkedIn", "https://www.linkedin.com/in/gauravpatidar"),
    link("X / Twitter", "https://x.com/ggoravv"),
    link("YouTube", "https://youtube.com/@go7av"),
    link("Instagram", "https://instagram.com/go7av"),
    ...projects,
];

function score(query, label) {
    if (!query) return 1;
    const text = label.toLowerCase();
    if (text.includes(query)) return 2;
    let index = 0;
    for (const character of text) {
        if (character === query[index]) index++;
    }
    return index === query.length ? 1 : 0;
}

export function initPalette() {
    const dialog = $("#palette");
    const input = $("#palette-input");
    const list = $("#palette-list");
    const empty = $("#palette-empty");
    let shown = [];
    let selected = 0;

    if (/Mac|iPhone|iPad/.test(navigator.platform)) {
        $(".kbd-key").textContent = "⌘";
    }

    function select(index) {
        if (!shown.length) {
            input.removeAttribute("aria-activedescendant");
            return;
        }
        selected = (index + shown.length) % shown.length;
        const items = $$("li", list);
        items.forEach((item, index) =>
            item.setAttribute("aria-selected", String(index === selected)),
        );
        const current = items[selected];
        current.scrollIntoView({block: "nearest"});
        input.setAttribute("aria-activedescendant", current.id);
    }

    function draw() {
        const query = input.value.trim().toLowerCase();
        shown = commands
            .map((command) => [
                score(query, `${command.label} ${command.group}`),
                command,
            ])
            .filter(([rank]) => rank > 0)
            .sort((a, b) => b[0] - a[0])
            .map(([, command]) => command);
        list.innerHTML = shown
            .map(
                (command, index) =>
                    `<li role="option" id="cmd-${index}" data-index="${index}" aria-selected="false"><span>${esc(command.label)}</span><small>${command.group}</small></li>`,
            )
            .join("");
        empty.hidden = Boolean(shown.length);
        input.setAttribute("aria-expanded", String(Boolean(shown.length)));
        list.hidden = !shown.length;
        select(0);
    }

    function run(index) {
        const command = shown[index];
        if (!command) return;
        dialog.close();
        command.run();
    }

    function open() {
        if (dialog.open || $("#drawer").open) return;
        input.value = "";
        draw();
        dialog.showModal();
    }

    input.addEventListener("input", draw);
    input.addEventListener("keydown", (event) => {
        if (event.isComposing) return;
        if (event.key === "ArrowDown") {
            event.preventDefault();
            select(selected + 1);
        } else if (event.key === "ArrowUp") {
            event.preventDefault();
            select(selected - 1);
        } else if (event.key === "Enter") {
            event.preventDefault();
            run(selected);
        }
    });

    list.addEventListener("click", (event) => {
        const item = event.target.closest("li[data-index]");
        if (item) run(Number(item.dataset.index));
    });

    $$("[data-open-palette]").forEach((button) =>
        button.addEventListener("click", open),
    );
    document.addEventListener("keydown", (event) => {
        if (event.isComposing || $("#drawer").open) return;
        if (
            (event.ctrlKey || event.metaKey) &&
            event.key.toLowerCase() === "k"
        ) {
            event.preventDefault();
            dialog.open ? dialog.close() : open();
        } else if (
            event.key === "/" &&
            !dialog.open &&
            !event.target.closest("input, textarea, select, [contenteditable]")
        ) {
            event.preventDefault();
            open();
        }
    });
}
