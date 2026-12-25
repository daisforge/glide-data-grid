/* eslint-disable unicorn/no-for-loop */
import type { FullTheme } from "../../../common/styles.js";
import {
    type Item,
    type GridSelection,
    type InnerGridCell,
    type InnerGridColumn,
    type Rectangle,
    type BaseGridCell,
    type SpanAlignment,
    type SpanVerticalAlignment,
} from "../data-grid-types.js";
import { direction } from "../../../common/utils.js";
import React from "react";
import type { BaseDrawArgs, PrepResult } from "../../../cells/cell-types.js";
import { split as splitText, clearCache } from "canvas-hypertxt";
import type { FullyDefined } from "../../../common/support.js";
import { type SpannedGroupRegionCols, findSpannedGroupRegion } from "./spanned-group-regions.js";
import { type ColumnLayout, type StickyAxis, columnLayoutOf } from "./data-grid-freeze.js";

export interface MappedGridColumn extends FullyDefined<InnerGridColumn> {
    sourceIndex: number;
    sticky: boolean;
}

/** Выравнивание с уже подставленными значениями по умолчанию. */
export interface ResolvedSpanAlignment {
    readonly horizontal: "left" | "center" | "right";
    readonly vertical: "top" | "center" | "bottom";
}

/**
 * Подставляет значения по умолчанию, если выравнивание не задано.
 * defaultHorizontal — обычно "left" для колонок и "center" для групп; по вертикали — "center".
 */
export function resolveSpanAlignment(
    align: SpanAlignment | undefined,
    defaultHorizontal: ResolvedSpanAlignment["horizontal"] = "left"
): ResolvedSpanAlignment {
    return {
        horizontal: align?.horizontal ?? defaultHorizontal,
        vertical: align?.vertical ?? "center",
    };
}

/**
 * Покрытая ячейка слитого блока (span/spanRows), но НЕ его origin. Используется
 * в fill/paste/delete, чтобы писать только в origin, а покрытые координаты
 * пропускать — иначе запись летит в середину блока.
 */
export function isCoveredSpanCell(
    cell: Pick<BaseGridCell, "span" | "spanRows">,
    col: number,
    row: number
): boolean {
    return (
        (cell.span !== undefined && cell.span[0] !== col) ||
        (cell.spanRows !== undefined && cell.spanRows[0] !== row)
    );
}

/**
 * Диапазон выделения ровно равен объединённому блоку ячейки фокуса: так бывает,
 * когда форк растянул выбор одной ячейки на весь блок (expandSelection).
 * getCellContent берёт ячейку без служебных колонок слева, их число colOffset.
 * Вызывается один раз на кадр, не на ячейку.
 */
export function rangeIsFocusBlock(
    current: { readonly cell: Item; readonly range: Rectangle },
    rows: number,
    getCellContent: (cell: Item) => Pick<BaseGridCell, "span" | "spanRows">,
    colOffset = 0
): boolean {
    const { range, cell } = current;
    if (range.width * range.height <= 1) return false;
    const [col, row] = cell;
    const dataCol = col - colOffset;
    if (dataCol < 0 || row < 0 || row >= rows) return false;
    const content = getCellContent([dataCol, row]);
    if (content.span === undefined && content.spanRows === undefined) return false;
    const [x0, x1] = content.span ?? [dataCol, dataCol];
    const [y0, y1] = content.spanRows ?? [row, row];
    return (
        range.x === x0 + colOffset &&
        range.y === y0 &&
        range.width === x1 - x0 + 1 &&
        range.height === y1 - y0 + 1
    );
}

/**
 * Вертикальная область прокручиваемых строк в координатах холста: от низа шапки
 * (или закреплённых сверху строк) до верха закреплённых снизу строк.
 */
export function getScrollBodyRange(
    height: number,
    totalHeaderHeight: number,
    pinnedRowsEnd: number | undefined,
    freezeTrailingHeight: number
): { top: number; bottom: number } {
    return { top: pinnedRowsEnd ?? totalHeaderHeight, bottom: height - freezeTrailingHeight };
}

/**
 * Где открыть редактор блока: по выравниванию внутри нарисованного содержимого. Блок
 * в области прокрутки (`body`) остаётся в ней, даже если верх или низ содержимого
 * уехали за край: иначе фокус окажется в поле, которого не видно. Блок в закреплённых
 * и итоговых строках приходит без `body` и стоит там, где нарисован.
 */
export function getSpanEditorPosition(
    content: { readonly y: number; readonly height: number },
    editorHeight: number,
    vertical: SpanVerticalAlignment,
    body: { readonly top: number; readonly bottom: number } | undefined
): number {
    let y = content.y;
    if (vertical === "center") {
        y = content.y + (content.height - editorHeight) / 2;
    } else if (vertical === "bottom") {
        y = content.y + content.height - editorHeight;
    }
    return body === undefined ? y : Math.max(body.top, Math.min(y, body.bottom - editorHeight));
}

/**
 * Origin (левый верхний угол) слитого блока для любой его ячейки. span/spanRows
 * одинаковы на всех ячейках блока, поэтому берём [span[0], spanRows[0]] с
 * фолбэком на исходные координаты. Нормализует клик и навигацию к origin.
 */
