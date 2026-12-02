const clearance = 55;

function measure({source, target}) {
    const dx = target.x - source.x;
    const dy = target.y - source.y;
    return {
        source,
        target,
        dx,
        dy,
        length: Math.hypot(dx, dy),
        left: Math.min(source.x, target.x),
        right: Math.max(source.x, target.x),
        top: Math.min(source.y, target.y),
        bottom: Math.max(source.y, target.y),
    };
}

function crossingNormal(edge, other) {
    if (edge.length === 0) return;
    const x = -edge.dy / edge.length;
    const y = edge.dx / edge.length;
    const start =
        (other.source.x - edge.source.x) * x +
        (other.source.y - edge.source.y) * y;
    const end =
        (other.target.x - edge.source.x) * x +
        (other.target.y - edge.source.y) * y;
    if (start * end >= 0) return;

    // Push clear of the nearer endpoint of the crossing edge.
    const side = Math.abs(start) < Math.abs(end) ? start : end;
    return {
        x: x * Math.sign(side),
        y: y * Math.sign(side),
        depth: Math.abs(side),
    };
}

function projectContact(point, edge, pointPosition, reverse = false) {
    const dx = point.x - edge.source.x;
    const dy = point.y - edge.source.y;
    const along =
        (dx * edge.dx + dy * edge.dy) / (edge.length * edge.length || 1);
    const position = Math.max(0, Math.min(1, along));
    const x = dx - edge.dx * position;
    const y = dy - edge.dy * position;

    return {
        x: reverse ? -x : x,
        y: reverse ? -y : y,
        distance: Math.hypot(x, y),
        firstPosition: reverse ? position : pointPosition,
        secondPosition: reverse ? pointPosition : position,
    };
}

function push(edge, position, x, y) {
    edge.source.vx += x * (1 - position);
    edge.source.vy += y * (1 - position);
    edge.target.vx += x * position;
    edge.target.vy += y * position;
}

function repel(first, second, strength) {
    if (
        Math.max(
            first.left - second.right,
            second.left - first.right,
            first.top - second.bottom,
            second.top - first.bottom,
        ) >= clearance
    )
        return;

    const normal = crossingNormal(first, second);
    const reverse = crossingNormal(second, first);
    if (normal && reverse) {
        const useFirst = normal.depth <= reverse.depth;
        const axis = useFirst ? normal : reverse;
        const amount = strength * (1 + Math.min(axis.depth / clearance, 1));
        const direction = useFirst ? amount : -amount;
        push(first, 0.5, axis.x * direction, axis.y * direction);
        push(second, 0.5, -axis.x * direction, -axis.y * direction);
        return;
    }

    const contact = [
        projectContact(first.source, second, 0),
        projectContact(first.target, second, 1),
        projectContact(second.source, first, 0, true),
        projectContact(second.target, first, 1, true),
    ].reduce((nearest, point) =>
        point.distance < nearest.distance ? point : nearest,
    );
    if (contact.distance >= clearance) return;

    const axis = first.length ? first : second;
    const x = contact.distance
        ? contact.x / contact.distance
        : -axis.dy / (axis.length || 1);
    const y = contact.distance
        ? contact.y / contact.distance
        : axis.length
          ? axis.dx / axis.length
          : 1;
    const amount = strength * (1 - contact.distance / clearance);
    push(first, contact.firstPosition, x * amount, y * amount);
    push(second, contact.secondPosition, -x * amount, -y * amount);
}

export function createEdgeRepulsion(edges, strength) {
    const pairs = [];
    for (const [index, {source, target}] of edges.entries()) {
        for (let other = index + 1; other < edges.length; other++) {
            const edge = edges[other];
            if (
                edge.source === source ||
                edge.source === target ||
                edge.target === source ||
                edge.target === target
            )
                continue;
            pairs.push([index, other]);
        }
    }

    function force(alpha) {
        if (!strength) return;
        const segments = edges.map(measure);
        const amount = alpha * (strength / 100) * 16;
        for (const [first, second] of pairs)
            repel(segments[first], segments[second], amount);
    }

    force.setStrength = (value) => {
        strength = value;
    };
    return force;
}
