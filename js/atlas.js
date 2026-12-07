import {$, $$} from "./utils.js";
import {PROJECTS, GROUP_PROJECTS, ATLAS_LINKS} from "../data/projects.js";
import {createAtlasPhysics} from "./atlas-physics.js";
import {connectToolbox} from "./atlas-toolbox.js";

const projects = [...PROJECTS, ...GROUP_PROJECTS];
const directions = {
    ArrowLeft: {x: -1, y: 0},
    ArrowRight: {x: 1, y: 0},
    ArrowUp: {x: 0, y: -1},
    ArrowDown: {x: 0, y: 1},
};
const dragThreshold = 5;
const minZoom = 0.2;
const maxZoom = 4;
const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
const revealDuration = 520;
const revealLayerDelay = 165;
const revealProjectStagger = 24;
const pulseLimit = 24;

function seedOverview(home, nodes) {
    const visited = new Set();
    const positions = [];
    let slots = 0;

    function visit(node, depth) {
        visited.add(node);
        const start = slots;
        let height = 0;
        for (const neighbor of node.neighbors) {
            if (!visited.has(neighbor))
                height = Math.max(height, visit(neighbor, depth + 1) + 1);
        }
        slots += height ? 0.65 : 1;
        positions.push({node, depth, height, slot: (start + slots) / 2});
        return height;
    }

    visit(home, 0);
    for (const node of nodes) {
        if (!visited.has(node)) visit(node, 1);
    }
    for (const {node, depth, height, slot} of positions) {
        const angle = (slot / slots) * 2 * Math.PI - Math.PI / 6;
        // Give short and long branches a similar reach while spacing their nodes along the way.
        const innerRadius = 225;
        const outerRadius =
            480 + 10 * Math.min(depth, 5) + 30 * Math.sin(angle * 3);
        const progress = height ? (depth - 1) / (depth - 1 + height) : 1;
        const distance = depth
            ? innerRadius + progress * (outerRadius - innerRadius)
            : 0;
        node.x = Math.cos(angle) * distance;
        node.y = Math.sin(angle) * distance;
    }
}

const captionDirections = [
    [0, 1],
    [0, -1],
    [1, 0],
    [-1, 0],
    [0.65, 1],
    [-0.65, 1],
    [0.65, -1],
    [-0.65, -1],
    [1, 1],
    [-1, 1],
    [1, -1],
    [-1, -1],
];

function captionFits(occupied, left, top, width, height) {
    const right = left + width;
    const bottom = top + height;
    for (const box of occupied) {
        if (
            left < box.right + 2 &&
            right > box.left - 2 &&
            top < box.bottom + 2 &&
            bottom > box.top - 2
        )
            return false;
    }
    return true;
}

function findCaptionBox(node, occupied, width, height) {
    const {width: labelWidth, height: labelHeight} = node.captionSize;
    const minX = 12;
    const minY = 31;
    const maxX = width - labelWidth - minX;
    const maxY = height - labelHeight - 47;
    if (maxX < minX || maxY < minY) return false;

    const {x, y} = node.screen;
    const centerX = x - labelWidth / 2;
    const centerY = y - labelHeight / 2;
    const gap = node.radius + 7;
    let left;
    let top;
    for (let offset = 0; offset <= 48 && left === undefined; offset += 12) {
        const reachX = gap + labelWidth / 2 + offset;
        const reachY = gap + labelHeight / 2 + offset;
        for (const [dx, dy] of captionDirections) {
            const candidateX = clamp(centerX + dx * reachX, minX, maxX);
            const candidateY = clamp(centerY + dy * reachY, minY, maxY);
            if (
                !captionFits(
                    occupied,
                    candidateX,
                    candidateY,
                    labelWidth,
                    labelHeight,
                )
            )
                continue;
            left = candidateX;
            top = candidateY;
            break;
        }
    }

    // Reserve the nearest free patch for an overview caption in a dense layout.
    if (left === undefined && node.persistentCaption) {
        let bestDistance = Infinity;
        for (let py = minY; py <= maxY; py += 8) {
            for (let px = minX; px <= maxX; px += 8) {
                const distance = (px - centerX) ** 2 + (py - centerY) ** 2;
                if (
                    distance >= bestDistance ||
                    !captionFits(occupied, px, py, labelWidth, labelHeight)
                )
                    continue;
                bestDistance = distance;
                left = px;
                top = py;
            }
        }
    }

    if (left === undefined) return false;
    node.captionBox.left = left;
    node.captionBox.top = top;
    node.captionBox.right = left + labelWidth;
    node.captionBox.bottom = top + labelHeight;
    return true;
}