export function getSpanOrigin(
    cell: Pick<BaseGridCell, "span" | "spanRows">,
    col: number,
    row: number
): readonly [number, number] {
    return [cell.span?.[0] ?? col, cell.spanRows?.[0] ?? row];
}

/**
 * Считает Y текста и baseline по вертикальному выравниванию внутри ячейки высотой height.
 * middleBias — сдвиг для центрирования (из getMiddleCenterBias); padY — отступ сверху/снизу.
 * lineHeightPx — высота строки. С ней текст «верх» стоит по центру первой строки, как
 * в поле редактора, где над буквами есть межстрочный запас. Без неё буквы прижаты к отступу.
 */
export function getSpanTextY(
    y: number,
    height: number,
    vertical: ResolvedSpanAlignment["vertical"],
    middleBias: number,
    padY: number,
    lineHeightPx?: number
): { y: number; baseline: CanvasTextBaseline } {
    if (vertical === "top") {
        if (lineHeightPx === undefined) return { y: y + padY, baseline: "top" };
        // В блоке ниже строки с отступами текст не опускается ниже центра.
        const lineCenter = Math.min(padY + lineHeightPx / 2, height / 2);
        return { y: y + lineCenter + middleBias, baseline: "middle" };
    }
    if (vertical === "bottom") return { y: y + height - padY, baseline: "bottom" };
    // middleBias из getMiddleCenterBias рассчитан под baseline "middle": он двигает
    // текст от середины шрифта к оптическому центру. С baseline "alphabetic" эта
    // поправка не центрирует, и текст сидит выше центра, поэтому используем "middle".
    return { y: y + height / 2 + middleBias, baseline: "middle" };
}

/**
 * Рисует текст с выравниванием в объединённой ячейке — общий код для колонок и групп.
 * По горизонтали держит текст в пределах [boxLeft, boxRight], по вертикали — через getSpanTextY.
 * Сохраняет и возвращает обратно textAlign/textBaseline.
 */
export function drawSpanAlignedText(
    ctx: CanvasRenderingContext2D,
    text: string,
    boxLeft: number,
    boxRight: number,
    y: number,
    height: number,
    align: ResolvedSpanAlignment,
    middleBias: number,
    padY: number,
    lineHeightPx?: number
): void {
    const right = Math.max(boxLeft, boxRight);
    let textX = boxLeft;
    let textAlign: CanvasTextAlign = "left";
    if (align.horizontal === "center") {
        textX = (boxLeft + right) / 2;
        textAlign = "center";
    } else if (align.horizontal === "right") {
        textX = right;
        textAlign = "right";
    }
    const placement = getSpanTextY(y, height, align.vertical, middleBias, padY, lineHeightPx);
    const prevAlign = ctx.textAlign;
    const prevBaseline = ctx.textBaseline;
    ctx.textAlign = textAlign;
    ctx.textBaseline = placement.baseline;
    ctx.fillText(text, textX, placement.y);
    ctx.textAlign = prevAlign;
    ctx.textBaseline = prevBaseline;
}

export function useMappedColumns(
    columns: readonly InnerGridColumn[],
    freezeColumns: number,
    spanAlign?: SpanAlignment,
    spanGroupHeaderDefault?: boolean,
    stickyColumns?: readonly number[]
): readonly MappedGridColumn[] {
    return React.useMemo(() => {
        const stickyColumnSet = stickyColumns === undefined ? undefined : new Set(stickyColumns);
        return columns.map(
                (c, i): MappedGridColumn => ({
                    group: c.group,
                    // Флаг слитной шапки имеет смысл только для колонки БЕЗ группы. Значение
                    // самой колонки (true/false) важнее grid-дефолта spanGroupHeaderDefault; если
                    // у колонки не задано — берём дефолт (проп DataEditor). Нормализуем здесь
                    // (единый источник), чтобы render/bounds/hit-test/clip видели согласованное
                    // значение и не рассинхронились на «группа + флаг».
                    spanGroupHeader:
                        (c.spanGroupHeader ?? spanGroupHeaderDefault) === true &&
                        (c.group === undefined ||
                            c.group === "" ||
                            (Array.isArray(c.group) && c.group.length === 0)),
                    // Значение колонки важнее общего spanAlign.
                    spanGroupHeaderAlign: c.spanGroupHeaderAlign ?? spanAlign,
                    grow: c.grow,
                    hasMenu: c.hasMenu,
                    icon: c.icon,
                    id: c.id,
                    menuIcon: c.menuIcon,
                    overlayIcon: c.overlayIcon,
                    sourceIndex: i,
                    sticky: i < freezeColumns || stickyColumnSet?.has(i) === true,
                    indicatorIcon: c.indicatorIcon,
                    style: c.style,
                    themeOverride: c.themeOverride,
                    title: c.title,
                    trailingRowOptions: c.trailingRowOptions,
                    width: c.width,
                    minWidth: c.minWidth,
                    maxWidth: c.maxWidth,
                    maxAutoWidth: c.maxAutoWidth,
                    resizable: c.resizable,
                    growOffset: c.growOffset,
                    rowMarker: c.rowMarker,
                    rowMarkerChecked: c.rowMarkerChecked,
                    headerRowMarkerTheme: c.headerRowMarkerTheme,
                    headerRowMarkerAlwaysVisible: c.headerRowMarkerAlwaysVisible,
                    headerRowMarkerDisabled: c.headerRowMarkerDisabled,
                })
        );
    }, [columns, freezeColumns, spanAlign, spanGroupHeaderDefault, stickyColumns]);
}

