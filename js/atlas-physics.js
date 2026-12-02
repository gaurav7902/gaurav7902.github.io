import {
    forceCollide,
    forceLink,
    forceManyBody,
    forceSimulation,
    forceX,
    forceY,
} from "./vendor/d3-force.js";

// Use Graph Visualizer's tuned forces with category-based positions and link lengths.
const forces = {
    centerForce: 8,
    repelForce: 100,
    linkForce: 30,
    velocityDecay: 0.4,
};

export function createAtlasPhysics(nodes, constrain, onTick) {
    const bodies = new Map(
        [...nodes.values()].map((node) => [node, {node, x: 0, y: 0}]),
    );
    const links = [...bodies.values()]
        .filter(({node}) => node.parent)
        .map((body) => ({source: bodies.get(body.node.parent), target: body}));
    const springs = forceLink(links);
    const repulsion = forceManyBody();
    const gravityX = forceX();
    const gravityY = forceY();
    const collisions = forceCollide().strength(0.8).iterations(2);
    const simulation = forceSimulation([...bodies.values()])
        .stop()
        .force("link", springs)
        .force("charge", repulsion)
        .force("x", gravityX)
        .force("y", gravityY)
        .force("collide", collisions)
        .on("tick", tick);

    let width = 1;
    let height = 1;
    let active = false;
    let held;

    function tick() {
        for (const body of bodies.values()) {
            const {node} = body;
            constrain(node, body.x / width, body.y / height);
            if (node.x !== body.x / width) {
                body.x = node.x * width;
                body.vx = 0;
            }
            if (node.y !== body.y / height) {
                body.y = node.y * height;
                body.vy = 0;
            }
        }
        onTick();
    }

    function sync(node) {
        const body = bodies.get(node);
        body.x = node.x * width;
        body.y = node.y * height;
        body.vx = 0;
        body.vy = 0;
        if (node === held) {
            body.fx = body.x;
            body.fy = body.y;
        }
    }

    function heat(alpha) {
        simulation.alpha(Math.max(alpha, simulation.alpha()));
        if (active) simulation.restart();
    }

    function configure(size) {
        const dimensionsChanged =
            width !== size.width || height !== size.height;
        width = Math.max(1, size.width);
        height = Math.max(1, size.height);
        if (dimensionsChanged) {
            for (const node of nodes.values()) sync(node);
        }

        springs
            .distance(({source, target}) =>
                Math.hypot(
                    (source.node.anchor.x - target.node.anchor.x) * width,
                    (source.node.anchor.y - target.node.anchor.y) * height,
                ),
            )
            .strength(forces.linkForce / 100);
        repulsion.strength(({node}) => {
            const degree = node.children.length + Number(Boolean(node.parent));
            return -forces.repelForce * Math.sqrt(1 + degree * 0.5);
        });
        gravityX
            .x(({node}) => node.anchor.x * width)
            .strength(forces.centerForce / 100);
        gravityY
            .y(({node}) => node.anchor.y * height)
            .strength(forces.centerForce / 100);
        collisions.radius(({node}) =>
            Math.max(
                node.radius + 7,
                node.kind === "category" && width >= 650
                    ? node.captionPadding.x * 0.75
                    : 0,
            ),
        );
        simulation.velocityDecay(forces.velocityDecay);
        heat(dimensionsChanged ? 0.18 : 0.5);
    }

    function run(enabled) {
        if (active === enabled) return;
        active = enabled;
        if (active && simulation.alpha() >= simulation.alphaMin())
            simulation.restart();
        if (!active) simulation.stop();
    }

    function pin(node) {
        held = node;
        sync(node);
        simulation.alphaTarget(0.25);
        heat(0.25);
    }

    function release() {
        if (!held) return;
        const body = bodies.get(held);
        body.fx = null;
        body.fy = null;
        held = undefined;
        simulation.alphaTarget(0);
    }

    return {configure, heat, pin, release, run, sync};
}
