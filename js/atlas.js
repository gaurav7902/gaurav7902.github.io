import {$, $$} from "./utils.js";
import {PROJECTS, GROUP_PROJECTS} from "../data/projects.js";
import {createAtlasPhysics} from "./atlas-physics.js";

const branchColors = [
    "#d7bbff",
    "#ffc7a8",
    "#a7e3cf",
    "#aebcff",
    "#ffb3da",
    "#f2df95",
    "#8bd7f5",
    "#e7adff",
    "#c8e0a7",
];

function buildLayout() {
    const categories = new Map();
    for (const project of [...PROJECTS, ...GROUP_PROJECTS]) {
        const name = project.category || "Group Projects";
        if (!categories.has(name)) categories.set(name, []);
        categories.get(name).push(project);
    }

    const entries = [{id: "home", label: "GP", kind: "home", x: 0.5, y: 0.5}];
    [...categories].forEach(([name, projects], index) => {
        const angle = -Math.PI / 2 + (index / categories.size) * 2 * Math.PI;
        const outwardX = Math.cos(angle);
        const outwardY = Math.sin(angle);
        const x = 0.5 + outwardX * 0.27;
        const y = 0.5 + outwardY * 0.29;
        const id = "category:" + name;
        const color = branchColors[index % branchColors.length];
        entries.push({
            id,
            label: name,
            kind: "category",
            parent: "home",
            color,
            x,
            y,
        });

        const ordered = [...projects].sort(
            (a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)),
        );
        ordered.forEach((project, i) => {
            const offset = (i - (ordered.length - 1) / 2) * 0.042;
            const distance = i % 2 === 0 ? 0.12 : 0.16;
            entries.push({
                id: project.r,
                label: project.t,
                project,
                color,
                kind: project.featured ? "featured" : "related",
                parent: id,
                x: x + outwardX * distance - outwardY * offset,
                y: y + outwardY * distance + outwardX * offset,
            });
        });
    });
    return entries;
}

const directions = {
    ArrowLeft: {x: -1, y: 0},
    ArrowRight: {x: 1, y: 0},
    ArrowUp: {x: 0, y: -1},
    ArrowDown: {x: 0, y: 1},
};
const dragThreshold = 5;
const minZoom = 0.2;
const maxZoom = 4;
const defaultView = {x: 0.5, y: 0.5, zoom: 1};
const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
const revealDuration = 1450;
const revealLayerDelay = 620;
const revealCategoryStagger = 55;
const revealProjectStagger = 36;