export function gridSelectionHasItem(sel: GridSelection, item: Item): boolean {
    const [col, row] = item;
    if (sel.columns.hasIndex(col) || sel.rows.hasIndex(row)) return true;
    if (sel.current !== undefined) {
        if (itemsAreEqual(sel.current.cell, item)) return true;
        const toCheck = [sel.current.range, ...sel.current.rangeStack]; // FIXME: pointless alloc
        for (const r of toCheck) {
            // dont we have a function for this?
            if (col >= r.x && col < r.x + r.width && row >= r.y && row < r.y + r.height) return true;
        }
    }
    return false;
}

export function isGroupEqual(
    left: string | readonly string[] | undefined,
    right: string | readonly string[] | undefined,
    level?: number
): boolean {
    if (left === undefined && right === undefined) return true;
    if (left === undefined || right === undefined) return false;

    const leftArray = typeof left === "string" ? [left] : left;
    const rightArray = typeof right === "string" ? [right] : right;

    if (level !== undefined) {
        // Пустые ячейки нижнего ряда можно объединять только внутри одной ветви.
        // Иначе hover соседа очищает часть слитой ячейки другого родителя.
        for (let i = 0; i <= level; i++) {
            if ((leftArray[i] ?? "") !== (rightArray[i] ?? "")) return false;
        }
        return true;
    }

    // Compare all levels
    if (leftArray.length !== rightArray.length) return false;
    for (let i = 0; i < leftArray.length; i++) {
        if (leftArray[i] !== rightArray[i]) return false;
    }
    return true;
}

export function cellIsSelected(location: Item, cell: InnerGridCell, selection: GridSelection): boolean {
    if (selection.current === undefined) return false;

    const selCol = selection.current.cell[0];
    const selRow = selection.current.cell[1];

    // Строка: точное совпадение, либо (для rowspan) выбранная строка попадает в диапазон
    // spanRows ячейки — тогда весь объединённый блок считается выделенным.
    const rowMatch =
        cell.spanRows === undefined ? location[1] === selRow : selRow >= cell.spanRows[0] && selRow <= cell.spanRows[1];
    if (!rowMatch) return false;

    if (cell.span === undefined) {
        return selCol === location[0];
    }

    return selCol >= cell.span[0] && selCol <= cell.span[1];
}

export function itemIsInRect(location: Item, rect: Rectangle): boolean {
    const [x, y] = location;

    return x >= rect.x && x < rect.x + rect.width && y >= rect.y && y < rect.y + rect.height;
}

export function itemsAreEqual(a: Item | undefined, b: Item | undefined): boolean {
    return a?.[0] === b?.[0] && a?.[1] === b?.[1];
}

export function rectBottomRight(rect: Rectangle): Item {
    return [rect.x + rect.width - 1, rect.y + rect.height - 1];
}

// Экспортируется для юнит-теста перекрытий span/spanRows с прямоугольником выделения.
export function cellIsInRect(location: Item, cell: InnerGridCell, rect: Rectangle): boolean {
    const startX = rect.x;
    const endX = rect.x + rect.width - 1;
    const startY = rect.y;
    const endY = rect.y + rect.height - 1;

    const [cellCol, cellRow] = location;
    // Rowspan-перекрытие — дословное зеркало колоночной ветки ниже, включая её
    // quirk (`rowSpanStart <= endY` во втором условии). Менять обе ветки или ни одной.
    if (cell.spanRows === undefined) {
        if (cellRow < startY || cellRow > endY) return false;
    } else {
        const [rowSpanStart, rowSpanEnd] = cell.spanRows;
        const rowOverlap =
            (rowSpanStart >= startY && rowSpanStart <= endY) ||
            (rowSpanEnd >= startY && rowSpanStart <= endY) ||
            (rowSpanStart < startY && rowSpanEnd > endY);
        if (!rowOverlap) return false;
    }

    if (cell.span === undefined) {
        return cellCol >= startX && cellCol <= endX;
    }

    const [spanStart, spanEnd] = cell.span;
    return (
        (spanStart >= startX && spanStart <= endX) ||
        (spanEnd >= startX && spanStart <= endX) ||
        (spanStart < startX && spanEnd > endX)
    );
}

export function cellIsInRange(
    location: Item,
    cell: InnerGridCell,
    selection: GridSelection,
    includeSingleSelection: boolean
): boolean {
    if (selection.current === undefined) return false;

    const { range, rangeStack } = selection.current;

    if ((includeSingleSelection || range.height * range.width > 1) && cellIsInRect(location, cell, range)) {
        return true;
    }
    return rangeStack.some(r => cellIsInRect(location, cell, r));
}

export function remapForDnDState(
    columns: readonly MappedGridColumn[],
    dndState?: {
        src: number;
        dest: number;
    }
) {
    let mappedCols = columns;
    if (dndState !== undefined) {
        let writable = [...columns];
        const temp = mappedCols[dndState.src];
        if (dndState.src > dndState.dest) {
            writable.splice(dndState.src, 1);
            writable.splice(dndState.dest, 0, temp);
        } else {
            writable.splice(dndState.dest + 1, 0, temp);
            writable.splice(dndState.src, 1);
        }
        writable = writable.map((c, i) => ({
            ...c,
            sticky: columns[i].sticky,
        }));
        mappedCols = writable;
    }
    return mappedCols;
}

