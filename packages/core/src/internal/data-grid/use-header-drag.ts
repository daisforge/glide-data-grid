import * as React from "react";
import type { GridMouseEventArgs } from "./event-args.js";
import {
    dragArea,
    geometry,
    maskInset,
    maskPath,
    type DragArea,
    type DragLine,
    type HeaderRegion,
} from "./header-drag-geometry.js";
import type { Rectangle } from "./data-grid-types.js";

import { isGroupEqual } from "./render/data-grid-lib.js";
import { drawHeaderPreview } from "./render/draw-header-preview.js";
import type { DrawGridArg } from "./render/draw-grid-arg.js";

type Side = "before" | "after";
export interface HeaderDrag {
    readonly startDelayMs?: number;
    readonly autoScroll?: boolean;
    readonly preview?: "header" | "branch";
    readonly previewScale?: number;
    readonly dimming?: number;
    readonly indicator?: "level" | "branch" | "header";
    /** Команду открывает сфокусированный grid. Список и координаты запрашиваются только по клавише. */
    readonly onKeyboardMove?: (input: {
        columns: readonly { key: string; index: number }[];
        current?: string;
        bounds: (index: number, row: number) => Rectangle | undefined;
    }) => void;
    readonly canDrag: (key: string) => boolean;
    /** Проверяется только при захвате. Для вставки доступен весь заголовок. */
    readonly isHandle?: (key: string, col: number, row: number, x: number, y: number) => boolean;
    /** Ключи листьев различают раздельно нарисованные части одной группы. */
    readonly resolveDrag?: (point: HeaderPoint) => DragPlan | null;
    readonly canDrop?: (
        source: string,
        target: string,
        side: Side,
        sourceLeaf?: string,
        targetLeaf?: string
    ) => boolean;
    readonly onPress?: () => () => void;
    readonly onDrop?: (source: string, target: string, side: Side, sourceLeaf?: string, targetLeaf?: string) => void;
    readonly onStart?: () => void;
    readonly onPreviewInvalidate?: (redraw: () => void) => () => void;
}

interface Layout {
    resetPointer?: () => void;
    config?: HeaderDrag;
    frame?: DrawGridArg;
    canvas: HTMLCanvasElement | null;
    header: HTMLCanvasElement | null;
    scroller: HTMLDivElement | null;
    hit: (canvas: HTMLCanvasElement, x: number, y: number) => GridMouseEventArgs;
    bounds: (canvas: HTMLCanvasElement, col: number, row: number) => Rectangle | undefined;
    columns: readonly { id?: string; sticky: boolean; group?: string | readonly string[] }[];
    headerHeight: number;
    width: number;
    pinnedWidth: number;
    background: string;
    accent: string;
}

function readHeader(layout: Layout, args: GridMouseEventArgs) {
    if (args.kind !== "header" && args.kind !== "group-header") return;
    const [col, row] = args.location;
    const column = layout.columns[col];
    if (column === undefined || column.sticky || args.hiddenIndicatorCol !== undefined) return;
    const key = row === -1 ? column.id : args.group;
    if (key === undefined || key === "") return;
    return { key, col, row, bounds: args.bounds };
}

type Hit = NonNullable<ReturnType<typeof readHeader>>;

