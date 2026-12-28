import type { Rectangle } from "./data-grid-types.js";
import type { HeaderDrag, Hit, Layout } from "./header-drag-types.js";
import { drawHeaderPreview } from "./render/draw-header-preview.js";

const minPreviewScale = 0.25;

export function snapshot(
    header: HTMLCanvasElement,
    source: Hit,
    config: HeaderDrag,
    layout: Layout,
    range: { first: number; last: number; bounds: Rectangle; row: number; count: number },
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
    // В связке обычного и слитого листьев сохраняем форму шапки. Замеряем
    // только небольшое превью, большая группа уже перешла в компактный режим.
    const leaves: Rectangle[] = [];
    if (!compact && range.row === -1 && previewCount > 1) {
        for (let i = 0; i < previewCount; i++) {
            const leaf = layout.bounds(header, selected?.[i] ?? range.first + i, -1);
            if (!leaf) return;
            leaves.push(leaf);
        }
    }
    const mixed = leaves.some(leaf => leaf.y !== first.y);
    const bounds = compact ? source.bounds : range.bounds;
    const top = mixed ? 0 : (bounds.y - rect.top) / zoom;
    const height =
        !mixed && (compact || config.preview === "header") ? bounds.height / zoom : layout.headerHeight - top;
    if (fullWidth <= 0 || height <= 0) return;
    const image = header.ownerDocument.createElement("canvas");
    const ctx = image.getContext("2d");
    if (!ctx) return;
    const width = compact ? 162 : fullWidth;
    const decoration = config.outsidePreview;
    const label =
        (compact && range.count > 0) || (decoration && range.count > 1)
            ? (config.formatCount?.(range.count) ?? String(range.count))
            : undefined;
    const counterFont = `600 11px ${layout.frame?.theme.fontFamily ?? "sans-serif"}`;
    let counterWidth = 0;
    if (label !== undefined) {
        ctx.font = counterFont;
        // Учитываем внутренние и внешние отступы и округление ширины текста браузером.
        counterWidth = Math.min(Math.ceil(ctx.measureText(label).width) + 36, available * 0.65);
    }
    const normalCounterWidth = compact ? counterWidth : 0;
    const scale = Math.min(
        1,
        Math.max(minPreviewScale, config.previewScale ?? 0.85),
        (available - normalCounterWidth) / width,
        160 / height,
        Math.max(1, window.innerHeight - 24) / height
    );
    const clipped = compact || selected !== undefined || x < layout.pinnedWidth || x + width > layout.width;
    const dx = header.width / layout.width;
    const dy = header.height / (layout.headerHeight + 1);
    const w = width * scale + normalCounterWidth;
    const imageHeight = height * scale;
    const ph = normalCounterWidth
        ? Math.min(Math.max(38, imageHeight), Math.max(1, window.innerHeight - 24))
        : imageHeight;
    image.width = Math.max(1, Math.ceil(width * scale * Math.min(dx, 2)));
    image.height = Math.max(1, Math.ceil(imageHeight * Math.min(dy, 2)));

    if (mixed) {
        const sx = image.width / width;
        const sy = image.height / height;
        let left = 0;
        ctx.beginPath();
        for (const leaf of leaves) {
            const leafWidth = leaf.width / zoom - 1;
            ctx.rect(left * sx, ((leaf.y - rect.top) / zoom) * sy, leafWidth * sx, (leaf.height / zoom) * sy);
            left += leafWidth;
        }
        ctx.clip();
    }
    let refresh = 0;
    let disposed = false;
    let unsubscribe: (() => void) | undefined;
    if (clipped) {
        const frame = layout.frame;
        if (!frame) return;
        const paint = () => {
            drawHeaderPreview(
                frame,
                ctx,
                range.first,
                range.last,
                width,
                top,
                height,
                compact ? [source.col] : selected
            );
        };
        const repaint = () => {
            refresh = 0;
            if (disposed) return;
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
    const counter = label !== undefined ? header.ownerDocument.createElement("span") : undefined;
    if (counter || decoration) {
        preview = header.ownerDocument.createElement("div");
        Object.assign(image.style, { width: width * scale + "px", height: imageHeight + "px" });
        Object.assign(preview.style, {
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            overflow: "hidden",
            background: compact ? (layout.frame?.theme.bgHeader ?? layout.background) : "transparent",
            color: layout.frame?.theme.textHeader ?? layout.accent,
            font: counterFont,
        });
        preview.append(image);
    }
    if (counter && label !== undefined) {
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
        if (compact) preview.append(counter);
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
    const normal = { w, ph, decorated: false };
    const iconSize = 16;
    const gap = 8;
    const outside = {
        w: width * scale + counterWidth + iconSize + (counter ? gap : 2 * gap),
        ph: Math.max(ph, counter ? 32 : iconSize + gap),
        decorated: true,
    };
    let icon: HTMLElement | undefined;
    let active = false;
    function setAction(action?: string) {
        const show = decoration !== undefined && decoration.action === action;
        if (show === active) return active ? outside : normal;
        if (show) {
            if (!icon) {
                const original = decoration.icon();
                if (!original) return normal;
                icon = header.ownerDocument.createElement("span");
                icon.append(original.cloneNode(true));
                Object.assign(icon.style, {
                    display: "flex",
                    color: decoration.color,
                    flexShrink: "0",
                    width: iconSize + "px",
                    height: iconSize + "px",
                    marginRight: gap + "px",
                    marginLeft: counter ? "0" : gap + "px",
                });
            }
            if (counter && !compact) preview.append(counter);
            preview.append(icon);
            preview.style.justifyContent = "flex-start";
            preview.style.outline = "1px solid " + decoration.color;
            preview.style.outlineOffset = "-1px";
        } else {
            icon?.remove();
            if (!compact) counter?.remove();
            preview.style.justifyContent = "space-between";
            preview.style.outline = "";
            preview.style.outlineOffset = "";
        }
        active = show;
        const size = active ? outside : normal;
        preview.style.background =
            active || compact ? (layout.frame?.theme.bgHeader ?? layout.background) : "transparent";
        preview.style.width = size.w + "px";
        preview.style.height = size.ph + "px";
        return size;
    }
    return {
        preview,
        setAction,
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
export function mountPreview(canvas: HTMLCanvasElement, preview: HTMLElement) {
    const doc = canvas.ownerDocument;
    const parent = canvas.closest("dialog[open]") ?? doc.fullscreenElement ?? doc.body;
    parent.append(preview);
    if (typeof preview.showPopover === "function") {
        preview.popover = "manual";
        preview.showPopover();
    }
}