export function getStickyWidth(
    columns: readonly MappedGridColumn[],
    dndState?: {
        src: number;
        dest: number;
    }
): number {
    let result = 0;
    const remapped = remapForDnDState(columns, dndState);
    for (let i = 0; i < remapped.length; i++) {
        const c = remapped[i];
        if (c.sticky) result += c.width;
        else break;
    }

    return result;
}

export function getFreezeTrailingHeight(
    rows: number,
    freezeTrailingRows: number,
    getRowHeight: number | ((row: number) => number)
): number {
    if (typeof getRowHeight === "number") {
        return freezeTrailingRows * getRowHeight;
    } else {
        let result = 0;
        for (let i = rows - freezeTrailingRows; i < rows; i++) {
            result += getRowHeight(i);
        }
        return result;
    }
}

export function getEffectiveColumns(
    columns: readonly MappedGridColumn[],
    cellXOffset: number,
    width: number,
    dndState?: {
        src: number;
        dest: number;
    },
    tx?: number
): readonly MappedGridColumn[] {
    const mappedCols = remapForDnDState(columns, dndState);

    const sticky: MappedGridColumn[] = [];
    for (const c of mappedCols) {
        if (c.sticky) {
            sticky.push(c);
        } else {
            break;
        }
    }
    if (sticky.length > 0) {
        for (const c of sticky) {
            width -= c.width;
        }
    }
    let endIndex = cellXOffset;
    let curX = tx ?? 0;

    while (curX <= width && endIndex < mappedCols.length) {
        curX += mappedCols[endIndex].width;
        endIndex++;
    }

    for (let i = cellXOffset; i < endIndex; i++) {
        const c = mappedCols[i];
        if (!c.sticky) {
            sticky.push(c);
        }
    }

    return sticky;
}

export function getColumnIndexForX(
    targetX: number,
    effectiveColumns: readonly MappedGridColumn[],
    translateX?: number,
    layout: ColumnLayout | undefined = columnLayoutOf(effectiveColumns)
): number {
    let x = 0;
    for (const c of effectiveColumns) {
        // Закреплённые идут первыми и занимают [0, pinnedEnd), поэтому выигрывают попадание в зону.
        const cx = layout !== undefined ? layout.drawX(c.sourceIndex) : c.sticky ? x : x + (translateX ?? 0);
        if (targetX <= cx + c.width) {
            return c.sourceIndex;
        }
        x += c.width;
    }
    return -1;
}

export function getRowIndexForY(
    targetY: number,
    height: number,
    hasGroups: boolean,
    headerHeight: number,
    groupHeaderHeight: number | number[],
    rows: number,
    rowHeight: number | ((index: number) => number),
    cellYOffset: number,
    translateY: number,
    freezeTrailingRows: number,
    groupHeaderLevels?: number,
    rowAxis?: StickyAxis
): number | undefined {
    const groupHeightsArray = Array.isArray(groupHeaderHeight) ? groupHeaderHeight : undefined;
    const groupHeaderHeightValue = typeof groupHeaderHeight === "number" ? groupHeaderHeight : undefined;
    const levels = groupHeightsArray?.length ?? (groupHeaderLevels ?? (hasGroups ? 1 : 0));
    const groupHeights = hasGroups
        ? (groupHeightsArray !== undefined
              ? groupHeightsArray.reduce((sum, h) => sum + h, 0)
              : (levels > 0 && groupHeaderHeightValue !== undefined ? groupHeaderHeightValue * levels : 0))
        : 0;
    const totalHeaderHeight = headerHeight + groupHeights;
    if (hasGroups && levels > 0 && targetY <= groupHeights) {
        if (groupHeightsArray !== undefined) {
            let yOffset = 0;
            for (let level = 0; level < levels; level++) {
                yOffset += groupHeightsArray[level] ?? groupHeightsArray[0] ?? 0;
                if (targetY <= yOffset) return -2 - level;
            }
            return -2 - (levels - 1);
        }
        if (groupHeaderHeightValue === undefined || groupHeaderHeightValue <= 0) return -2;
        const groupLevel = Math.min(levels - 1, Math.max(0, Math.floor(targetY / groupHeaderHeightValue)));
        return -2 - groupLevel;
    }
    if (targetY <= totalHeaderHeight) return -1;

    let y = height;
    for (let fr = 0; fr < freezeTrailingRows; fr++) {
        const row = rows - 1 - fr;
        const rh = typeof rowHeight === "number" ? rowHeight : rowHeight(row);
        y -= rh;
        if (targetY >= y) {
            return row;
        }
    }

    const pinnedRow = rowAxis?.pinnedAt(targetY);
    if (pinnedRow !== undefined) return pinnedRow;

    const effectiveRows = rows - freezeTrailingRows;

    const ty = targetY - (translateY ?? 0);
    if (typeof rowHeight === "number") {
        const target = Math.floor((ty - totalHeaderHeight) / rowHeight) + cellYOffset;
        if (target >= effectiveRows) return undefined;
        return target;
    } else {
        let curY = totalHeaderHeight;
        for (let i = cellYOffset; i < effectiveRows; i++) {
            const rh = rowHeight(i);
            if (ty <= curY + rh) return i;
            curY += rh;
        }
        return undefined;
    }
}

