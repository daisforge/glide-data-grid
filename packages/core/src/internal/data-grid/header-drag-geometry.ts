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

// При unstickyHeader часть canvas может находиться под верхней панелью.
export function insideViewport(rect: DOMRect, x: number, y: number, scroller?: DOMRect) {
    const contains = (box: DOMRect) => x >= box.left && x < box.right && y >= box.top && y < box.bottom;
    return contains(rect) && (!scroller || scroller.width === 0 || scroller.height === 0 || contains(scroller));
}

export function dragArea(
    rect: DOMRect,
    header: number,
    x: number,
    y: number,
    scale: number,
    scroller?: DOMRect
): DragArea {
    if (!insideViewport(rect, x, y, scroller)) return { kind: "outside", edges: [] };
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
    pinned: number,
    rowBounds: (col: number, row: number) => Pick<Rectangle, "y" | "height"> | undefined = bounds
) {
    const width = rect.width / scale;
    function region(part: HeaderRegion, forMask = false) {
        const first = indices.get(part.first);
        const last = indices.get(part.last);
        if (first === undefined || last === undefined || first > last) return;
        const left = bounds(first, -1);
        const right = bounds(last, -1);
        if (!left || !right) return;
        const x = (left.x - rect.left) / scale;
        const edge = (right.x + right.width - rect.left) / scale - 1;
        // Для маски вне окна не обходим всю группу ради высоты. У линии
        // опора может быть за краем окна, а её протяжённость — видимой.
        if (forMask && (x >= width || edge <= pinned)) return;
        const top = rowBounds(first, part.row);
        const bottom = rowBounds(last, part.endRow ?? part.row);
        if (!top || !bottom) return;
        return {
            x,
            right: edge,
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
    return { region, line, maskRegion: (part: HeaderRegion) => region(part, true) };
}

// Линия сетки занимает 1 CSS px. При дробном масштабе она может затронуть
// несколько физических пикселей. Сохраняем их целиком, не сдвигая дальний край.
export function maskInset(start: number, dpr: number, scale: number) {
    const epsilon = 0.0001;
    return (Math.ceil((start + scale) * dpr - epsilon) - Math.floor(start * dpr + epsilon)) / (dpr * scale);
}

type Interval = { x: number; right: number };
type MaskBox = Interval & { y: number; bottom: number };

// Один путь для нескольких областей. Обрабатываем только полосы между
// границами масок, независимо от количества строк и листьев в таблице.
export function maskPath(
    boxes: readonly MaskBox[],
    pinned: number,
    insetX: (x: number) => number,
    insetY: (y: number) => number
) {
    const edges = [...new Set(boxes.flatMap(b => [b.y, b.bottom]))].sort((a, b) => a - b);
    const ordered = [...boxes].sort((a, b) => a.x - b.x);
    let above: Interval[] = [];
    let path = "";
    function fill(x: number, y: number, right: number, bottom: number) {
        if (right > x && bottom > y) path += `M${x} ${y}H${right}V${bottom}H${x}Z`;
    }
    for (let i = 1; i < edges.length; i++) {
        const y = edges[i - 1];
        const bottom = edges[i];
        const spans: Interval[] = [];
        for (const box of ordered) {
            if (box.y > y || box.bottom <= y) continue;
            const prev = spans.at(-1);
            if (prev && box.x <= prev.right + 0.0001) prev.right = Math.max(prev.right, box.right);
            else spans.push({ x: box.x, right: box.right });
        }
        const top = Math.min(bottom, y + insetY(y));
        let cursor = 0;
        for (const span of spans) {
            span.x = Math.max(pinned, span.x + insetX(span.x));
            fill(span.x, top, span.right, bottom);
            // Если выше тоже есть заливка, стык внутри блока не должен просвечивать.
            while (cursor < above.length && above[cursor].right <= span.x) cursor++;
            for (let j = cursor; j < above.length && above[j].x < span.right; j++) {
                fill(Math.max(span.x, above[j].x), y, Math.min(span.right, above[j].right), top);
            }
        }
        above = spans;
    }
    return path;
}