export function initAtlas() {
    const map = $("#atlas-map");
    const canvas = $("canvas", map);
    const context = canvas.getContext("2d");
    const lowEndDevice = navigator.hardwareConcurrency < 4;
    const pulseCanvas = $(".atlas-pulses", map);
    const pulses = lowEndDevice ? null : pulseCanvas.getContext("2d");
    pulseCanvas.hidden = lowEndDevice;
    map.toggleAttribute("data-pulses", !lowEndDevice);
    const hudCounts = $("[data-atlas-counts]", map);
    const hudCoordinates = $("[data-atlas-coordinates]", map);
    const hudZoom = $("[data-atlas-zoom]", map);
    const hudSimulation = $("[data-atlas-simulation]", map);
    const hudBoot = $("[data-atlas-boot]", map);
    const preview = $("#atlas-preview", map);
    const previewTitle = $("#atlas-preview-title", preview);
    const previewLine = $("p", preview);
    const previewTags = $("ul", preview);
    const previewAction = $("button", preview);
    const selection = $("#atlas-selection");
    const hint = $("#atlas-hint");
    const readout = $(".atlas-readout");
    const legend = $(".atlas-legend");
    const skillStatus = $(".atlas-skill-status");
    const skillSummary = $("span", skillStatus);
    const categoryButtons = new Map(
        $$("button", legend).map((chip) => [chip.textContent.trim(), chip]),
    );
    const categories = new Set();
    const controls = $(".atlas-controls");
    const zoomButtons = $$("[data-zoom]", controls);
    const settings = $(".atlas-settings");
    const shortcuts = $(".atlas-shortcuts", settings);
    const physicsButton = $("[data-toggle-physics]", settings);
    const search = $("#atlas-search");
    const matches = $("#atlas-match-count");
    const labels = $("#atlas-labels");
    const arrows = $("#atlas-arrows");
    const nodeSize = $("#atlas-node-size");
    const edgeWidth = $("#atlas-edge-width");
    const nodeRepulsion = $("#atlas-node-repulsion");
    const edgeRepulsion = $("#atlas-edge-repulsion");
    const movePanel = $(".atlas-move");
    const moveTarget = $("#atlas-move-target");
    const moveProjectOption = $('option[value="node"]', moveTarget);
    const movement = $("#atlas-movement");
    const nodes = new Map();
    const pointers = new Map();
    const view = {x: 0, y: 0, zoom: 1};
    const compactLayout = matchMedia("(max-width: 40rem)");
    const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
    let playing = !motionPreference.matches;
    let visible = !("IntersectionObserver" in window);
    const finePointer = matchMedia(
        "(any-hover: hover) and (any-pointer: fine)",
    );
    let revealing = !motionPreference.matches;
    let revealStartedAt;
    let revealElapsed = 0;
    let bootLength = -1;
    let motionRunning = false;
    let pulseTime = 0;
    let pulseFrame;
    let pulsePainted = false;
    let sceneDirty = true;
    let hovered;
    let width = 0;
    let height = 0;
    let frame;
    let gesture;
    let suppressClick = false;
    let autoFit = true;
    let overviewZoom = 1;
    let cursor;
    let cursorMoved = false;
    let previewNode;
    let previewTimer;
    let previewCandidate;
    let dismissedPreview;
    let highlightedSkill;
    let pinnedSkill;

    const home = {
        id: "home",
        label: "Portfolio overview",
        kind: "home",
        fx: 0,
        fy: 0,
    };
    const captionBoxes = [];
    const captionOrder = new Set();
    const occupied = [];
    const entries = [
        home,
        ...projects.map((project) => ({
            id: project.r,
            label: project.t,
            kind: "project",
            project,
        })),
    ];

    for (const [index, node] of entries.entries()) {
        node.neighbors = new Set();
        node.screen = {x: NaN, y: NaN, reveal: NaN, pop: NaN};
        node.dotBox = {};
        node.captionBox = {};
        node.persistentCaption =
            !node.project || Boolean(node.project.featured);
        nodes.set(node.id, node);

        const button = document.createElement("button");
        node.button = button;
        button.type = "button";
        button.className = "atlas-node";
        button.dataset.node = node.id;
        button.dataset.kind = node.kind;
        button.setAttribute("aria-label", node.label);
        const dot = document.createElement("span");
        dot.className = "atlas-dot";
        dot.setAttribute("aria-hidden", "true");
        node.dot = dot;
        button.append(dot);
        const label = document.createElement("span");
        label.className = "atlas-label";
        label.textContent = node.project
            ? `${String(index).padStart(2, "0")} / ${node.project.atlasLabel || node.label}`
            : "00 / Home";
        label.setAttribute("data-unplaced", "");
        label.setAttribute("aria-hidden", "true");
        node.caption = label;

        if (node.project) {
            node.category = node.project.category || "Group Projects";
            node.color =
                categoryButtons.get(node.category)?.dataset.color ||
                node.project.c;
            button.dataset.color = node.color;
            button.toggleAttribute(
                "data-featured",
                Boolean(node.project.featured),
            );
            button.dataset.project = node.project.r;
            button.setAttribute("aria-haspopup", "dialog");
            node.searchText = [
                node.label,
                node.id,
                node.category,
                node.project.k,
                ...node.project.tags,
            ]
                .join(" ")
                .toLowerCase();
        } else {
            const logo = document.createElement("img");
            logo.src = "logo.svg";
            logo.alt = "";
            logo.width = 350;
            logo.height = 350;
            logo.draggable = false;
            dot.append(logo);
        }
        button.addEventListener("click", () => select(node));
        button.addEventListener("focus", () => {
            if (button.matches(":focus-visible")) {
                finishReveal();
                reveal(node);
            }
        });
        map.append(button, label);
    }

    const edges = ATLAS_LINKS.map(([source, target], index) => ({
        source: nodes.get(source),
        target: nodes.get(target),
        bend: index % 2 ? 0.08 : -0.08,
        phase: (index * 0.31) % 1,
    })).filter(({source, target}) => source && target);
    for (const {source, target} of edges) {
        source.neighbors.add(target);
        target.neighbors.add(source);
    }
    const featured = entries.filter((node) => node.project?.featured);
    for (const node of entries) {
        if (!node.project) continue;
        const scale =
            (node.project.featured ? 1.6 : 1) +
            Math.min(0.3, node.neighbors.size * 0.07);
        node.button.style.setProperty("--node-scale", scale);
    }
    const clusters = new Map();
    const categoryOrder = new Set([
        ...categoryButtons.keys(),
        ...entries.map((node) => node.category),
    ]);
    for (const category of categoryOrder) {
        const node = entries.find((entry) => entry.category === category);
        if (!node?.project) {
            categoryButtons.get(category)?.remove();
            categoryButtons.delete(category);
            continue;
        }
        clusters.set(category, {
            nodes: entries.filter((entry) => entry.category === category),
        });
        let chip = categoryButtons.get(category);
        if (!chip) {
            chip = document.createElement("button");
            chip.type = "button";
            chip.dataset.color = node.color;
            chip.textContent = category;
            categoryButtons.set(category, chip);
            legend.append(chip);
        }
        chip.setAttribute("aria-pressed", "false");
        chip.setAttribute("aria-controls", map.id);
        chip.addEventListener("click", () => {
            if (!categories.delete(category)) categories.add(category);
            filterNodes();
            frameNodes();
        });
    }

    const bootLog = [
        "> init atlas",
        `> loading ${entries.length} nodes`,
        `> linking ${edges.length} edges`,
        "> ready",
    ].join("… ");
    let selected = home;
    seedOverview(home, nodes.values());
    const physics = createAtlasPhysics(
        nodes,
        edges,
        onPhysicsTick,
        readRepulsion(),
        !lowEndDevice,
    );
    const wave = [home];
    home.revealAt = 0;
    for (const node of wave) {
        for (const neighbor of node.neighbors) {
            if (neighbor.revealAt !== undefined) continue;
            neighbor.revealAt = node.revealAt + revealLayerDelay;
            wave.push(neighbor);
        }
    }
    const waveCounts = new Map();
    for (const node of nodes.values()) {
        const layer = node.revealAt ?? revealLayerDelay;
        const index = waveCounts.get(layer) || 0;
        node.revealAt = layer + index * revealProjectStagger;
        waveCounts.set(layer, index + 1);
    }
    const waveEnd =
        Math.max(...[...nodes.values()].map((node) => node.revealAt)) +
        revealDuration;

    const clearSkill = connectToolbox(entries, (highlighted, pinned) => {
        highlightedSkill = highlighted;
        pinnedSkill = pinned;
        updateHighlights();
        updateSkillSummary();
        scheduleDraw();
    });
    $("[data-clear-skill]", skillStatus).addEventListener("click", () => {
        clearSkill();
        map.focus({preventScroll: true});
    });

    function select(node) {
        selected = node;
        moveProjectOption.disabled = !node.project;
        if (!node.project) moveTarget.value = "map";
        for (const entry of nodes.values()) {
            entry.button.setAttribute("aria-pressed", String(entry === node));
            entry.button.toggleAttribute(
                "data-connected",
                Boolean(node.project) &&
                    (entry === node || node.neighbors.has(entry)),
            );
        }

        selection.textContent = node.project
            ? node.label
            : "Explore the network";
        updateHint();

        scheduleDraw();
    }

    function updateHint(
        count = entries.filter((node) => node.project && !node.filtered).length,
    ) {
        if (selected.project)
            hint.textContent = selected.project.tags.join(" · ");
        else if (!count) hint.textContent = "No matching projects.";
        else
            hint.textContent = `${count} ${count === 1 ? "project" : "projects"}. Select a node to open its details.`;
    }

    function toScreen(point) {
        return {
            x: width / 2 + (point.x - view.x) * view.zoom,
            y: height / 2 + (point.y - view.y) * view.zoom,
        };
    }

    function toWorld(point) {
        return {
            x: view.x + (point.x - width / 2) / view.zoom,
            y: view.y + (point.y - height / 2) / view.zoom,
        };
    }

    let link;
    let hudLine;
    let clear;
    let pulseInk;

    function readColors() {
        const styles = getComputedStyle(map);
        const read = (token) => styles.getPropertyValue(token).trim();
        const palette = new Map();
        link = read("--atlas-link");
        hudLine = read("--hud-line");
        clear = read("--atlas-clear");
        pulseInk = read("--hud-text");
        for (const node of entries) {
            if (!node.color) node.ink = read("--atlas-accent");
            else {
                if (!palette.has(node.color))
                    palette.set(node.color, read(`--neon-${node.color}`));
                node.ink = palette.get(node.color);
            }
        }
        for (const edge of edges) edge.gradient = undefined;
        scheduleDraw();
    }

    function positionCaptions(focused) {
        captionBoxes.length = 0;
        captionOrder.clear();
        occupied.length = 0;
        for (const node of entries) {
            const {x, y} = node.screen;
            node.placed = false;
            node.inView =
                labels.checked &&
                !node.filtered &&
                x >= 0 &&
                x <= width &&
                y >= 0 &&
                y <= height;
            if (!node.inView) continue;
            const radius = node.radius + 3;
            node.dotBox.left = x - radius;
            node.dotBox.right = x + radius;
            node.dotBox.top = y - radius;
            node.dotBox.bottom = y + radius;
            occupied.push(node.dotBox);
        }

        if (labels.checked) {
            captionOrder.add(home);
            for (const node of featured) captionOrder.add(node);
            for (const focus of [focused, hovered, selected]) {
                if (!focus) continue;
                captionOrder.add(focus);
                if (focus === hovered || focus === focused) {
                    for (const neighbor of focus.neighbors)
                        captionOrder.add(neighbor);
                }
            }
            if (search.value.trim() || view.zoom >= overviewZoom * 1.65) {
                for (const node of entries) captionOrder.add(node);
            }
            for (const node of captionOrder) {
                if (
                    node === previewNode ||
                    !node.inView ||
                    !findCaptionBox(node, occupied, width, height)
                )
                    continue;
                node.placed = true;
                occupied.push(node.captionBox);
                captionBoxes.push(node);
                const x = node.captionBox.left;
                const y = node.captionBox.top;
                const reveal = node.screen.reveal;
                if (node.captionReveal !== reveal)
                    node.caption.style.setProperty("--reveal", reveal);
                node.captionReveal = reveal;
                if (node.captionX !== x)
                    node.caption.style.setProperty("--label-x", `${x}px`);
                if (node.captionY !== y)
                    node.caption.style.setProperty("--label-y", `${y}px`);
                node.captionX = x;
                node.captionY = y;
            }
        }
        for (const node of entries) {
            node.caption.toggleAttribute("data-unplaced", !node.placed);
        }
        return captionBoxes;
    }

    function updateBoot() {
        const length = revealing
            ? Math.floor(bootLog.length * clamp(revealElapsed / waveEnd, 0, 1))
            : bootLog.length;
        if (length === bootLength) return;
        bootLength = length;
        // Keep the latest terminal message in the small HUD readout.
        const typed = bootLog.slice(0, length);
        hudBoot.textContent = typed.slice(typed.lastIndexOf(">"));
    }

    function focusedNode() {
        const element = document.activeElement;
        if (preview.contains(element)) return previewNode;
        return element?.matches(":focus-visible")
            ? nodes.get(element.dataset.node)
            : undefined;
    }

    function draw(now) {
        frame = undefined;
        if (document.hidden) return;

        if (revealing && visible) {
            revealStartedAt ??= now - revealElapsed;
            revealElapsed = now - revealStartedAt;
            if (revealElapsed >= waveEnd) revealing = false;
            sceneDirty = true;
        }
        updateBoot();
        updateCursor();
        if (sceneDirty) {
            sceneDirty = false;
            drawScene();
            positionPreview();
        }
        drawPulses(now);
        if (visible && (revealing || (motionRunning && pulses))) requestDraw();
    }

    function drawScene() {
        for (const node of entries) {
            const {screen, button} = node;
            const x = width / 2 + (node.x - view.x) * view.zoom;
            const y = height / 2 + (node.y - view.y) * view.zoom;
            const progress = revealing
                ? clamp((revealElapsed - node.revealAt) / revealDuration, 0, 1)
                : 1;
            const reveal = progress * progress * (3 - 2 * progress);
            if (screen.x !== x) button.style.setProperty("--x", `${x}px`);
            if (screen.y !== y) button.style.setProperty("--y", `${y}px`);
            const pop =
                progress < 1
                    ? 1 -
                      (1 - progress) ** 2 *
                          Math.cos(progress * Math.PI * 2) *
                          0.42
                    : 1;
            if (screen.reveal !== reveal)
                button.style.setProperty("--reveal", reveal);
            if (screen.pop !== pop) button.style.setProperty("--pop", pop);
            screen.pop = pop;
            screen.x = x;
            screen.y = y;
            screen.reveal = reveal;
        }
        const focused = focusedNode();
        const captions = positionCaptions(focused);
        if (!context) return;

        context.clearRect(0, 0, width, height);
        drawClusters();
        if (!home.filtered) drawPolarGrid();
        const focus = hovered || focused;
        const selectionFocus = selected.project ? selected : undefined;
        const edgeScale = Number(edgeWidth.value) / 100;
        for (const edge of edges) {
            const {source, target, bend} = edge;
            edge.reveal =
                source.filtered || target.filtered
                    ? 0
                    : Math.min(source.screen.reveal, target.screen.reveal);
            if (!edge.reveal) continue;
            const from = source.screen;
            const to = target.screen;
            edge.active =
                source === focus ||
                target === focus ||
                source === selectionFocus ||
                target === selectionFocus;
            edge.cx = (from.x + to.x) / 2 - (to.y - from.y) * bend;
            edge.cy = (from.y + to.y) / 2 + (to.x - from.x) * bend;
            if (
                !edge.gradient ||
                edge.x1 !== from.x ||
                edge.y1 !== from.y ||
                edge.x2 !== to.x ||
                edge.y2 !== to.y
            ) {
                const gradient = context.createLinearGradient(
                    from.x,
                    from.y,
                    to.x,
                    to.y,
                );
                gradient.addColorStop(0, source.ink);
                gradient.addColorStop(1, target.ink);
                edge.gradient = gradient;
                edge.x1 = from.x;
                edge.y1 = from.y;
                edge.x2 = to.x;
                edge.y2 = to.y;
            }
            const skillDimmed =
                highlightedSkill &&
                !highlightedSkill.nodes.has(source) &&
                !highlightedSkill.nodes.has(target);
            const muted = skillDimmed || focus || selectionFocus;
            context.globalAlpha =
                edge.reveal * (edge.active ? 0.92 : muted ? 0.21 : 0.5);
            context.strokeStyle = edge.gradient;
            context.lineWidth = (edge.active ? 1.8 : 0.95) * edgeScale;
            if (edge.active) {
                context.shadowColor = target.ink;
                context.shadowBlur = 7;
            }
            context.beginPath();
            context.moveTo(from.x, from.y);
            context.quadraticCurveTo(edge.cx, edge.cy, to.x, to.y);
            context.stroke();
            context.shadowBlur = 0;
            if (arrows.checked) {
                drawArrow(edge.cx, edge.cy, to, target.radius + 5, target.ink);
                drawArrow(
                    edge.cx,
                    edge.cy,
                    from,
                    source.radius + 5,
                    source.ink,
                );
            }
        }
        context.lineWidth = 0.9;
        for (const node of captions) {
            const box = node.captionBox;
            const {x, y, reveal} = node.screen;
            const endX = clamp(x, box.left, box.right);
            const endY = clamp(y, box.top, box.bottom);
            if (Math.hypot(endX - x, endY - y) <= node.radius + 12) continue;
            context.globalAlpha = reveal * 0.45;
            context.strokeStyle = link;
            context.beginPath();
            context.moveTo(x, y);
            context.lineTo(endX, endY);
            context.stroke();
        }
        context.globalAlpha = 1;
    }

    function drawPulses(now) {
        if (!pulses) return;
        if (!motionRunning) {
            if (pulsePainted) pulses.clearRect(0, 0, width, height);
            pulsePainted = false;
            return;
        }
        if (pulseFrame !== undefined && now - pulseFrame < 30) return;
        pulseTime +=
            pulseFrame === undefined ? 0 : Math.min(64, now - pulseFrame);
        pulseFrame = now;
        if (pulsePainted) pulses.clearRect(0, 0, width, height);
        pulsePainted = false;

        let count = 0;
        pulses.fillStyle = pulseInk;
        for (const edge of edges) {
            if (!edge.reveal) continue;
            const fromHome = edge.source === home || edge.target === home;
            if (!edge.active && !fromHome) continue;
            const progress =
                (pulseTime / (edge.active ? 2700 : 10500) + edge.phase) % 1;
            const span = edge.active ? 1 : 0.35;
            if (progress >= span) continue;
            let t = progress / span;
            const opacity = Math.min(t * 7, (1 - t) * 7, 1);
            if (!edge.active && edge.target === home) t = 1 - t;
            const rest = 1 - t;
            const x =
                rest ** 2 * edge.source.screen.x +
                2 * t * rest * edge.cx +
                t ** 2 * edge.target.screen.x;
            const y =
                rest ** 2 * edge.source.screen.y +
                2 * t * rest * edge.cy +
                t ** 2 * edge.target.screen.y;
            if (x < 0 || x > width || y < 0 || y > height) continue;
            pulses.globalAlpha =
                opacity * edge.reveal * (edge.active ? 0.95 : 0.55);
            pulses.beginPath();
            pulses.arc(x, y, edge.active ? 2.1 : 1.55, 0, Math.PI * 2);
            pulses.fill();
            pulsePainted = true;
            if (++count === pulseLimit) break;
        }
    }

    function updateCursor() {
        if (!cursorMoved && !sceneDirty) return;
        const moved = cursorMoved;
        cursorMoved = false;
        if (!cursor) {
            if (hudCoordinates.textContent !== "X — / Y —")
                hudCoordinates.textContent = "X — / Y —";
            return;
        }
        const x = view.x + (cursor.x - width / 2) / view.zoom;
        const y = view.y + (cursor.y - height / 2) / view.zoom;
        const text = `X ${Math.round(x)} / Y ${Math.round(y)}`;
        if (hudCoordinates.textContent !== text)
            hudCoordinates.textContent = text;
        if (moved) {
            if (
                motionRunning &&
                finePointer.matches &&
                !gesture &&
                !hovered &&
                !previewNode
            ) {
                physics.setPointer({x, y, radius: 56 / view.zoom});
            } else physics.setPointer();
        }
    }

    function drawClusters() {
        context.globalCompositeOperation = "lighter";
        for (const cluster of clusters.values()) {
            let count = 0;
            let sumX = 0;
            let sumY = 0;
            let sumDistance = 0;
            let reveal = 0;
            for (const node of cluster.nodes) {
                const screen = node.screen;
                if (
                    node.filtered ||
                    !screen.reveal ||
                    screen.x < 0 ||
                    screen.x > width ||
                    screen.y < 0 ||
                    screen.y > height
                )
                    continue;
                count++;
                sumX += screen.x;
                sumY += screen.y;
                sumDistance += screen.x * screen.x + screen.y * screen.y;
                reveal += screen.reveal;
            }
            if (count < 2) continue;
            const x = sumX / count;
            const y = sumY / count;
            const spread = Math.sqrt(
                Math.max(0, sumDistance / count - x * x - y * y),
            );
            const radius = clamp(
                spread * 1.4,
                36,
                Math.min(width, height) * 0.52,
            );
            const glow = context.createRadialGradient(x, y, 0, x, y, radius);
            glow.addColorStop(0, cluster.nodes[0].ink);
            glow.addColorStop(1, clear);
            context.globalAlpha = (0.095 * reveal) / count;
            context.fillStyle = glow;
            context.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
        }
        context.globalCompositeOperation = "source-over";
        context.globalAlpha = 1;
    }

    function drawPolarGrid() {
        const {x, y} = home.screen;
        const step = Math.min(width, height) * 0.108;
        const radius = step * 4;
        context.strokeStyle = hudLine;
        context.globalAlpha = 0.46;
        context.lineWidth = 0.8;
        context.beginPath();
        for (let ring = 1; ring <= 4; ring++) {
            const r = ring * step;
            context.moveTo(x + r, y);
            context.arc(x, y, r, 0, Math.PI * 2);
        }
        for (let tick = 0; tick < 48; tick++) {
            const angle = (tick * Math.PI) / 24;
            const cos = Math.cos(angle);
            const sin = Math.sin(angle);
            const inner = radius - (tick % 4 ? 3 : 8);
            context.moveTo(x + cos * inner, y + sin * inner);
            context.lineTo(x + cos * radius, y + sin * radius);
        }
        context.stroke();
        context.globalAlpha = 1;
    }

    function drawArrow(x, y, to, gap, color) {
        const dx = to.x - x;
        const dy = to.y - y;
        const distance = Math.hypot(dx, dy);
        if (distance < gap + 10) return;
        const ux = dx / distance;
        const uy = dy / distance;
        const tipX = to.x - ux * gap;
        const tipY = to.y - uy * gap;
        const length = 5 + context.lineWidth * 2;
        context.fillStyle = color;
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

    function requestDraw() {
        if (!document.hidden) frame ??= requestAnimationFrame(draw);
    }

    function scheduleDraw() {
        sceneDirty = true;
        requestDraw();
    }

    function resize() {
        width = map.clientWidth;
        height = map.clientHeight;
        for (const node of nodes.values()) {
            node.radius = node.dot.offsetWidth / 2;
            node.targetRadius = node.button.offsetWidth / 2;
            if (node.caption) {
                node.captionSize = {
                    width: node.caption.offsetWidth,
                    height: node.caption.offsetHeight,
                };
            }
        }
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
        context?.setTransform(ratio, 0, 0, ratio, 0, 0);
        if (pulses) {
            pulseCanvas.width = canvas.width;
            pulseCanvas.height = canvas.height;
            pulses.setTransform(ratio, 0, 0, ratio, 0, 0);
        }
        if (previewNode) measurePreview();
        readColors();
        if (autoFit) frameNodes();
        scheduleDraw();
    }

    function setCenter(x, y) {
        autoFit = false;
        view.x = x;
        view.y = y;
        scheduleDraw();
    }

    function reveal(node) {
        const point = toScreen(node);
        const margin = Math.max(18, node.targetRadius + 4);
        const x = clamp(point.x, margin, width - margin);
        const yMargin = Math.max(35, margin);
        const y = clamp(point.y, yMargin, height - yMargin);
        if (point.x !== x || point.y !== y)
            setCenter(
                view.x + (point.x - x) / view.zoom,
                view.y + (point.y - y) / view.zoom,
            );
    }

    function updateZoomButtons() {
        hudZoom.textContent = `Zoom ${view.zoom.toFixed(2)}×`;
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
        setCenter(
            world.x - (anchor.x - width / 2) / view.zoom,
            world.y - (anchor.y - height / 2) / view.zoom,
        );
        updateZoomButtons();
    }

    function zoomBy(factor, anchor = {x: width / 2, y: height / 2}) {
        const level = clamp(view.zoom * factor, minZoom, maxZoom);
        if (level === view.zoom) return;
        zoomAt(level, anchor);
        movement.textContent = `Zoom ${Math.round(view.zoom * 100)} percent.`;
    }

    function moveNode(node, x, y) {
        physics.move(node, x, y);
        scheduleDraw();
    }

    function nudge(direction, node) {
        finishReveal();
        const {x, y} = directions[direction];
        const dx = (x * 24) / view.zoom;
        const dy = (y * 24) / view.zoom;
        const toward = direction.slice(5).toLowerCase();
        if (node?.project) {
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
        physics.reset();
        search.value = "";
        categories.clear();
        clearSkill();
        filterNodes();
        select(home);
        frameNodes();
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
            preview.contains(event.target) ||
            pointers.size >= 2 ||
            (pointers.size && event.pointerType !== "touch")
        )
            return;

        const button = event.target.closest(".atlas-node");
        const handle = button || map;
        finishReveal();
        physics.setPointer();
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
            const node = nodes.get(button?.dataset.project);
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
        const x = dx / view.zoom;
        const y = dy / view.zoom;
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

    function frameNodes() {
        autoFit = true;
        const shown = [...nodes.values()].filter((node) => !node.filtered);
        if (!shown.length) return;
        const xs = shown.map((node) => node.x);
        const ys = shown.map((node) => node.y);
        const left = Math.min(...xs);
        const right = Math.max(...xs);
        const top = Math.min(...ys);
        const bottom = Math.max(...ys);
        view.x = home.filtered ? (left + right) / 2 : home.x;
        view.y = home.filtered ? (top + bottom) / 2 : home.y;
        const spanX = 2 * Math.max(view.x - left, right - view.x, 1);
        const spanY = 2 * Math.max(view.y - top, bottom - view.y, 1);
        const horizontalPadding = compactLayout.matches ? 19 : 29;
        const verticalPadding = compactLayout.matches ? 36 : 42;
        view.zoom = clamp(
            Math.min(
                (width - horizontalPadding * 2) / spanX,
                (height - verticalPadding * 2) / spanY,
            ),
            minZoom,
            maxZoom,
        );
        if (!home.filtered) overviewZoom = view.zoom;
        updateZoomButtons();
        scheduleDraw();
    }

    function fit() {
        finishReveal();
        frameNodes();
        movement.textContent = "Graph fitted to view.";
    }

    function onPhysicsTick() {
        if (autoFit) {
            const xLimit = width / 2 - 18;
            const yLimit = height / 2 - 33;
            for (const node of entries) {
                if (node.filtered) continue;
                if (
                    Math.abs(node.x - view.x) * view.zoom > xLimit ||
                    Math.abs(node.y - view.y) * view.zoom > yLimit
                ) {
                    frameNodes();
                    break;
                }
            }
        }
        scheduleDraw();
    }

    function replay() {
        if (motionPreference.matches) return;
        revealing = true;
        revealElapsed = 0;
        revealStartedAt = undefined;
        scheduleDraw();
    }

    function finishReveal() {
        if (!revealing) return;
        revealing = false;
        revealStartedAt = undefined;
        scheduleDraw();
    }

    function updatePlayback() {
        const onscreen = visible && !document.hidden;
        const simRunning = playing && onscreen;
        motionRunning = simRunning && !motionPreference.matches;
        physicsButton.textContent = playing ? "Pause physics" : "Run physics";
        physics.run(simRunning);
        map.toggleAttribute("data-motion", motionRunning);
        hudSimulation.textContent = simRunning ? "Sim running" : "Sim paused";
        if (!motionRunning) {
            pulseFrame = undefined;
            physics.setPointer();
        }
        if (!onscreen) {
            revealStartedAt = undefined;
            if (frame !== undefined) cancelAnimationFrame(frame);
            frame = undefined;
        }
        requestDraw();
    }

    function readRepulsion() {
        return {
            node: nodeRepulsion.valueAsNumber,
            edge: edgeRepulsion.valueAsNumber,
        };
    }

    function updateRepulsion() {
        $("#atlas-node-repulsion-value").value = nodeRepulsion.value;
        $("#atlas-edge-repulsion-value").value = edgeRepulsion.value;
        physics.setRepulsion(readRepulsion());
    }

    function filterNodes() {
        finishReveal();
        const query = search.value.trim().toLowerCase();
        let count = 0;
        for (const [category, chip] of categoryButtons) {
            chip.setAttribute("aria-pressed", String(categories.has(category)));
        }
        for (const node of nodes.values()) {
            node.filtered = Boolean(query);
            if (node.project) {
                node.filtered =
                    !node.searchText.includes(query) ||
                    (categories.size > 0 && !categories.has(node.category));
                if (!node.filtered) count++;
            }
            node.button.toggleAttribute("data-filtered", node.filtered);
        }
        updateCounts(count);
        updateSkillSummary();
        setHover();
        updatePreview();
        matches.hidden = !query;
        matches.value = count
            ? `${count} of ${projects.length} projects`
            : "No matching projects";
        if (selected.filtered) select(home);
        updateHint(count);
        scheduleDraw();
    }

    function updateCounts(projectCount) {
        const nodeCount = projectCount + Number(!home.filtered);
        const edgeCount = edges.filter(
            ({source, target}) => !source.filtered && !target.filtered,
        ).length;
        hudCounts.textContent = `Nodes ${nodeCount} · Links ${edgeCount}`;
    }

    function resizeNodes() {
        const scale = Number(nodeSize.value);
        map.style.setProperty("--node-user-scale", scale / 100);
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
        updateHighlights();
        updatePreview();
        scheduleDraw();
    }

    function updateHighlights() {
        for (const entry of entries) {
            const matched = highlightedSkill?.nodes.has(entry) || false;
            const related =
                !hovered || entry === hovered || hovered.neighbors.has(entry);
            entry.button.toggleAttribute("data-highlighted", matched);
            entry.button.toggleAttribute(
                "data-muted",
                highlightedSkill ? !matched : !related,
            );
        }
    }

    function updateSkillSummary() {
        skillStatus.hidden = !pinnedSkill;
        if (!pinnedSkill) return;
        let count = 0;
        for (const node of pinnedSkill.nodes) if (!node.filtered) count++;
        skillSummary.textContent = `${pinnedSkill.label} · ${count} visible ${count === 1 ? "project" : "projects"}`;
    }

    function measurePreview() {
        previewNode.previewWidth = preview.offsetWidth;
        previewNode.previewHeight = preview.offsetHeight;
    }

    function positionPreview() {
        if (!previewNode) return;
        const {screen, previewWidth, previewHeight, targetRadius} = previewNode;
        const inset = 12;
        const gap = targetRadius + 5;
        const right = screen.x + gap;
        const left = screen.x - gap - previewWidth;
        const maxX = width - previewWidth - inset;
        const maxY = height - previewHeight - 36;
        const below = screen.y + gap;
        const above = screen.y - gap - previewHeight;
        const beside = right <= maxX || left >= inset;
        const x = clamp(
            beside
                ? right <= maxX
                    ? right
                    : left
                : screen.x - previewWidth / 2,
            inset,
            maxX,
        );
        const y = clamp(
            beside
                ? screen.y - previewHeight / 2
                : below <= maxY
                  ? below
                  : above,
            36,
            maxY,
        );
        preview.style.translate = `${Math.round(x)}px ${Math.round(y)}px`;
    }

    function showPreview(node) {
        if (previewNode === node) return;
        previewNode?.button.removeAttribute("aria-details");
        previewNode = node;
        preview.hidden = !node;
        if (node) {
            // Place the action immediately after its trigger in sequential focus order.
            node.caption.after(preview);
            node.button.setAttribute("aria-details", preview.id);
            preview.dataset.color = node.color;
            previewTitle.textContent = node.label;
            previewLine.textContent = node.project.line;
            previewTags.replaceChildren(
                ...node.project.tags.map((tag) => {
                    const item = document.createElement("li");
                    item.textContent = tag;
                    return item;
                }),
            );
            previewAction.dataset.project = node.id;
            measurePreview();
            positionPreview();
        }
        scheduleDraw();
    }

    function updatePreview() {
        if (previewNode && document.activeElement?.closest("#drawer[open]"))
            return;
        const focused = focusedNode();
        const candidate = focused || hovered;
        if (candidate !== previewCandidate) {
            clearTimeout(previewTimer);
            dismissedPreview = undefined;
            previewCandidate = candidate;
        }
        const node =
            candidate?.project &&
            !candidate.filtered &&
            candidate !== dismissedPreview
                ? candidate
                : undefined;
        clearTimeout(previewTimer);
        if (node === previewNode) return;
        if ((node && focused === node) || previewNode?.filtered)
            showPreview(node);
        else
            previewTimer = setTimeout(
                () => showPreview(node),
                node ? 180 : 230,
            );
    }

    function dismissPreview(event) {
        if (event.key !== "Escape" || !previewNode) return false;
        clearTimeout(previewTimer);
        dismissedPreview = previewNode;
        if (preview.contains(document.activeElement))
            previewNode.button.focus({preventScroll: true});
        showPreview();
        return true;
    }

    map.addEventListener("pointerdown", startPointer);
    map.addEventListener("pointermove", movePointer);
    map.addEventListener("pointermove", (event) => {
        if (event.pointerType === "touch") return;
        cursor = localPoint(event);
        cursorMoved = true;
        requestDraw();
        if (!finePointer.matches) return;
        setHover(
            gesture?.moved
                ? undefined
                : preview.contains(event.target)
                  ? previewNode
                  : nodes.get(
                        event.target.closest(".atlas-node")?.dataset.node,
                    ),
        );
    });
    map.addEventListener("pointerleave", () => {
        cursor = undefined;
        cursorMoved = true;
        physics.setPointer();
        setHover();
        requestDraw();
    });
    map.addEventListener("focusin", () => {
        updatePreview();
        scheduleDraw();
    });
    map.addEventListener("focusout", () => {
        queueMicrotask(updatePreview);
        scheduleDraw();
    });
    previewAction.addEventListener("click", () => select(previewNode));
    document.addEventListener("keydown", (event) => {
        if (!event.defaultPrevented && !$("dialog[open]"))
            dismissPreview(event);
    });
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
        if (event.target === map) select(home);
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
        if (!preview.contains(event.target))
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
            if (!dismissPreview(event)) select(home);
            event.preventDefault();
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
        else finishReveal();
        updatePlayback();
    });
    settings.addEventListener("input", ({target}) => {
        if (target === search) {
            filterNodes();
            frameNodes();
        } else if (target === nodeSize) {
            resizeNodes();
        } else if (target === edgeWidth) {
            $("#atlas-edge-width-value").value = `${edgeWidth.value}%`;
        } else if (target === nodeRepulsion || target === edgeRepulsion) {
            updateRepulsion();
        }
        scheduleDraw();
    });
    $("[data-reset-options]", settings).addEventListener("click", () => {
        const hadFilter = Boolean(search.value.trim() || categories.size);
        search.value = "";
        categories.clear();
        labels.checked = true;
        arrows.checked = false;
        nodeSize.value = "100";
        edgeWidth.value = "100";
        $("#atlas-edge-width-value").value = "100%";
        nodeRepulsion.value = nodeRepulsion.defaultValue;
        edgeRepulsion.value = edgeRepulsion.defaultValue;
        updateRepulsion();
        filterNodes();
        resizeNodes();
        if (hadFilter) frameNodes();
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
    legend.hidden = false;
    settings.hidden = false;
    movePanel.hidden = false;
    readout.hidden = false;
    resize();
    select(selected);
    updateCounts(projects.length);
    updateZoomButtons();
    if ("ResizeObserver" in window) new ResizeObserver(resize).observe(map);
    else addEventListener("resize", resize);
    if ("IntersectionObserver" in window) {
        new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            updatePlayback();
        }).observe(map);
    }
    new MutationObserver(readColors).observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"],
    });
    document.addEventListener("visibilitychange", updatePlayback);
    motionPreference.addEventListener("change", ({matches: reduced}) => {
        playing = !reduced;
        if (reduced) finishReveal();
        updatePlayback();
    });
    updatePlayback();
}