// Границы группы в hit-test обрезаны по окну. Настоящие края берём по листьям.
function span({ columns }: Layout, hit: Hit) {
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

type HeaderPoint = {
    key: string;
    leafKey: string;
    row: number;
    x: number;
    y: number;
    width: number;
    height: number;
    xRatio: number;
    yRatio: number;
};
type DragPlan = {
    readonly leafKeys: readonly string[];
    readonly headerOnly?: boolean;
    readonly preview?: "header" | "branch";
    readonly previewRow?: number;
    readonly previewKeys?: readonly string[];
    readonly dimmed?: readonly (HeaderRegion & { scope: "level" | "branch" | "columns" })[];
    readonly resolve: (
        hover: HeaderPoint | undefined,
        candidate: HeaderPoint | undefined,
        area?: DragArea
    ) => {
        readonly line?: DragLine;
        readonly outside?: boolean;
        readonly action?: string;
        readonly label?: string;
        readonly rejected?: boolean;
        readonly reason?: string;
        readonly at?: "hover" | "candidate";
        readonly side?: Side | "inside";
        readonly indicator?: HeaderDrag["indicator"];
        readonly drop: () => void;
    } | null;
};

function point(layout: Layout, hit: Hit, x: number, y: number): HeaderPoint {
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

const minPreviewScale = 0.25;
const columnForms = new Intl.PluralRules("ru");

function columnCount(count: number) {
    const form = columnForms.select(count);
    const unit = form === "one" ? "колонка" : form === "few" ? "колонки" : "колонок";
    return count.toLocaleString("ru-RU") + " " + unit;
}

function snapshot(
    header: HTMLCanvasElement,
    source: Hit,
    config: HeaderDrag,
    layout: Layout,
    range: { first: number; last: number; bounds: Rectangle; count: number },
    abort: () => void,
    selected?: readonly number[]
) {
    const rect = header.getBoundingClientRect();
    const first = layout.bounds(header, range.first, -1);
    const last = layout.bounds(header, range.last, -1);
    if (!first || !last || rect.width <= 0 || rect.height <= 0) return;
    const zoom = rect.width / layout.width;
    const x = (first.x - rect.left) / zoom;
    // Границы листа включают 1 px линии сетки. Границы группы уже обрезаны
    // по viewport, поэтому полную ширину считаем по крайним листьям.
    const fullWidth =
        selected && layout.frame
            ? selected.reduce((sum, index) => sum + (layout.frame?.mappedColumns[index].width ?? 0), 0)
            : (last.x + last.width - first.x) / zoom - 1;
    const available = Math.max(1, Math.min(480, window.innerWidth - 24));
    const previewCount = selected?.length ?? range.last - range.first + 1;
    // Размер определяет выбранное превью, а счётчик отражает состав переноса.
    // Рисуем только исходную ячейку, сохраняя её ручку и пользовательский рендерер.
    const compact = previewCount > 1 && (fullWidth * minPreviewScale > available || previewCount > 64);
    const bounds = compact ? source.bounds : range.bounds;
    const top = (bounds.y - rect.top) / zoom;
    const height = compact || config.preview === "header" ? bounds.height / zoom : layout.headerHeight - top;
    if (fullWidth <= 0 || height <= 0) return;
    const image = header.ownerDocument.createElement("canvas");
    const ctx = image.getContext("2d");
    if (!ctx) return;
    const width = compact ? 162 : fullWidth;
    const label = compact && range.count > 0 ? columnCount(range.count) : undefined;
    const counterFont = `600 11px ${layout.frame?.theme.fontFamily ?? "sans-serif"}`;
    let counterWidth = 0;
    if (label !== undefined) {
        ctx.font = counterFont;
        // Учитываем внутренние и внешние отступы и округление ширины текста браузером.
        counterWidth = Math.min(Math.ceil(ctx.measureText(label).width) + 36, available * 0.65);
    }
    const scale = Math.min(
        1,
        Math.max(minPreviewScale, config.previewScale ?? 0.85),
        (available - counterWidth) / width,
        160 / height,
        Math.max(1, window.innerHeight - 24) / height
    );
    const clipped = compact || selected !== undefined || x < layout.pinnedWidth || x + width > layout.width;
    const dx = header.width / layout.width;
    const dy = header.height / (layout.headerHeight + 1);
    const w = width * scale + counterWidth;
    const imageHeight = height * scale;
    const ph = counterWidth ? Math.min(Math.max(38, imageHeight), Math.max(1, window.innerHeight - 24)) : imageHeight;
    image.width = Math.max(1, Math.ceil(width * scale * Math.min(dx, 2)));
    image.height = Math.max(1, Math.ceil(imageHeight * Math.min(dy, 2)));

    let refresh = 0;
    let disposed = false;
    let unsubscribe: (() => void) | undefined;
    if (clipped) {
        const frame = layout.frame;
        if (!frame) return;
        const paint = () => {
            drawHeaderPreview(
                frame, ctx, range.first, range.last, width, top, height, compact ? [source.col] : selected
            );
        };
        const repaint = () => {
            refresh = 0;
            try {
                paint();
            } catch (error) {
                abort();
                throw error;
            }
        };
        // Иконка в невидимом столбце может загрузиться только после первого рисования.
        unsubscribe = config.onPreviewInvalidate?.(() => {
            if (!disposed && !refresh) refresh = window.requestAnimationFrame(repaint);
        });
        try {
            paint();
        } catch (error) {
            disposed = true;
            window.cancelAnimationFrame(refresh);
            unsubscribe?.();
            throw error;
        }
    } else {
        ctx.drawImage(header, x * dx, top * dy, width * dx, height * dy, 0, 0, image.width, image.height);
    }
    let preview: HTMLElement = image;
    if (label !== undefined) {
        preview = header.ownerDocument.createElement("div");
        Object.assign(image.style, { width: width * scale + "px", height: imageHeight + "px" });
        Object.assign(preview.style, {
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            overflow: "hidden",
            background: layout.frame?.theme.bgHeader ?? layout.background,
            color: layout.frame?.theme.textHeader ?? layout.accent,
            font: counterFont,
        });
        const counter = header.ownerDocument.createElement("span");
        Object.assign(counter.style, {
            margin: "0 8px",
            padding: "4px 8px",
            borderRadius: "6px",
            background: layout.frame?.theme.bgHeaderHovered ?? layout.background,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
        });
        counter.textContent = label;
        preview.append(image, counter);
    }
    Object.assign(preview.style, {
        position: "fixed",
        inset: "0 auto auto 0",
        margin: "0",
        border: "none",
        padding: "0",
        width: w + "px",
        height: ph + "px",
        borderRadius: "6px",
        boxShadow: "0 4px 16px rgba(0,0,0,.2)",
        pointerEvents: "none",
        zIndex: "2147483647",
    });
    preview.setAttribute("aria-hidden", "true");
    preview.dataset.headerDrag = "preview";
    return {
        preview,
        w,
        ph,
        dispose() {
            disposed = true;
            window.cancelAnimationFrame(refresh);
            preview.remove();
            unsubscribe?.();
        },
    };
}

// В верхнем слое браузера координаты fixed остаются координатами окна даже
// внутри transform-контейнера, прокручиваемой модалки и нативного dialog.
function mountPreview(canvas: HTMLCanvasElement, preview: HTMLElement) {
    const doc = canvas.ownerDocument;
    const parent = canvas.closest("dialog[open]") ?? doc.fullscreenElement ?? doc.body;
    parent.append(preview);
    if (typeof preview.showPopover === "function") {
        preview.popover = "manual";
        preview.showPopover();
    }
}

const position = (node: HTMLElement, x: number, y: number, height: number) => {
    node.style.transform = "translate(" + x + "px," + y + "px)";
    node.style.height = height + "px";
};

function startVisuals(
    layout: Layout,
    source: Hit,
    range: { first: number; last: number },
    abort: () => void,
    plan?: DragPlan
) {
    const { canvas, header, config, scroller } = layout;
    if (!canvas || !header || !config || !scroller || !header.parentElement) return;
    const indices = new Map<string, number>();
    for (const [i, column] of layout.columns.entries()) {
        if (column.id !== undefined && !column.sticky) indices.set(column.id, i);
    }
    const ranges = !plan || plan.headerOnly === true ? [range] : selectedRanges(indices, plan.leafKeys);
    const parts = plan?.previewKeys ? selectedRanges(indices, plan.previewKeys) : ranges;
    if (parts.length === 0 || ranges.length === 0) return;
    const first = parts[0].first;
    const last = parts[parts.length - 1].last;
    const row = plan?.previewRow ?? source.row;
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
        { ...config, preview: plan?.headerOnly === true ? "header" : (plan?.preview ?? config.preview) },
        layout,
        {
            first,
            last,
            bounds,
            count: plan?.headerOnly === true ? 0 : (plan?.leafKeys.length ?? range.last - range.first + 1),
        },
        abort,
        selected
    );
    if (!copy) return;
    const { preview, w, ph } = copy;
    const masks =
        plan?.dimmed ??
        ranges.map(part => ({
            first: layout.columns[part.first].id ?? "",
            last: layout.columns[part.last].id ?? "",
            row: plan?.previewKeys ? source.row : row,
            scope: plan?.headerOnly === true ? "level" : "columns",
        }));
    const shade = document.createElement("div");
    const line = document.createElement("div");
    for (const layer of [shade, line]) {
        Object.assign(layer.style, { position: "absolute", pointerEvents: "none", top: "0", left: "0" });
        layer.setAttribute("aria-hidden", "true");
        header.parentElement.append(layer);
    }
    shade.dataset.headerDrag = "source";
    shade.style.background = layout.background;
    shade.style.boxSizing = "border-box";
    shade.style.backgroundClip = "content-box";
    shade.style.opacity = String(config.dimming ?? 0.6);
    line.dataset.headerDrag = "indicator";
    line.style.background = layout.accent;
    line.style.width = "2px";
    mountPreview(canvas, preview);
    const doc = canvas.ownerDocument;
    const owner = canvas;
    let action: HTMLElement | undefined;
    function showAction(label: string | undefined, x: number, y: number) {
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
        const left = Math.max(0, Math.min(x, window.innerWidth - action.offsetWidth - 6));
        const top =
            y + ph + action.offsetHeight + 6 < window.innerHeight
                ? y + ph + 4
                : Math.max(0, y - action.offsetHeight - 4);
        action.style.transform = "translate(" + left + "px," + top + "px)";
    }
    const cursor = scroller.style.cursor;
    return {
        update(current: Layout, x: number, y: number, moved: boolean) {
            const rect = canvas.getBoundingClientRect();
            const scale = rect.width / current.width;
            scroller.style.cursor = "grabbing";
            const top = current.bounds(canvas, source.col, source.row);
            if (scale <= 0) return;
            // Границы живут один кадр. Прокрутка и масштаб могут измениться к следующему.
            const measured = new Map<number, Rectangle | undefined>();
            function boundsAt(col: number, level: number) {
                const key = level * current.columns.length + col;
                if (!measured.has(key)) measured.set(key, current.bounds(owner, col, level));
                return measured.get(key);
            }
            const geo = geometry(indices, boundsAt, rect, scale, current.headerHeight, current.pinnedWidth);
            // Один слой для объединения масок. Пересечения сохраняют ту же прозрачность.
            const boxes = masks.flatMap(mask => {
                const b = geo.region(mask);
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
            shade.style.display = boxes.length > 0 ? "block" : "none";
            if (boxes.length > 0) {
                const dpr = window.devicePixelRatio || 1;
                const insetX = (left: number) => maskInset(rect.left + left * scale, dpr, scale);
                const insetY = (topEdge: number) => maskInset(rect.top + topEdge * scale, dpr, scale);
                if (boxes.length === 1) {
                    const box = boxes[0];
                    const left = Math.max(current.pinnedWidth, box.x);
                    const width = box.right - left;
                    const height = box.bottom - box.y;
                    position(shade, left, box.y, height);
                    shade.style.width = width + "px";
                    shade.style.clipPath = "";
                    // Сначала отступаем от границы колонки, затем отсекаем невидимую часть.
                    shade.style.paddingLeft = Math.min(width, Math.max(0, box.x + insetX(box.x) - left)) + "px";
                    shade.style.paddingTop = Math.min(height, insetY(box.y)) + "px";
                } else {
                    position(shade, 0, 0, rect.height / scale);
                    shade.style.width = current.width + "px";
                    shade.style.padding = "0";
                    const path = maskPath(boxes, current.pinnedWidth, insetX, insetY);
                    if (path === "") shade.style.display = "none";
                    else shade.style.clipPath = 'path("' + path + '")';
                }
            }
            const px = x + w + 12 > window.innerWidth ? x - w - 12 : x + 12;
            const py = y + ph + 12 > window.innerHeight ? y - ph - 12 : y + 12;
            position(preview, Math.max(0, px), Math.max(0, py), ph);
            line.style.display = "none";
            if (!moved) return;
            const area = dragArea(rect, current.headerHeight, x, y, scale);
            if (area.kind !== "header") {
                const outside = area.kind === "outside" ? plan?.resolve(undefined, undefined, area) : undefined;
                showAction(outside?.label, px, py);
                return outside?.outside === true || outside?.rejected === true ? outside.drop : undefined;
            }
            showAction(undefined, px, py);
            if (!top) return;
            // Стандартный кандидат остаётся на уровне захвата, даже если мышь пересекла ряд.
            const hitY = source.row === -1 ? rect.top + (current.headerHeight - 1) * scale : top.y + scale;
            const candidate = readHeader(current, current.hit(canvas, x, hitY));
            const hover = plan ? readHeader(current, current.hit(canvas, x, y)) : candidate;
            const decision = plan?.resolve(
                hover && point(current, hover, x, y),
                candidate && point(current, candidate, x, hitY),
                area
            );
            if (plan && !decision) return;
            if (decision?.rejected === true) return decision.drop;
            if (decision?.line) {
                const box = geo.line(decision.line);
                if (!box) return;
                position(line, box.x, box.y, box.height);
                line.style.width = box.width + "px";
                line.style.background = current.accent;
                line.style.display = "block";
                return decision.drop;
            }
            if (!hover) return;
            const target = decision?.at === "hover" ? hover : candidate;
            if (!target) return;
            const targetRange = span(current, target);
            if (!targetRange) return;
            const a = boundsAt(targetRange.first, -1);
            const b = boundsAt(targetRange.last, -1);
            if (!a || !b) return;
            const rightEdge = b.x + b.width - scale;
            const side = decision?.side ?? (x < (a.x + rightEdge) / 2 ? "before" : "after");
            const indicator = decision?.indicator ?? config.indicator;
            const y0 = indicator === "header" ? 0 : (target.bounds.y - rect.top) / scale;
            const h =
                indicator === "branch" || indicator === "header"
                    ? current.headerHeight - y0
                    : target.bounds.height / scale;
            const sourceLeaf = current.columns[source.col].id;
            const targetLeaf = current.columns[target.col].id;
            if (side === "inside") {
                line.style.background = current.accent;
                line.style.width = target.bounds.width / scale + "px";
                position(
                    line,
                    (target.bounds.x - rect.left) / scale,
                    (target.bounds.y + target.bounds.height - rect.top) / scale - 2,
                    2
                );
                line.style.display = "block";
                return decision?.drop;
            }
            const edge = ((side === "before" ? a.x : rightEdge) - rect.left) / scale;
            if (edge < current.pinnedWidth || edge > current.width + 1) return;
            if (!decision && current.config?.canDrop?.(source.key, target.key, side, sourceLeaf, targetLeaf) !== true)
                return;
            line.style.background = current.accent;
            line.style.boxShadow = "none";
            line.style.width = "2px";
            line.style.display = "block";
            position(line, Math.min(current.width - 2, Math.max(0, edge - 1)), y0, h);
            return (
                decision?.drop ?? (() => current.config?.onDrop?.(source.key, target.key, side, sourceLeaf, targetLeaf))
            );
        },
        dispose() {
            scroller.style.cursor = cursor;
            action?.remove();
            shade.remove();
            line.remove();
            copy.dispose();
        },
    };
}

export function useHeaderDrag(getLayout: () => Layout) {
    const latest = React.useRef(getLayout);
    // Esc завершает жест сразу. Последующий up той же мыши не должен стать кликом.
    const ignoredUp = React.useRef<number | undefined>(undefined);
    const session = React.useRef<
        | {
              pointerId: number;
              cancel: () => void;
              move: (ev: MouseEvent) => void;
              up: (ev: PointerEvent) => boolean;
              refresh: () => void;
          }
        | undefined
    >(undefined);
    React.useLayoutEffect(() => {
        latest.current = getLayout;
        session.current?.refresh();
    });
    React.useEffect(() => () => session.current?.cancel(), []);

    return React.useMemo(
        () => ({
            active() {
                return session.current !== undefined;
            },
            foreign(ev: PointerEvent) {
                return session.current !== undefined && session.current.pointerId !== ev.pointerId;
            },
            down(ev: PointerEvent, args: GridMouseEventArgs, click: (args: GridMouseEventArgs) => void) {
                if (session.current && session.current.pointerId !== ev.pointerId) return false;
                ignoredUp.current = undefined;
                session.current?.cancel();
                const layout = latest.current();
                const { config, canvas, scroller } = layout;
                if (!config || !canvas || !scroller || args.isEdge || ev.button !== 0 || ev.pointerType !== "mouse")
                    return false;
                const source = readHeader(layout, args);
                if (!source || !config.canDrag(source.key)) return false;
                if (config.isHandle !== undefined) {
                    const scale = canvas.getBoundingClientRect().width / layout.width;
                    const x = (ev.clientX - source.bounds.x) / scale;
                    const y = (ev.clientY - source.bounds.y) / scale;
                    if (!config.isHandle(source.key, source.col, source.row, x, y)) return false;
                }
                const range = span(layout, source);
                if (!range) return false;
                let x = ev.clientX;
                let y = ev.clientY;
                let moved = false;
                const displaced = (event: MouseEvent) =>
                    Math.hypot(event.clientX - ev.clientX, event.clientY - ev.clientY) >= 4;
                let frame = 0;
                let last = 0;
                let visual: ReturnType<typeof startVisuals>;
                let cancelled = false;
                const unlock = config.onPress?.();
                const release = () => {
                    if (cancelled) return;
                    cancelled = true;
                    window.clearTimeout(timer);
                    window.cancelAnimationFrame(frame);
                    window.removeEventListener("keydown", keydown, true);
                    window.removeEventListener("blur", cancel);
                    window.removeEventListener("pointercancel", cancelPointer);
                    window.removeEventListener("lostpointercapture", cancelPointer);
                    window.removeEventListener("scroll", schedule, true);
                    window.removeEventListener("resize", schedule);
                    const active = visual;
                    visual = undefined;
                    try {
                        active?.dispose();
                    } finally {
                        unlock?.();
                    }
                };
                function cancelPointer(event: PointerEvent) {
                    if (event.pointerId === ev.pointerId) cancel();
                }
                function cancel() {
                    session.current = undefined;
                    try {
                        layout.resetPointer?.();
                    } finally {
                        release();
                    }
                }
                function abort() {
                    ignoredUp.current = ev.pointerId;
                    cancel();
                }
                function keydown(e: KeyboardEvent) {
                    if (e.key === "Escape" && !cancelled) {
                        e.stopPropagation();
                        e.preventDefault();
                        abort();
                    }
                }
                function draw(time: number) {
                    frame = 0;
                    if (!visual || !canvas || !scroller) return;
                    const current = latest.current();
                    try {
                        visual.update(current, x, y, moved);
                    } catch (error) {
                        cancel();
                        throw error;
                    }
                    if (!moved || current.config?.autoScroll === false || scroller.scrollWidth <= scroller.clientWidth)
                        return;
                    const rect = canvas.getBoundingClientRect();
                    const left = rect.left + (current.pinnedWidth * rect.width) / current.width;
                    if (y < rect.top || y > rect.bottom || x < left || x > rect.right) return;
                    const edge = Math.min(32, (rect.right - left) / 3);
                    const depth = 1 - Math.min(x - left, rect.right - x) / edge;
                    if (depth <= 0) return;
                    const direction = x - left < edge ? -1 : 1;
                    const step = Math.max(1, Math.min(time - last, 32) * 0.72 * depth * depth);
                    last = time;
                    const previous = scroller.scrollLeft;
                    scroller.scrollLeft += direction * step;
                    if (previous !== scroller.scrollLeft) schedule();
                }
                function schedule() {
                    if (visual && !frame) frame = window.requestAnimationFrame(draw);
                }
                const begin = () => {
                    if (cancelled || visual) return;
                    window.clearTimeout(timer);
                    const current = latest.current();
                    // Даже если первый pointermove пришёл над соседней колонкой,
                    // снимаем шапку в исходной точке нажатия.
                    const hit = readHeader(current, current.hit(canvas, ev.clientX, ev.clientY));
                    if (
                        !hit ||
                        hit.key !== source.key ||
                        hit.col !== source.col ||
                        hit.row !== source.row ||
                        current.config?.canDrag(source.key) !== true
                    )
                        return abort();
                    const plan = current.config.resolveDrag?.(point(current, hit, ev.clientX, ev.clientY));
                    if (plan === null) return abort();
                    visual = startVisuals(current, hit, range, abort, plan);
                    if (!visual) return abort();
                    current.config.onStart?.();
                    schedule();
                };
                const start = () => {
                    try {
                        begin();
                    } catch (error) {
                        cancel();
                        throw error;
                    }
                };
                const timer = window.setTimeout(start, config.startDelayMs ?? 200);
                window.addEventListener("keydown", keydown, true);
                window.addEventListener("blur", cancel);
                window.addEventListener("pointercancel", cancelPointer);
                window.addEventListener("lostpointercapture", cancelPointer);
                window.addEventListener("scroll", schedule, true);
                window.addEventListener("resize", schedule);
                session.current = {
                    pointerId: ev.pointerId,
                    cancel,
                    refresh() {
                        const current = latest.current();
                        if (
                            !current.config ||
                            (current.columns !== layout.columns &&
                                (current.columns.length !== layout.columns.length ||
                                    current.columns.some(
                                        (column, i) =>
                                            column.id !== layout.columns[i].id ||
                                            column.sticky !== layout.columns[i].sticky ||
                                            String(column.group) !== String(layout.columns[i].group)
                                    )))
                        )
                            abort();
                        else schedule();
                    },
                    move(event) {
                        if ("pointerId" in event && event.pointerId !== ev.pointerId) return;
                        x = event.clientX;
                        y = event.clientY;
                        moved ||= displaced(event);
                        if (!visual && moved) start();
                        schedule();
                    },
                    up(event) {
                        if (event.pointerId !== ev.pointerId) return false;
                        const consume = cancelled || visual !== undefined;
                        let apply;
                        try {
                            // Удержание лишь показывает снимок. Край ручки может совпадать с зоной вставки.
                            apply = visual?.update(
                                latest.current(),
                                event.clientX,
                                event.clientY,
                                moved || displaced(event)
                            );
                        } finally {
                            if (consume) cancel();
                            else {
                                session.current = undefined;
                                release();
                            }
                        }
                        if (!consume) click(args);
                        apply?.();
                        return consume;
                    },
                };
                return true;
            },
            move(ev: MouseEvent) {
                session.current?.move(ev);
                return session.current !== undefined;
            },
            up(ev: PointerEvent) {
                if (ignoredUp.current !== undefined && ignoredUp.current === ev.pointerId) {
                    ignoredUp.current = undefined;
                    return true;
                }
                return session.current?.up(ev) === true;
            },
        }),
        []
    );
}