let metricsSize = 0;
let metricsCache: Record<string, TextMetrics | undefined> = {};
const isSSR = typeof window === "undefined";

async function clearCacheOnLoad() {
    if (isSSR || document?.fonts?.ready === undefined) return;
    await document.fonts.ready;
    metricsSize = 0;
    metricsCache = {};
    clearCache();
}

void clearCacheOnLoad();

function makeCacheKey(
    s: string,
    ctx: CanvasRenderingContext2D | undefined,
    baseline: "alphabetic" | "middle",
    font?: string
) {
    return `${s}_${font ?? ctx?.font}_${baseline}`;
}

/** @category Drawing */
export function measureTextCached(
    s: string,
    ctx: CanvasRenderingContext2D,
    font?: string,
    baseline: "middle" | "alphabetic" = "middle"
): TextMetrics {
    const key = makeCacheKey(s, ctx, baseline, font);
    let metrics = metricsCache[key];
    if (metrics === undefined) {
        metrics = ctx.measureText(s);
        metricsCache[key] = metrics;
        metricsSize++;
    }

    if (metricsSize > 10_000) {
        metricsCache = {};
        metricsSize = 0;
    }

    return metrics;
}

export function getMeasuredTextCache(s: string, font: string): TextMetrics | undefined {
    const key = makeCacheKey(s, undefined, "middle", font);
    return metricsCache[key];
}

/** @category Drawing */
export function getMiddleCenterBias(ctx: CanvasRenderingContext2D, font: string | FullTheme): number {
    if (typeof font !== "string") {
        font = font.baseFontFull;
    }
    return getMiddleCenterBiasInner(ctx, font);
}

function loadMetric(ctx: CanvasRenderingContext2D, baseline: "alphabetic" | "middle") {
    const sample = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

    ctx.save();
    ctx.textBaseline = baseline;
    const result = ctx.measureText(sample);

    ctx.restore();

    return result;
}

const biasCache: { key: string; val: number }[] = [];

function getMiddleCenterBiasInner(ctx: CanvasRenderingContext2D, font: string): number {
    for (const x of biasCache) {
        if (x.key === font) return x.val;
    }

    const alphabeticMetrics = loadMetric(ctx, "alphabetic");
    const middleMetrics = loadMetric(ctx, "middle");

    const bias =
        -(middleMetrics.actualBoundingBoxDescent - alphabeticMetrics.actualBoundingBoxDescent) +
        alphabeticMetrics.actualBoundingBoxAscent / 2;

    biasCache.push({
        key: font,
        val: bias,
    });

    return bias;
}

export function drawLastUpdateUnderlay(
    args: BaseDrawArgs,
    lastUpdate: number | undefined,
    frameTime: number,
    lastPrep: PrepResult | undefined,
    isLastCol: boolean,
    isLastRow: boolean
) {
    const { ctx, rect, theme } = args;
    let progress = Number.MAX_SAFE_INTEGER;
    const animTime = 500;
    if (lastUpdate !== undefined) {
        progress = frameTime - lastUpdate;

        if (progress < animTime) {
            const fade = 1 - progress / animTime;
            ctx.globalAlpha = fade;
            ctx.fillStyle = theme.bgSearchResult;
            ctx.fillRect(rect.x + 1, rect.y + 1, rect.width - (isLastCol ? 2 : 1), rect.height - (isLastRow ? 2 : 1));
            ctx.globalAlpha = 1;
            if (lastPrep !== undefined) {
                lastPrep.fillStyle = theme.bgSearchResult;
            }
        }
    }

    return progress < animTime;
}

export function prepTextCell(
    args: BaseDrawArgs,
    lastPrep: PrepResult | undefined,
    overrideColor?: string
): Partial<PrepResult> {
    const { ctx, theme } = args;
    const result: Partial<PrepResult> = lastPrep ?? {};

    const newFill = overrideColor ?? theme.textDark;
    if (newFill !== result.fillStyle) {
        ctx.fillStyle = newFill;
        result.fillStyle = newFill;
    }
    return result;
}

/** @category Drawing */
export function drawTextCellExternal(
    args: BaseDrawArgs,
    data: string,
    contentAlign?: BaseGridCell["contentAlign"],
    allowWrapping?: boolean,
    hyperWrapping?: boolean
) {
    const { rect, ctx, theme } = args;

    ctx.fillStyle = theme.textDark;
    drawTextCell(
        {
            ctx: ctx,
            rect,
            theme: theme,
        },
        data,
        contentAlign,
        allowWrapping,
        hyperWrapping
    );
}

function drawSingleTextLine(
    ctx: CanvasRenderingContext2D,
    data: string,
    x: number,
    y: number,
    w: number,
    h: number,
    bias: number,
    theme: FullTheme,
    contentAlign?: BaseGridCell["contentAlign"]
) {
    if (contentAlign === "right") {
        ctx.fillText(data, x + w - (theme.cellHorizontalPadding + 0.5), y + h / 2 + bias);
    } else if (contentAlign === "center") {
        ctx.fillText(data, x + w / 2, y + h / 2 + bias);
    } else {
        ctx.fillText(data, x + theme.cellHorizontalPadding + 0.5, y + h / 2 + bias);
    }
}

