import type { Rectangle } from "./data-grid-types.js";
import type { GridMouseEventArgs } from "./event-args.js";
import { dragArea, geometry, maskInset, maskPath } from "./header-drag-geometry.js";
import { mountPreview, snapshot } from "./header-drag-preview.js";
import type { DragPlan, HeaderPoint, Hit, Layout } from "./header-drag-types.js";
import { getHairlineWidth } from "./render/data-grid-render.hairline.js";
import { groupRowBounds, isGroupEqual } from "./render/data-grid-lib.js";

export function readHeader(layout: Layout, args: GridMouseEventArgs): Hit | undefined {
    if (args.kind !== "header" && args.kind !== "group-header") return;
    const [col, row] = args.location;
    const column = layout.columns[col];
    if (column === undefined || column.sticky || args.hiddenIndicatorCol !== undefined) return;
    const key = row === -1 ? column.id : args.group;
    if (key === undefined || key === "") return;
    return { key, col, row, bounds: args.bounds };
}

// Границы группы в hit-test обрезаны по окну. Настоящие края берём по листьям.
export function span({ columns }: Layout, hit: Hit) {
    const level = -hit.row - 2;
    const member = (index: number) => isGroupEqual(columns[index].group, columns[hit.col].group, level);
    let first = hit.col;
    let last = hit.col;
    if (level >= 0) {
        while (first > 0 && member(first - 1)) first--;
        while (last + 1 < columns.length && member(last + 1)) last++;
    }
    for (let i = first; i <= last; i++) if (columns[i].sticky) return;
    return { first, last };
}

export function point(layout: Layout, hit: Hit, x: number, y: number): HeaderPoint {
    const bounds = hit.bounds;
    return {
        key: hit.key,
        leafKey: layout.columns[hit.col].id ?? hit.key,
        row: hit.row,
        ...bounds,
        xRatio: Math.max(0, Math.min(1, (x - bounds.x) / Math.max(1, bounds.width))),
        yRatio: Math.max(0, Math.min(1, (y - bounds.y) / Math.max(1, bounds.height))),
    };
}

function selectedRanges(indices: ReadonlyMap<string, number>, keys: readonly string[]) {
    const cols = keys.flatMap(key => indices.get(key) ?? []).sort((a, b) => a - b);
    const result: { first: number; last: number }[] = [];
    for (const col of cols) {
        const previous = result.at(-1);
        if (previous?.last === col - 1) previous.last = col;
        else result.push({ first: col, last: col });
    }
    return result;
}

const position = (node: HTMLElement, x: number, y: number, height: number) => {
    node.style.transform = "translate(" + x + "px," + y + "px)";
    node.style.height = height + "px";
};

// После resize последние координаты указателя могут оказаться за новым краем окна.
function previewOffset(pointer: number, extent: number, viewport: number) {
    const offset = pointer + extent + 12 > viewport ? pointer - extent - 12 : pointer + 12;
    return Math.max(0, Math.min(viewport - extent, offset));
}

// Соседние листья могут начинаться на разных уровнях шапки.
// Разбиваем полосу один раз, до обработки кадров.
function splitLeafMask(
    mask: NonNullable<DragPlan["dimmed"]>[number],
    indices: ReadonlyMap<string, number>,
    columns: Layout["columns"]
) {
    const first = indices.get(mask.first);
    const last = indices.get(mask.last);
    if (mask.row !== -1 || first === undefined || last === undefined || first >= last) return [mask];
    const parts = [];
    let start = mask.first;
    for (let i = first + 1; i <= last; i++) {
        const prev = columns[i - 1];
        const next = columns[i];
        if ((prev.spanGroupHeader === true) === (next.spanGroupHeader === true)) continue;
        if (prev.id === undefined || next.id === undefined) continue;
        parts.push({ ...mask, first: start, last: prev.id });
        start = next.id;
    }
    parts.push({ ...mask, first: start });
    return parts;
}

