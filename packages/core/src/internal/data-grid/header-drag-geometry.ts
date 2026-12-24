import type { Rectangle } from "./data-grid-types.js";

type Edge = "top" | "bottom" | "left" | "right";
export interface DragArea {
    readonly kind: "header" | "body" | "outside";
    readonly edges: readonly Edge[];
}
export interface HeaderRegion {
    readonly first: string;
    readonly last: string;
    readonly row: number;
    readonly endRow?: number;
}
export interface DragLine {
    readonly anchor?: HeaderRegion;
    readonly edge: Edge;
    readonly span?: "cell" | "table" | "header" | "branch" | HeaderRegion;
}

export function dragArea(rect: DOMRect, header: number, x: number, y: number, scale: number): DragArea {
    if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) return { kind: "outside", edges: [] };
    if (y >= rect.top + header * scale) return { kind: "body", edges: [] };
    const edges: Edge[] = [];
    const band = 12 * scale;
    if (y - rect.top <= band) edges.push("top");
    if (rect.top + header * scale - y <= band) edges.push("bottom");
    if (x - rect.left <= band) edges.push("left");
    if (rect.right - x <= band) edges.push("right");
    return { kind: "header", edges };
}

// Концы по X берём из листьев, поскольку bounds группы обрезан границей окна.
export function geometry(
    indices: ReadonlyMap<string, number>,
    bounds: (col: number, row: number) => Rectangle | undefined,
    rect: DOMRect,
    scale: number,
    header: number,
    pinned: number
) {
    const width = rect.width / scale;
    function region(part: HeaderRegion) {
        const first = indices.get(part.first);
        const last = indices.get(part.last);
        if (first === undefined || last === undefined || first > last) return;
        const left = bounds(first, -1);
        const right = bounds(last, -1);
        const top = bounds(first, part.row);
        const bottom = bounds(last, part.endRow ?? part.row);
        if (!left || !right || !top || !bottom) return;
        return {
            x: (left.x - rect.left) / scale,
            right: (right.x + right.width - rect.left) / scale - 1,
            y: (top.y - rect.top) / scale,
            bottom: Math.min(header, (bottom.y + bottom.height - rect.top) / scale),
        };
    }

    function line({ anchor, edge, span }: DragLine): Rectangle | undefined {
        const table = { x: 0, right: width, y: 0, bottom: header };
        const target = anchor ? region(anchor) : table;
        if (!target) return;
        const extent = typeof span === "object" ? region(span) : span === "table" || span === "header" ? table : target;
        if (!extent) return;
        if (edge === "top" || edge === "bottom") {
            const x = Math.max(extent === table ? 0 : pinned, extent.x);
            const end = Math.min(width, extent.right);
            const y = edge === "top" ? target.y : target.bottom - 2;
            if (end > x && y >= 0 && y < header) return { x, y, width: end - x, height: 2 };
        } else {
            const x = edge === "left" ? target.x : target.right;
            const height = (span === "branch" ? header : extent.bottom) - extent.y;
            if (x >= (anchor ? pinned : 0) && x <= width + 1 && height > 0)
                return { x: Math.min(width - 2, x), y: extent.y, width: 2, height };
        }
        return undefined;
    }
    return { region, line };
}