export function getEmHeight(ctx: CanvasRenderingContext2D, fontStyle: string): number {
    const textMetrics = measureTextCached("ABCi09jgqpy", ctx, fontStyle); // do not question the magic string
    return textMetrics.actualBoundingBoxAscent + textMetrics.actualBoundingBoxDescent;
}

/** Множитель высоты строки больше этого не бывает, а высота в px меньше не бывает. */
const LINE_HEIGHT_PX_MIN = 4;

/**
 * Высота строки текста ячейки в px. В теме lineHeight бывает множителем (по умолчанию 1.4,
 * так его понимает перенос строк) или готовой высотой в px.
 */
export function getLineHeightPx(ctx: CanvasRenderingContext2D, theme: FullTheme): number {
    return theme.lineHeight >= LINE_HEIGHT_PX_MIN
        ? theme.lineHeight
        : theme.lineHeight * getEmHeight(ctx, theme.baseFontFull);
}

function truncateString(data: string, w: number): string {
    if (data.includes("\n")) {
        // new lines are rare and split is relatively expensive compared to the search
        // it pays off to not do the split contantly. More accurately... it pays off not to run the regex.
        // what even is the point of this? So what if there is a /r at the end of a line? It wont be drawn anyway.
        data = data.split(/\r?\n/, 1)[0];
    }
    const max = w / 4; // no need to round, slice will just truncate this
    if (data.length > max) {
        data = data.slice(0, max);
    }
    return data;
}

function drawMultiLineText(
    ctx: CanvasRenderingContext2D,
    data: string,
    x: number,
    y: number,
    w: number,
    h: number,
    bias: number,
    theme: FullTheme,
    contentAlign?: BaseGridCell["contentAlign"],
    hyperWrapping?: boolean
) {
    const fontStyle = theme.baseFontFull;
    const split = splitText(ctx, data, fontStyle, w - theme.cellHorizontalPadding * 2, hyperWrapping ?? false);

    const emHeight = getEmHeight(ctx, fontStyle);
    const lineHeight = theme.lineHeight * emHeight;

    const actualHeight = emHeight + lineHeight * (split.length - 1);
    const mustClip = actualHeight + theme.cellVerticalPadding > h;

    if (mustClip) {
        // well now we have to clip because we might render outside the cell vertically
        ctx.save();
        ctx.rect(x, y, w, h);
        ctx.clip();
    }

    const optimalY = y + h / 2 - actualHeight / 2;
    let drawY = Math.max(y + theme.cellVerticalPadding, optimalY);
    for (const line of split) {
        drawSingleTextLine(ctx, line, x, drawY, w, emHeight, bias, theme, contentAlign);
        drawY += lineHeight;
        if (drawY > y + h) break;
    }
    if (mustClip) {
        ctx.restore();
    }
}

/** @category Drawing */
export function drawTextCell(
    args: Pick<BaseDrawArgs, "rect" | "ctx" | "theme"> & { readonly cell?: BaseGridCell },
    data: string,
    contentAlign?: BaseGridCell["contentAlign"],
    allowWrapping?: boolean,
    hyperWrapping?: boolean
): void {
    const { ctx, rect, theme } = args;

    const { x, y, width: w, height: h } = rect;

    allowWrapping = allowWrapping ?? false;

    if (!allowWrapping) {
        data = truncateString(data, w);
    }

    const bias = getMiddleCenterBias(ctx, theme);

    const isRtl = direction(data) === "rtl";

    if (contentAlign === undefined && isRtl) {
        contentAlign = "right";
    }

    if (isRtl) {
        ctx.direction = "rtl";
    }

    if (data.length > 0) {
        // Слитая ячейка (rowspan/colspan c явным spanAlign): выравниваем по 2 осям через
        // общий примитив drawSpanAlignedText. Горизонталь по умолчанию — из contentAlign
        // (иначе left), вертикаль — center. Чистый colspan без spanAlign идёт прежним путём.
        const spanCell = args.cell;
        if (
            !allowWrapping &&
            spanCell !== undefined &&
            (spanCell.spanAlign !== undefined || spanCell.spanRows !== undefined)
        ) {
            const resolved = resolveSpanAlignment(spanCell.spanAlign, contentAlign ?? "left");
            const boxLeft = x + theme.cellHorizontalPadding + 0.5;
            const boxRight = x + w - (theme.cellHorizontalPadding + 0.5);
            drawSpanAlignedText(
                ctx,
                data,
                boxLeft,
                boxRight,
                y,
                h,
                resolved,
                bias,
                theme.cellVerticalPadding,
                resolved.vertical === "top" ? getLineHeightPx(ctx, theme) : undefined
            );
            if (isRtl) {
                ctx.direction = "inherit";
            }
            return;
        }
        let changed = false;
        if (contentAlign === "right") {
            // Use right alignment as default for RTL text
            ctx.textAlign = "right";
            changed = true;
        } else if (contentAlign !== undefined && contentAlign !== "left") {
            // Since default is start (=left), only apply if alignment is center or right
            ctx.textAlign = contentAlign;
            changed = true;
        }

        if (!allowWrapping) {
            drawSingleTextLine(ctx, data, x, y, w, h, bias, theme, contentAlign);
        } else {
            drawMultiLineText(ctx, data, x, y, w, h, bias, theme, contentAlign, hyperWrapping);
        }

        if (changed) {
            // Reset alignment to default
            ctx.textAlign = "start";
        }

        if (isRtl) {
            ctx.direction = "inherit";
        }
    }
}