export function startVisuals(
    layout: Layout,
    source: Hit,
    range: { first: number; last: number },
    abort: () => void,
    plan: DragPlan
) {
    const { canvas, header, config, scroller } = layout;
    if (!canvas || !header || !config || !scroller || !header.parentElement) return;
    const indices = new Map<string, number>();
    for (const [i, column] of layout.columns.entries()) {
        if (column.id !== undefined && !column.sticky) indices.set(column.id, i);
    }
    const ranges = plan.headerOnly === true ? [range] : selectedRanges(indices, plan.leafKeys);
    const parts = plan.previewKeys ? selectedRanges(indices, plan.previewKeys) : ranges;
    if (parts.length === 0 || ranges.length === 0) return;
    const first = parts[0].first;
    const last = parts[parts.length - 1].last;
    const row = plan.previewRow ?? source.row;
    // У видимого фрагмента название группы может находиться за границей снимка.
    const previewLevel = -row - 2;
    const cut =
        previewLevel >= 0 &&
        ((first > 0 && isGroupEqual(layout.columns[first - 1].group, layout.columns[first].group, previewLevel)) ||
            (last + 1 < layout.columns.length &&
                isGroupEqual(layout.columns[last].group, layout.columns[last + 1].group, previewLevel)));
    const selected =
        cut || parts.length > 1
            ? parts.flatMap(part => Array.from({ length: part.last - part.first + 1 }, (_, i) => part.first + i))
            : undefined;
    const bounds = layout.bounds(canvas, first, row);
    if (!bounds) return;
    const copy = snapshot(
        header,
        source,
        { ...config, preview: plan.headerOnly === true ? "header" : (plan.preview ?? config.preview) },
        layout,
        {
            first,
            last,
            bounds,
            row,
            count: plan.headerOnly === true ? 0 : plan.leafKeys.length,
        },
        abort,
        selected
    );
    if (!copy) return;
    const { preview } = copy;
    const doc = canvas.ownerDocument;
    const cursor = scroller.style.cursor;
    let action: HTMLElement | undefined;
    const regions: NonNullable<DragPlan["dimmed"]> =
        plan.dimmed ??
        ranges.map(part => ({
            first: layout.columns[part.first].id ?? "",
            last: layout.columns[part.last].id ?? "",
            row: plan.previewKeys ? source.row : row,
            scope: plan.headerOnly === true ? "level" : "columns",
        }));
    const masks = regions.flatMap(mask => splitLeafMask(mask, indices, layout.columns));
    const shade = doc.createElement("div");
    const line = doc.createElement("div");
    for (const layer of [shade, line]) {
        Object.assign(layer.style, { position: "absolute", pointerEvents: "none", top: "0", left: "0" });
        layer.setAttribute("aria-hidden", "true");
    }
    shade.dataset.headerDrag = "source";
    shade.style.background = layout.background;
    shade.style.boxSizing = "border-box";
    shade.style.backgroundClip = "content-box";
    shade.style.opacity = String(config.dimming ?? 0.6);
    line.dataset.headerDrag = "indicator";
    line.style.background = layout.accent;
    line.style.width = "2px";
    let disposed = false;
    const dispose = () => {
        disposed = true;
        scroller.style.cursor = cursor;
        action?.remove();
        shade.remove();
        line.remove();
        copy.dispose();
    };
    // До возврата visual сессия ещё не может освободить слои и подписку.
    try {
        header.parentElement.append(shade, line);
        mountPreview(canvas, preview);
    } catch (error) {
        dispose();
        throw error;
    }
    const owner = canvas;
    function showAction(label: string | undefined, x: number, y: number, previewHeight: number) {
        if (label === undefined) {
            action?.remove();
            action = undefined;
            return;
        }
        if (!action) {
            action = doc.createElement("span");
            action.dataset.headerDrag = "action";
            action.setAttribute("role", "status");
            Object.assign(action.style, {
                position: "fixed",
                inset: "0 auto auto 0",
                margin: "0",
                border: "none",
                padding: "4px 8px",
                borderRadius: "6px",
                pointerEvents: "none",
                zIndex: "2147483647",
                background: layout.frame?.theme.bgHeader ?? layout.background,
                color: layout.frame?.theme.textHeader ?? layout.accent,
                font: layout.frame?.theme.baseFontStyle ?? "14px sans-serif",
                maxWidth: "min(320px, 85vw)",
                overflowWrap: "anywhere",
                boxShadow: "0 2px 8px rgba(0,0,0,.2)",
            });
            mountPreview(owner, action);
        }
        if (action.textContent !== label) action.textContent = label;
        // Проценты в transform зависят от размеров подписи. Браузер ограничит
        // её положение без синхронного измерения сразу после записи текста.
        const left = `max(0px, min(${x}px, 100vw - 100% - 6px))`;
        const top =
            y + previewHeight + 40 < window.innerHeight
                ? `min(${y + previewHeight + 4}px, 100vh - 100% - 4px)`
                : `max(0px, ${y - 4}px - 100%)`;
        action.style.transform = `translate(${left}, ${top})`;
    }
    const scrollOwner = scroller;
    return {
        update(
            current: Layout,
            x: number,
            y: number,
            moved: boolean,
            rect = owner.getBoundingClientRect(),
            viewport = scrollOwner.getBoundingClientRect()
        ) {
            const scale = rect.width / current.width;
            if (scale <= 0) return;
            // Границы живут один кадр. Прокрутка и масштаб могут измениться к следующему.
            const measured = new Map<number, Rectangle | undefined>();
            function boundsAt(col: number, level: number) {
                const key = level * current.columns.length + col;
                if (!measured.has(key)) measured.set(key, current.bounds(owner, col, level));
                return measured.get(key);
            }
            function rowBounds(col: number, level: number) {
                const frame = current.frame;
                if (level >= -1 || !frame?.headerGroups) return boundsAt(col, level);
                const { y: offset, height } = groupRowBounds(
                    col,
                    -2 - level,
                    frame.groupHeaderHeight,
                    current.headerHeight - frame.headerHeight,
                    frame.headerGroups.regions
                );
                return { y: rect.top + offset * scale, height: height * scale };
            }
            const geo = geometry(indices, boundsAt, rect, scale, current.headerHeight, current.pinnedWidth, rowBounds);
            // Один слой для объединения масок. Пересечения сохраняют ту же прозрачность.
            // Не измеряем тысячи разрозненных участков за пределами окна.
            let firstVisible = Number.POSITIVE_INFINITY;
            let lastVisible = -1;
            if (masks.length > 1 && current.visibleColumns) {
                for (const column of current.visibleColumns) {
                    if (current.columns[column.sourceIndex]?.sticky) continue;
                    firstVisible = Math.min(firstVisible, column.sourceIndex);
                    lastVisible = Math.max(lastVisible, column.sourceIndex);
                }
            }
            const boxes = masks.flatMap(mask => {
                if (
                    lastVisible >= 0 &&
                    ((indices.get(mask.last) ?? -1) < firstVisible ||
                        (indices.get(mask.first) ?? Number.POSITIVE_INFINITY) > lastVisible)
                )
                    return [];
                const b = geo.maskRegion(mask);
                if (!b) return [];
                const left = Math.max(current.pinnedWidth, b.x);
                const right = Math.min(current.width, b.right);
                const bottom =
                    mask.scope === "level"
                        ? b.bottom
                        : mask.scope === "branch"
                          ? current.headerHeight
                          : rect.height / scale;
                return right > left && bottom > b.y ? [{ x: b.x, y: b.y, right, bottom }] : [];
            });
            function resolveFeedback():
                | { box?: Rectangle; drop: () => void; label?: string; action?: string; outside?: boolean }
                | undefined {
                if (!moved) return;
                const area = dragArea(rect, current.headerHeight, x, y, scale, viewport);
                if (area.kind === "body") return;
                if (area.kind === "outside") {
                    const outside = plan.resolve(undefined, undefined, area);
                    return outside?.outside === true || outside?.rejected === true ? outside : undefined;
                }
                const top = rowBounds(source.col, source.row);
                if (!top) return;
                // Стандартный кандидат остаётся на уровне захвата, даже если мышь пересекла ряд.
                const hitY = source.row === -1 ? rect.top + (current.headerHeight - 1) * scale : top.y + scale;
                const candidate = readHeader(current, current.hit(owner, x, hitY));
                const hover = readHeader(current, current.hit(owner, x, y));
                const decision = plan.resolve(
                    hover && point(current, hover, x, y),
                    candidate && point(current, candidate, x, hitY),
                    area
                );
                if (disposed || !decision) return;
                const { drop, indicator } = decision;
                if (decision.rejected === true) return { drop };
                if (decision.line) {
                    const box = geo.line(decision.line);
                    return box && { box, drop };
                }
                if (!hover) return;
                const target = decision.at === "hover" ? hover : candidate;
                if (!target) return;
                const targetRange = span(current, target);
                if (!targetRange) return;
                const a = boundsAt(targetRange.first, -1);
                const b = boundsAt(targetRange.last, -1);
                if (!a || !b) return;
                const rightEdge = b.x + b.width - scale;
                const side = decision.side ?? (x < (a.x + rightEdge) / 2 ? "before" : "after");
                const y0 = indicator === "header" ? 0 : (target.bounds.y - rect.top) / scale;
                const h =
                    indicator === "branch" || indicator === "header"
                        ? current.headerHeight - y0
                        : target.bounds.height / scale;
                if (side === "inside")
                    return {
                        drop,
                        box: {
                            x: (target.bounds.x - rect.left) / scale,
                            y: (target.bounds.y + target.bounds.height - rect.top) / scale - 2,
                            width: target.bounds.width / scale,
                            height: 2,
                        },
                    };
                const edge = ((side === "before" ? a.x : rightEdge) - rect.left) / scale;
                if (edge < current.pinnedWidth || edge > current.width + 1) return;
                return {
                    drop,
                    box: { x: Math.min(current.width - 2, Math.max(0, edge - 1)), y: y0, width: 2, height: h },
                };
            }
            const feedback = resolveFeedback();
            if (disposed) return;
            scrollOwner.style.cursor = "grabbing";
            shade.style.display = boxes.length > 0 ? "block" : "none";
            if (boxes.length > 0) {
                const strokeWidth = getHairlineWidth(current.frame?.enableLowDprHairline === true);
                if (boxes.length === 1) {
                    const box = boxes[0];
                    const left = Math.max(current.pinnedWidth, box.x);
                    const width = box.right - left;
                    const height = box.bottom - box.y;
                    position(shade, left, box.y, height);
                    shade.style.width = width + "px";
                    shade.style.clipPath = "";
                    // Сначала отступаем от границы колонки, затем отсекаем невидимую часть.
                    shade.style.paddingLeft =
                        Math.min(width, Math.max(0, box.x + maskInset(box.x, strokeWidth) - left)) + "px";
                    shade.style.paddingTop = Math.min(height, maskInset(box.y, strokeWidth)) + "px";
                } else {
                    position(shade, 0, 0, rect.height / scale);
                    shade.style.width = current.width + "px";
                    shade.style.padding = "0";
                    const path = maskPath(boxes, current.pinnedWidth, strokeWidth);
                    if (path === "") shade.style.display = "none";
                    else shade.style.clipPath = 'path("' + path + '")';
                }
            }
            // При сужении окна масштабируем уже снятый холст, без повторного вызова рендереров.
            const { w, ph, decorated } = copy.setAction(feedback?.outside === true ? feedback.action : undefined);
            const fit = Math.min(
                1,
                480 / w,
                Math.max(1, window.innerWidth - 24) / w,
                Math.max(1, window.innerHeight - 24) / ph
            );
            const px = previewOffset(x, w * fit, window.innerWidth);
            const py = previewOffset(y, ph * fit, window.innerHeight);
            preview.style.transformOrigin = "top left";
            preview.style.transform = `translate(${px}px,${py}px) scale(${fit})`;
            showAction(feedback?.label, px, py, ph * fit);
            if (action) action.style.clipPath = decorated ? "inset(50%)" : "";
            const box = feedback?.box;
            line.style.display = box ? "block" : "none";
            if (box) {
                position(line, box.x, box.y, box.height);
                line.style.width = box.width + "px";
                line.style.background = current.accent;
            }
            return feedback?.drop;
        },
        dispose,
    };
}