export function initAtlas() {
    const map = $("#atlas-map");
    const canvas = $("canvas", map);
    const context = canvas.getContext("2d");
    const selection = $("#atlas-selection");
    const hint = $("#atlas-hint");
    const readout = $(".atlas-readout");
    const details = $(".atlas-details");
    const controls = $(".atlas-controls");
    const zoomButtons = $$("[data-zoom]", controls);
    const settings = $(".atlas-settings");
    const shortcuts = $(".atlas-shortcuts", settings);
    const categoryPicker = $("#atlas-category");
    const layout = buildLayout();
    const physicsButton = $("[data-toggle-physics]", settings);
    const search = $("#atlas-search");
    const matches = $("#atlas-match-count");
    const labels = $("#atlas-labels");
    const arrows = $("#atlas-arrows");
    const nodeSize = $("#atlas-node-size");
    const edgeWidth = $("#atlas-edge-width");
    const actions = $(".atlas-actions");
    const movePanel = $(".atlas-move");
    const moveTarget = $("#atlas-move-target");
    const movement = $("#atlas-movement");
    const nodes = new Map();
    const pointers = new Map();
    const view = {...defaultView};
    const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
    let playing = !motionPreference.matches;
    let visible = !("IntersectionObserver" in window);
    let firstView = true;
    let revealStartedAt;
    let hovered;
    let width = 0;
    let height = 0;
    let frame;
    let gesture;
    let suppressClick = false;

    for (const {parent, ...item} of layout) {
        const parentNode = nodes.get(parent);
        const node = {
            ...item,
            parent: parentNode,
            anchor: {x: item.x, y: item.y},
            children: [],
            depth: parentNode ? parentNode.depth + 1 : 0,
            button: document.createElement("button"),
        };
        parentNode?.children.push(node);
        nodes.set(node.id, node);

        const {button} = node;
        button.type = "button";
        button.className = "atlas-node";
        button.dataset.node = node.id;
        button.dataset.kind = node.kind;
        if (node.color) button.style.setProperty("--node-color", node.color);
        if (node.kind === "category")
            categoryPicker.add(new Option(node.label, node.id));
        button.setAttribute(
            "aria-label",
            node.kind === "home" ? "GP, portfolio overview" : node.label,
        );
        const dot = document.createElement("span");
        dot.className = "atlas-dot";
        dot.setAttribute("aria-hidden", "true");
        node.dot = dot;
        const label = document.createElement("span");
        label.className = "atlas-label";
        label.textContent = node.label;
        node.caption = label;
        button.append(dot, label);
        button.addEventListener("click", () => {
            if (node.kind === "category" && categoryPicker.value !== node.id) {
                categoryPicker.value = node.id;
                filterNodes();
                fit();
            }
            select(node);
        });
        button.addEventListener("focus", () => {
            if (button.matches(":focus-visible")) {
                finishReveal();
                reveal(node);
            }
        });
        map.append(button);
    }

    let selected = nodes.get("home");
    let connected = new Set();
    const physics = createAtlasPhysics(nodes, constrainNode, scheduleDraw);
    const waveCounts = new Map();
    for (const node of nodes.values()) {
        const index = waveCounts.get(node.depth) || 0;
        const stagger = node.project
            ? revealProjectStagger
            : revealCategoryStagger;
        node.revealAt = node.depth * revealLayerDelay + index * stagger;
        waveCounts.set(node.depth, index + 1);
    }
    const waveEnd =
        Math.max(...[...nodes.values()].map((node) => node.revealAt)) +
        revealDuration;

    function select(node) {
        selected = node;
        const ancestors = new Set();
        for (let step = node; step; step = step.parent) ancestors.add(step);
        connected = new Set([...ancestors, ...node.children]);
        for (const entry of nodes.values()) {
            entry.button.setAttribute("aria-pressed", String(entry === node));
            entry.button.toggleAttribute(
                "data-connected",
                connected.has(entry),
            );
        }

        selection.textContent =
            node.kind === "home" ? "Explore by category" : node.label;
        if (node.project) {
            hint.textContent = [
                node.parent.label,
                ...(node.project.featured ? ["Featured"] : []),
                ...node.project.tags,
            ].join(" · ");
        } else if (node.kind === "category") {
            const count = node.children.length;
            hint.textContent = `${count} ${count === 1 ? "project" : "projects"}. Select a node for details.`;
        } else {
            const count = PROJECTS.length + GROUP_PROJECTS.length;
            hint.textContent = `${count} projects across ${node.children.length} categories. Choose a category to explore.`;
        }

        details.hidden = !node.project;
        if (node.project) {
            details.dataset.project = node.id;
            details.setAttribute(
                "aria-label",
                `View project: ${node.project.t}`,
            );
        }
        scheduleDraw();
    }

    function toScreen(point) {
        return {
            x: (0.5 + (point.x - view.x) * view.zoom) * width,
            y: (0.5 + (point.y - view.y) * view.zoom) * height,
        };
    }

    function toWorld(point) {
        return {
            x: view.x + (point.x / width - 0.5) / view.zoom,
            y: view.y + (point.y / height - 0.5) / view.zoom,
        };
    }

    const colors = getComputedStyle(map);
    const link = colors.getPropertyValue("--atlas-link").trim();
    const activeLink = colors.getPropertyValue("--atlas-link-active").trim();

    function draw(now) {
        frame = undefined;
        const elapsed =
            revealStartedAt === undefined ? Infinity : now - revealStartedAt;
        const animating = elapsed < waveEnd;
        const waitingForEntrance = firstView && !motionPreference.matches;
        if (!animating) revealStartedAt = undefined;
        const positions = new Map();
        for (const node of nodes.values()) {
            const position = toScreen(node);
            const progress = animating
                ? clamp((elapsed - node.revealAt) / revealDuration, 0, 1)
                : Number(!waitingForEntrance);
            // Start and finish the fade with zero velocity.
            position.reveal = progress * progress * (3 - 2 * progress);
            positions.set(node, position);
            node.button.style.setProperty("--x", `${position.x}px`);
            node.button.style.setProperty("--y", `${position.y}px`);
            node.button.style.setProperty("--reveal", position.reveal);
            if (node.kind !== "home") {
                const margin = Math.min(node.captionPadding.x, width / 2);
                const x = clamp(position.x, margin, width - margin);
                node.button.style.setProperty(
                    "--label-offset",
                    `${x - position.x}px`,
                );
                node.button.toggleAttribute(
                    "data-label-above",
                    position.y + node.captionPadding.bottom > height,
                );
                node.button.toggleAttribute(
                    "data-label-left",
                    width < 480 &&
                        node.kind === "category" &&
                        node.anchor.y > 0.72 &&
                        node.anchor.x < 0.5 &&
                        position.x > node.captionPadding.x * 2 + node.radius,
                );
            }
        }
        const root = positions.get(nodes.get("home"));
        map.style.setProperty("--origin-x", `${root.x}px`);
        map.style.setProperty("--origin-y", `${root.y}px`);
        if (animating && visible && !document.hidden) scheduleDraw();
        if (!context) return;

        context.clearRect(0, 0, width, height);
        for (const node of nodes.values()) {
            if (!node.parent || node.filtered || node.parent.filtered) continue;
            const from = positions.get(node.parent);
            const to = positions.get(node);
            const inView = hovered
                ? node === hovered || node.parent === hovered
                : connected.has(node) && connected.has(node.parent);
            context.globalAlpha =
                Math.min(from.reveal, to.reveal) *
                (inView ? 1 : hovered ? 0.22 : 0.62);
            context.strokeStyle = inView ? activeLink : node.color || link;
            context.lineWidth =
                ((inView ? 1.8 : 1) * Number(edgeWidth.value)) / 100;
            context.setLineDash(inView ? [] : [3, 4]);
            context.beginPath();
            context.moveTo(from.x, from.y);
            const middle = (from.x + to.x) / 2;
            if (arrows.checked) context.lineTo(to.x, to.y);
            else
                context.bezierCurveTo(middle, from.y, middle, to.y, to.x, to.y);
            context.stroke();
            if (arrows.checked) drawArrow(from, to, node.radius + 5);
        }
        context.globalAlpha = 1;
    }

    function drawArrow(from, to, gap) {
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const distance = Math.hypot(dx, dy);
        if (distance < gap + 10) return;
        const ux = dx / distance;
        const uy = dy / distance;
        const tipX = to.x - ux * gap;
        const tipY = to.y - uy * gap;
        const length = 5 + context.lineWidth * 2;
        context.fillStyle = context.strokeStyle;
        context.beginPath();
        context.moveTo(tipX, tipY);
        context.lineTo(
            tipX - ux * length + uy * 4,
            tipY - uy * length - ux * 4,
        );
        context.lineTo(
            tipX - ux * length - uy * 4,
            tipY - uy * length + ux * 4,
        );
        context.fill();
    }

    function scheduleDraw() {
        frame ??= requestAnimationFrame(draw);
    }

    function resize() {
        width = map.clientWidth;
        height = map.clientHeight;
        for (const node of nodes.values()) {
            node.radius = node.dot.offsetWidth / 2;
            const halfSize = node.button.offsetHeight / 2;
            node.padding = {
                x: node.button.offsetWidth / 2 + 4,
                top: halfSize + 4,
                bottom: halfSize + 4,
            };
            node.captionPadding = {
                x: Math.max(node.padding.x, node.caption.offsetWidth / 2 + 4),
                bottom: Math.max(
                    node.padding.bottom,
                    node.radius + node.caption.offsetHeight + 9,
                ),
            };
            constrainNode(node, node.x, node.y);
        }
        if (context) {
            const ratio = Math.min(window.devicePixelRatio || 1, 2);
            canvas.width = Math.round(width * ratio);
            canvas.height = Math.round(height * ratio);
            context.setTransform(ratio, 0, 0, ratio, 0, 0);
        }
        physics.configure({width, height});
        scheduleDraw();
    }

    function setCenter(x, y) {
        view.x = clamp(x, 0.05, 0.95);
        view.y = clamp(y, 0.05, 0.95);
        scheduleDraw();
    }

    function reveal(node) {
        const point = toScreen(node);
        if (
            point.x < node.captionPadding.x ||
            point.x > width - node.captionPadding.x ||
            point.y < node.padding.top ||
            point.y > height - node.captionPadding.bottom
        ) {
            setCenter(node.x, node.y);
        }
    }

    function updateZoomButtons() {
        zoomButtons[0].setAttribute(
            "aria-disabled",
            String(view.zoom === minZoom),
        );
        zoomButtons[1].setAttribute(
            "aria-disabled",
            String(view.zoom === maxZoom),
        );
    }

    function zoomAt(level, anchor, world = toWorld(anchor)) {
        finishReveal();
        view.zoom = clamp(level, minZoom, maxZoom);
        updateCaptionDensity();
        setCenter(
            world.x - (anchor.x / width - 0.5) / view.zoom,
            world.y - (anchor.y / height - 0.5) / view.zoom,
        );
        updateZoomButtons();
    }

    function zoomBy(factor, anchor = {x: width / 2, y: height / 2}) {
        const level = clamp(view.zoom * factor, minZoom, maxZoom);
        if (level === view.zoom) return;
        zoomAt(level, anchor);
        movement.textContent = `Zoom ${Math.round(view.zoom * 100)} percent.`;
    }

    function constrainNode(node, x, y) {
        const inset = Math.min(node.padding.x / width, 0.5);
        node.x = clamp(x, inset, 1 - inset);
        node.y = clamp(
            y,
            Math.min(node.padding.top / height, 0.5),
            Math.max(0.5, 1 - node.padding.bottom / height),
        );
    }

    function moveNode(node, x, y) {
        constrainNode(node, x, y);
        physics.sync(node);
        scheduleDraw();
    }

    function nudge(direction, node) {
        finishReveal();
        const {x, y} = directions[direction];
        const dx = (x * 24) / (width * view.zoom);
        const dy = (y * 24) / (height * view.zoom);
        const toward = direction.slice(5).toLowerCase();
        if (node) {
            moveNode(node, node.x + dx, node.y + dy);
            physics.heat(0.25);
            reveal(node);
            movement.textContent = `${node.label} moved ${toward}.`;
        } else {
            setCenter(view.x + dx, view.y + dy);
            movement.textContent = `Map panned ${toward}.`;
        }
    }

    function stopGesture() {
        for (const [id, pointer] of pointers) {
            if (pointer.handle.hasPointerCapture(id))
                pointer.handle.releasePointerCapture(id);
        }
        pointers.clear();
        physics.release();
        gesture = undefined;
        map.removeAttribute("data-dragging");
    }

    function reset() {
        stopGesture();
        finishReveal();
        for (const item of layout) {
            moveNode(nodes.get(item.id), item.x, item.y);
        }
        Object.assign(view, defaultView);
        categoryPicker.value = "";
        search.value = "";
        filterNodes();
        select(nodes.get("home"));
        updateZoomButtons();
        scheduleDraw();
        movement.textContent = "Graph positions and zoom reset.";
    }

    function pinchPoints() {
        const [a, b] = pointers.values();
        return {
            center: {x: (a.x + b.x) / 2, y: (a.y + b.y) / 2},
            distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        };
    }

    function startPointer(event) {
        if (
            event.button !== 0 ||
            pointers.size >= 2 ||
            (pointers.size && event.pointerType !== "touch")
        )
            return;

        const button = event.target.closest(".atlas-node");
        const handle = button || map;
        finishReveal();
        const rect = map.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        const pointer = {x, y, handle, left: rect.left, top: rect.top};
        pointers.set(event.pointerId, pointer);
        handle.setPointerCapture(event.pointerId);

        if (pointers.size === 2) {
            physics.release();
            const {center, distance} = pinchPoints();
            gesture = {
                world: toWorld(center),
                distance,
                zoom: view.zoom,
                moved: true,
            };
            map.setAttribute("data-dragging", "");
        } else {
            const node = nodes.get(button?.dataset.node);
            const origin = node || view;
            gesture = {
                node,
                x,
                y,
                originX: origin.x,
                originY: origin.y,
                moved: false,
            };
            suppressClick = false;
        }
    }

    function movePointer(event) {
        const pointer = pointers.get(event.pointerId);
        if (!pointer) return;
        pointer.x = event.clientX - pointer.left;
        pointer.y = event.clientY - pointer.top;
        if (pointers.size === 2) {
            const {center, distance} = pinchPoints();
            zoomAt(
                (gesture.zoom * distance) / gesture.distance,
                center,
                gesture.world,
            );
            return;
        }

        const dx = pointer.x - gesture.x;
        const dy = pointer.y - gesture.y;
        if (!gesture.moved) {
            if (Math.hypot(dx, dy) < dragThreshold) return;
            gesture.moved = true;
            if (gesture.node) physics.pin(gesture.node);
            map.setAttribute("data-dragging", "");
        }
        const x = dx / (width * view.zoom);
        const y = dy / (height * view.zoom);
        if (gesture.node)
            moveNode(gesture.node, gesture.originX + x, gesture.originY + y);
        else setCenter(gesture.originX - x, gesture.originY - y);
    }

    function endPointer(event) {
        if (!pointers.delete(event.pointerId)) return;
        suppressClick = gesture.moved;
        if (pointers.size) {
            const [{x, y}] = pointers.values();
            gesture = {x, y, originX: view.x, originY: view.y, moved: true};
        } else {
            if (gesture.moved && gesture.node) {
                physics.release();
                movement.textContent = `${gesture.node.label} moved.`;
            }
            gesture = undefined;
            map.removeAttribute("data-dragging");
        }
    }

    function fit() {
        finishReveal();
        const shown = [...nodes.values()].filter((node) => !node.filtered);
        if (!shown.length) return;
        const xs = shown.map((node) => node.x);
        const ys = shown.map((node) => node.y);
        const left = Math.min(...xs);
        const right = Math.max(...xs);
        const top = Math.min(...ys);
        const bottom = Math.max(...ys);
        const spaceX =
            Math.max(...shown.map((node) => node.captionPadding.x)) + 22;
        const spaceY =
            Math.max(...shown.map((node) => node.captionPadding.bottom)) + 22;
        view.zoom = clamp(
            Math.min(
                (1 - (2 * spaceX) / width) / Math.max(right - left, 0.01),
                (1 - (2 * spaceY) / height) / Math.max(bottom - top, 0.01),
            ),
            minZoom,
            maxZoom,
        );
        setCenter((left + right) / 2, (top + bottom) / 2);
        updateCaptionDensity();
        updateZoomButtons();
        movement.textContent = "Graph fitted to view.";
    }

    function replay() {
        firstView = false;
        revealStartedAt = performance.now();
        scheduleDraw();
    }

    function finishReveal() {
        if (!firstView && revealStartedAt === undefined) return;
        firstView = false;
        revealStartedAt = undefined;
        scheduleDraw();
    }

    function updatePlayback() {
        physicsButton.textContent = playing ? "Pause physics" : "Run physics";
        physics.run(playing && visible && !document.hidden);
        if (visible && !document.hidden) {
            if (firstView && playing && !motionPreference.matches) replay();
            if (revealStartedAt !== undefined) scheduleDraw();
            firstView = false;
        }
    }

    function updateCaptionDensity() {
        map.toggleAttribute(
            "data-show-project-labels",
            Boolean(
                categoryPicker.value ||
                search.value.trim() ||
                view.zoom >= 1.65,
            ),
        );
    }

    function filterNodes() {
        finishReveal();
        const query = search.value.trim().toLowerCase();
        const category = nodes.get(categoryPicker.value);
        const home = nodes.get("home");
        let count = 0;
        for (const node of nodes.values()) {
            if (!node.project) continue;
            const text = [node.label, node.parent.label, ...node.project.tags]
                .join(" ")
                .toLowerCase();
            node.filtered = Boolean(
                (category && node.parent !== category) ||
                (query && !text.includes(query)),
            );
            if (!node.filtered) count++;
        }
        for (const node of nodes.values()) {
            if (node === home) node.filtered = Boolean(category || query);
            if (node.kind === "category") {
                node.filtered = node.children.every((child) => child.filtered);
            }
            node.button.toggleAttribute("data-filtered", node.filtered);
        }
        setHover();
        matches.hidden = !query;
        matches.value = count
            ? `${count} of ${PROJECTS.length + GROUP_PROJECTS.length} projects`
            : "No matching projects";
        if (selected.filtered) select(category || home);
        updateCaptionDensity();
        scheduleDraw();
    }

    categoryPicker.addEventListener("change", () => {
        filterNodes();
        const category = nodes.get(categoryPicker.value);
        select(category || nodes.get("home"));
        if (category || search.value.trim()) fit();
        else {
            Object.assign(view, defaultView);
            updateCaptionDensity();
            updateZoomButtons();
            scheduleDraw();
        }
    });

    function resizeNodes() {
        const scale = Number(nodeSize.value);
        map.style.setProperty("--node-scale", scale / 100);
        $("#atlas-node-size-value").value = `${scale}%`;
        resize();
    }

    function localPoint(event) {
        const bounds = map.getBoundingClientRect();
        return {x: event.clientX - bounds.left, y: event.clientY - bounds.top};
    }

    function setHover(node) {
        if (hovered === node) return;
        hovered = node;
        for (const entry of nodes.values()) {
            const related =
                !node ||
                entry === node ||
                entry === node.parent ||
                entry.parent === node;
            entry.button.toggleAttribute("data-muted", !related);
        }
        scheduleDraw();
    }

    map.addEventListener("pointerdown", startPointer);
    map.addEventListener("pointermove", movePointer);
    map.addEventListener("pointermove", (event) => {
        if (event.pointerType === "touch") return;
        setHover(
            gesture?.moved
                ? undefined
                : nodes.get(event.target.closest(".atlas-node")?.dataset.node),
        );
    });
    map.addEventListener("pointerleave", () => setHover());
    map.addEventListener("focusin", () => setHover());
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
        map.addEventListener(type, endPointer);
    }
    map.addEventListener(
        "click",
        (event) => {
            if (event.detail && suppressClick) {
                event.stopPropagation();
                suppressClick = false;
            }
        },
        {capture: true},
    );
    map.addEventListener("click", (event) => {
        if (event.target === map) select(nodes.get("home"));
    });
    map.addEventListener(
        "wheel",
        (event) => {
            if (
                event.ctrlKey ||
                event.metaKey ||
                !map.contains(document.activeElement)
            )
                return;
            event.preventDefault();
            const units =
                event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1;
            zoomBy(
                Math.exp(-clamp(event.deltaY * units, -120, 120) / 360),
                localPoint(event),
            );
        },
        {passive: false},
    );
    map.addEventListener("dblclick", (event) => {
        zoomBy(event.shiftKey ? 1 / 1.6 : 1.6, localPoint(event));
    });

    map.addEventListener("keydown", (event) => {
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (Object.hasOwn(directions, event.key)) {
            event.preventDefault();
            nudge(event.key, nodes.get(event.target.dataset.node));
        } else if (
            event.key === "+" ||
            event.key === "=" ||
            event.key === "-"
        ) {
            event.preventDefault();
            zoomBy(event.key === "-" ? 1 / 1.25 : 1.25);
        } else if (event.key.toLowerCase() === "f") {
            fit();
        } else if (
            event.key.toLowerCase() === "a" ||
            (event.key === " " && event.target === map)
        ) {
            event.preventDefault();
            replay();
        } else if (event.key === "Escape") {
            select(nodes.get("home"));
        } else if (event.key === "/" || event.key === "?") {
            event.preventDefault();
            event.stopPropagation();
            settings.open = true;
            if (event.key === "/") search.focus();
            else {
                shortcuts.open = true;
                $("summary", shortcuts).focus();
            }
        }
    });

    zoomButtons[0].addEventListener("click", () => zoomBy(1 / 1.25));
    zoomButtons[1].addEventListener("click", () => zoomBy(1.25));
    $("[data-reset]", controls).addEventListener("click", reset);
    $("[data-fit]", settings).addEventListener("click", fit);
    $("[data-replay]", settings).addEventListener("click", replay);
    settings.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || !settings.open) return;
        event.preventDefault();
        settings.open = false;
        $("summary", settings).focus();
    });
    physicsButton.addEventListener("click", () => {
        playing = !playing;
        if (playing) physics.heat(0.5);
        updatePlayback();
    });
    settings.addEventListener("input", ({target}) => {
        if (target === search) {
            filterNodes();
        } else if (target === labels) {
            map.toggleAttribute("data-hide-labels", !labels.checked);
        } else if (target === nodeSize) {
            resizeNodes();
        } else if (target === edgeWidth) {
            $("#atlas-edge-width-value").value = `${edgeWidth.value}%`;
        }
        scheduleDraw();
    });
    $("[data-reset-options]", settings).addEventListener("click", () => {
        search.value = "";
        labels.checked = true;
        arrows.checked = false;
        nodeSize.value = "100";
        edgeWidth.value = "100";
        $("#atlas-edge-width-value").value = "100%";
        map.removeAttribute("data-hide-labels");
        filterNodes();
        resizeNodes();
    });
    movePanel.addEventListener("click", (event) => {
        const button = event.target.closest("[data-direction]");
        if (button)
            nudge(
                button.dataset.direction,
                moveTarget.value === "node" ? selected : undefined,
            );
    });
    movePanel.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || !movePanel.open) return;
        movePanel.open = false;
        $("summary", movePanel).focus();
    });

    map.hidden = false;
    controls.hidden = false;
    settings.hidden = false;
    categoryPicker.closest(".atlas-category-picker").hidden = false;
    actions.hidden = false;
    readout.hidden = false;
    resize();
    select(selected);
    updateZoomButtons();
    if ("ResizeObserver" in window) new ResizeObserver(resize).observe(map);
    else addEventListener("resize", resize);
    if ("IntersectionObserver" in window) {
        new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            updatePlayback();
        }).observe(map);
    }
    document.addEventListener("visibilitychange", updatePlayback);
    motionPreference.addEventListener("change", ({matches: reduced}) => {
        playing = !reduced;
        if (reduced) finishReveal();
        updatePlayback();
    });
    updatePlayback();
}