interface CornerRadius {
    tl: number;
    tr: number;
    bl: number;
    br: number;
}

export function roundedRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number | CornerRadius
) {
    if (typeof radius === "number") {
        radius = { tl: radius, tr: radius, br: radius, bl: radius };
    }

    // restrict radius to a reasonable max
    radius = {
        tl: Math.max(0, Math.min(radius.tl, height / 2, width / 2)),
        tr: Math.max(0, Math.min(radius.tr, height / 2, width / 2)),
        bl: Math.max(0, Math.min(radius.bl, height / 2, width / 2)),
        br: Math.max(0, Math.min(radius.br, height / 2, width / 2)),
    };

    ctx.moveTo(x + radius.tl, y);
    ctx.arcTo(x + width, y, x + width, y + radius.tr, radius.tr);
    ctx.arcTo(x + width, y + height, x + width - radius.br, y + height, radius.br);
    ctx.arcTo(x, y + height, x, y + height - radius.bl, radius.bl);
    ctx.arcTo(x, y, x + radius.tl, y, radius.tl);
}

interface Point {
    x: number;
    y: number;
    radius?: number;
}

interface Vector {
    nx: number;
    ny: number;
    len: number;
    x: number;
    y: number;
    ang: number;
}

export function drawMenuDots(ctx: CanvasRenderingContext2D, dotsX: number, dotsY: number) {
    const radius = 1.25;
    ctx.arc(dotsX, dotsY - radius * 3.5, radius, 0, 2 * Math.PI, false);
    ctx.arc(dotsX, dotsY, radius, 0, 2 * Math.PI, false);
    ctx.arc(dotsX, dotsY + radius * 3.5, radius, 0, 2 * Math.PI, false);
}

export function roundedPoly(ctx: CanvasRenderingContext2D, points: Point[], radiusAll: number) {
    // convert 2 points into vector form, polar form, and normalised
    const asVec = function (p: Point, pp: Point): Vector {
        const vx = pp.x - p.x;
        const vy = pp.y - p.y;
        const vlen = Math.sqrt(vx * vx + vy * vy);
        const vnx = vx / vlen;
        const vny = vy / vlen;
        return {
            x: vx,
            y: pp.y - p.y,
            len: vlen,
            nx: vnx,
            ny: vny,
            ang: Math.atan2(vny, vnx),
        };
    };
    let radius: number;
    // const v1: Vector = {} as any;
    // const v2: Vector = {} as any;
    const len = points.length;
    let p1 = points[len - 1];
    // for each point
    for (let i = 0; i < len; i++) {
        let p2 = points[i % len];
        const p3 = points[(i + 1) % len];
        //-----------------------------------------
        // Part 1
        const v1 = asVec(p2, p1);
        const v2 = asVec(p2, p3);
        const sinA = v1.nx * v2.ny - v1.ny * v2.nx;
        const sinA90 = v1.nx * v2.nx - v1.ny * -v2.ny;
        let angle = Math.asin(sinA < -1 ? -1 : sinA > 1 ? 1 : sinA);
        //-----------------------------------------
        let radDirection = 1;
        let drawDirection = false;
        if (sinA90 < 0) {
            if (angle < 0) {
                angle = Math.PI + angle;
            } else {
                angle = Math.PI - angle;
                radDirection = -1;
                drawDirection = true;
            }
        } else {
            if (angle > 0) {
                radDirection = -1;
                drawDirection = true;
            }
        }
        radius = p2.radius !== undefined ? p2.radius : radiusAll;
        //-----------------------------------------
        // Part 2
        const halfAngle = angle / 2;
        //-----------------------------------------

        //-----------------------------------------
        // Part 3
        let lenOut = Math.abs((Math.cos(halfAngle) * radius) / Math.sin(halfAngle));
        //-----------------------------------------

        //-----------------------------------------
        // Special part A
        let cRadius: number;
        if (lenOut > Math.min(v1.len / 2, v2.len / 2)) {
            lenOut = Math.min(v1.len / 2, v2.len / 2);
            cRadius = Math.abs((lenOut * Math.sin(halfAngle)) / Math.cos(halfAngle));
        } else {
            cRadius = radius;
        }
        //-----------------------------------------
        // Part 4
        let x = p2.x + v2.nx * lenOut;
        let y = p2.y + v2.ny * lenOut;
        //-----------------------------------------
        // Part 5
        x += -v2.ny * cRadius * radDirection;
        y += v2.nx * cRadius * radDirection;
        //-----------------------------------------
        // Part 6
        ctx.arc(
            x,
            y,
            cRadius,
            v1.ang + (Math.PI / 2) * radDirection,
            v2.ang - (Math.PI / 2) * radDirection,
            drawDirection
        );
        //-----------------------------------------
        p1 = p2;
        p2 = p3;
    }
    ctx.closePath();
}

