import {
    forceCollide,
    forceLink,
    forceManyBody,
    forceSimulation,
    forceX,
    forceY,
} from "./vendor/d3-force.js";
import {createEdgeRepulsion} from "./atlas-edge-force.js";

// Graph Visualizer's spring and damping settings with longer links for Atlas.
const forces = {
    centerForce: 8,
    linkForce: 30,
    linkDistance: 400,
    velocityDecay: 0.4,
};

export function createAtlasPhysics(nodes, edges, onTick, repulsion) {
    const nodeCharge = (node) =>
        -repulsion.node * Math.sqrt(1 + node.neighbors.size * 0.5);
    const nodeRepulsion = forceManyBody().strength(nodeCharge);
    const edgeRepulsion = createEdgeRepulsion(edges, repulsion.edge);
    const simulation = forceSimulation([...nodes.values()])
        .stop()
        .force(
            "link",
            forceLink(edges)
                .distance(forces.linkDistance)
                .strength(forces.linkForce / 100),
        )
        .force("charge", nodeRepulsion)
        .force("x", forceX(0).strength(forces.centerForce / 100))
        .force("y", forceY(0).strength(forces.centerForce / 100))
        .force("edge-repulsion", edgeRepulsion)
        .force(
            "collide",
            forceCollide()
                .radius(
                    (node) =>
                        11 + Math.min(12, Math.sqrt(node.neighbors.size) * 3),
                )
                .strength(0.8),
        )
        .velocityDecay(forces.velocityDecay)
        .on("tick", onTick);

    const initialPositions = [...nodes.values()].map((node) => ({
        node,
        x: node.x,
        y: node.y,
    }));

    let active = false;
    let held;

    function move(node, x, y) {
        node.x = x;
        node.y = y;
        node.vx = 0;
        node.vy = 0;
        if (node === held) {
            node.fx = x;
            node.fy = y;
        }
    }

    function heat(alpha) {
        simulation.alpha(Math.max(alpha, simulation.alpha()));
        if (active) simulation.restart();
    }

    function setRepulsion(next) {
        if (repulsion.node === next.node && repulsion.edge === next.edge)
            return;
        repulsion = next;
        nodeRepulsion.strength(nodeCharge);
        edgeRepulsion.setStrength(next.edge);
        heat(0.4);
    }

    function reset() {
        release();
        simulation.alpha(0).stop();
        for (const {node, x, y} of initialPositions) move(node, x, y);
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
        node.fx = node.x;
        node.fy = node.y;
        simulation.alphaTarget(0.25);
        heat(0.25);
    }

    function release() {
        if (!held) return;
        held.fx = null;
        held.fy = null;
        held = undefined;
        simulation.alphaTarget(0);
    }

    reset();
    return {heat, move, pin, release, reset, run, setRepulsion};
}