export function computeBounds(
    col: number,
    row: number,
    width: number,
    height: number,
    groupHeaderHeight: number | number[],
    totalHeaderHeight: number,
    cellXOffset: number,
    cellYOffset: number,
    translateX: number,
    translateY: number,
    rows: number,
    freezeColumns: number,
    freezeTrailingRows: number,
    mappedColumns: readonly MappedGridColumn[],
    rowHeight: number | ((index: number) => number),
    spannedGroupRegions?: readonly SpannedGroupRegionCols[],
    layout?: ColumnLayout,
    rowAxis?: StickyAxis
): Rectangle {
    const result: Rectangle = {
        x: 0,
        y: totalHeaderHeight + translateY,
        width: 0,
        height: 0,
    };

    if (col >= mappedColumns.length || row >= rows || col < 0) {
        return result;
    }

    const groupHeights = Array.isArray(groupHeaderHeight)
        ? groupHeaderHeight.reduce((sum, h) => sum + h, 0)
        : groupHeaderHeight;
    const headerHeight = totalHeaderHeight - groupHeights;

    // С раскладкой «закреплена» — это закреплена в этом кадре, а не префикс freezeColumns.
    const isPinned = (columnIndex: number) =>
        layout === undefined ? mappedColumns[columnIndex].sticky : layout.isPinned(columnIndex);
    const pinnedWidth = layout === undefined ? getStickyWidth(mappedColumns) : layout.axis.pinnedEnd;

    if (layout !== undefined) {
        result.x = layout.drawX(col);
    } else if (col >= freezeColumns) {
        const dir = cellXOffset > col ? -1 : 1;
        const freezeWidth = getStickyWidth(mappedColumns);
        result.x += freezeWidth + translateX;
        for (let i = cellXOffset; i !== col; i += dir) {
            result.x += mappedColumns[dir === 1 ? i : i - 1].width * dir;
        }
    } else {
        for (let i = 0; i < col; i++) {
            result.x += mappedColumns[i].width;
        }
    }
    result.width = mappedColumns[col].width + 1;

    if (row === -1) {
        if (mappedColumns[col].spanGroupHeader === true) {
            // Слитая шапка: одна ячейка на всю высоту — bounds для hover/click/меню/damage.
            result.y = 0;
            result.height = totalHeaderHeight;
        } else {
            result.y = groupHeights;
            result.height = headerHeight;
        }
    } else if (row <= -2) {
        // Multi-level group headers: -2 is top level, -3 is second level, etc.
        const level = -2 - row;
        const heights = Array.isArray(groupHeaderHeight) ? groupHeaderHeight : [groupHeaderHeight];
        let yOffset = 0;
        for (let i = 0; i < level && i < heights.length; i++) {
            yOffset += heights[i] ?? heights[0] ?? 0;
        }
        const levelHeight = heights[level] ?? heights[0] ?? 0;
        result.y = yOffset;
        result.height = levelHeight;

        // Слитая группа (rowspan): bounds на всю слитую высоту — от верха региона до низа
        // групп-шапки. x-диапазон расширяем на уровне ВЕРХА региона (spanLevel).
        const region = spannedGroupRegions && findSpannedGroupRegion(spannedGroupRegions,col,level);
        const spanLevel = region?.level ?? level;
        if (region !== undefined) {
            let yTop = 0;
            for (let i = 0; i < region.level && i < heights.length; i++) {
                yTop += heights[i] ?? heights[0] ?? 0;
            }
            result.y = yTop;
            result.height = groupHeights - yTop;
        }

        let start = col;
        const group = mappedColumns[col].group;
        const sticky = isPinned(col);
        while (
            start > 0 &&
            isGroupEqual(mappedColumns[start - 1].group, group, spanLevel) &&
            isPinned(start - 1) === sticky
        ) {
            const c = mappedColumns[start - 1];
            result.x -= c.width;
            result.width += c.width;
            start--;
        }

        let end = col;
        while (
            end + 1 < mappedColumns.length &&
            isGroupEqual(mappedColumns[end + 1].group, group, spanLevel) &&
            isPinned(end + 1) === sticky
        ) {
            const c = mappedColumns[end + 1];
            result.width += c.width;
            end++;
        }
        if (!sticky) {
            const clip = result.x - pinnedWidth;
            if (clip < 0) {
                result.x -= clip;
                result.width += clip;
            }

            if (result.x + result.width > width) {
                result.width = width - result.x;
            }
        }
    } else if (rowAxis?.isPinned(row) === true) {
        result.y = rowAxis.stickyPosition(row) ?? result.y;
        result.height = (rowAxis.stickySize(row) ?? 0) + 1;
    } else if (row >= rows - freezeTrailingRows) {
        let dy = rows - row;
        result.y = height;
        while (dy > 0) {
            const r = row + dy - 1;
            result.height = typeof rowHeight === "number" ? rowHeight : rowHeight(r);
            result.y -= result.height;
            dy--;
        }
        result.height += 1;
    } else {
        const dir = cellYOffset > row ? -1 : 1;
        if (typeof rowHeight === "number") {
            const delta = row - cellYOffset;
            result.y += delta * rowHeight;
        } else {
            for (let r = cellYOffset; r !== row; r += dir) {
                result.y += rowHeight(r) * dir;
            }
        }
        result.height = (typeof rowHeight === "number" ? rowHeight : rowHeight(row)) + 1;
    }

    return result;
}
