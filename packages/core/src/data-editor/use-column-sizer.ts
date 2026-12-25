import * as React from "react";
import type { FullTheme } from "../common/styles.js";
import type { DataGridSearchProps } from "../internal/data-grid-search/data-grid-search.js";
import type { GetCellRendererCallback } from "../cells/cell-types.js";

import {
    type CellArray,
    type GridCell,
    type GridColumn,
    type InnerGridColumn,
    isSizedGridColumn,
    resolveCellsThunk,
    type SizedGridColumn,
} from "../internal/data-grid/data-grid-types.js";
const defaultSize = 150;

function clampSizedColumn(c: SizedGridColumn): SizedGridColumn {
    let w = c.width;
    if (c.minWidth !== undefined && w < c.minWidth) w = c.minWidth;
    if (c.maxWidth !== undefined && w > c.maxWidth) w = c.maxWidth;
    return w === c.width ? c : { ...c, width: w };
}

function measureCell(
    ctx: CanvasRenderingContext2D,
    cell: GridCell,
    theme: FullTheme,
    getCellRenderer: GetCellRendererCallback
): number {
    const r = getCellRenderer(cell);
    return r?.measure?.(ctx, cell, theme) ?? defaultSize;
}

export function measureColumn(
    ctx: CanvasRenderingContext2D,
    theme: FullTheme,
    c: GridColumn,
    colIndex: number,
    selectedData: CellArray,
    minColumnWidth: number,
    maxColumnWidth: number,
    removeOutliers: boolean,
    getCellRenderer: GetCellRendererCallback
): SizedGridColumn {
    let max = 0;
    // Для обычного автоподбора достаточно максимума. Массив нужен только
    // при фильтрации выбросов.
    const data = selectedData ?? [];
    if (removeOutliers && data.length > 5) {
        const sizes = data.map(row => measureCell(ctx, row[colIndex], theme, getCellRenderer));
        const average = sizes.reduce((sum, size) => sum + size, 0) / sizes.length;
        for (const size of sizes) {
            if (size < average * 2) max = Math.max(max, size);
        }
    } else {
        for (const row of data) {
            max = Math.max(max, measureCell(ctx, row[colIndex], theme, getCellRenderer));
        }
    }
    const currentFont = ctx.font;
    ctx.font = theme.headerFontFull;
    max = Math.max(max, ctx.measureText(c.title).width + theme.cellHorizontalPadding * 2 + (c.icon === undefined ? 0 : 28));
    ctx.font = currentFont;
    const effectiveMin = c.minWidth ?? minColumnWidth;
    const rawAutoMax = c.maxAutoWidth ?? maxColumnWidth;
    const effectiveMax = c.maxWidth !== undefined ? Math.min(rawAutoMax, c.maxWidth) : rawAutoMax;
    const final = Math.max(Math.ceil(effectiveMin), Math.min(Math.floor(effectiveMax), Math.ceil(max)));

    return {
        ...c,
        width: final,
    };
}

/** Размер порции ограничивает объём временных ячеек при измерении всей колонки. */
export const AUTO_SIZE_BATCH_ROWS = 128;
/** Сокращаем число обращений к пользовательскому источнику, включая асинхронный. */
export const AUTO_SIZE_SOURCE_BATCH_ROWS = 1024;
/** Небольшие колонки выгоднее измерять сразу. */
export const AUTO_SIZE_BATCH_THRESHOLD = 1024;

// Источник может проигнорировать сигнал. Повторный запрос не должен ждать его ответа.
export async function resolveAutoSizeCells(thunk: () => Promise<CellArray>, signal: AbortSignal): Promise<CellArray> {
    if (signal.aborted) return [];
    let onAbort: (() => void) | undefined;
    const canceled = new Promise<CellArray>(resolve => {
        onAbort = () => resolve([]);
        signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
        return await Promise.race([thunk(), canceled]);
    } finally {
        if (onAbort !== undefined) signal.removeEventListener("abort", onAbort);
    }
}

/**
 * Измеряет всю колонку с ограниченной памятью, уступая поток браузеру между
 * порциями. Достижение верхней границы делает дальнейшее измерение излишним.
 */
export async function measureColumnInBatches(
    ctx: CanvasRenderingContext2D,
    theme: FullTheme,
    column: GridColumn,
    rows: number,
    minColumnWidth: number,
    maxColumnWidth: number,
    getCellRenderer: GetCellRendererCallback,
    getCells: (start: number, count: number, signal: AbortSignal) => CellArray | (() => Promise<CellArray>),
    signal: AbortSignal,
    batchRows = AUTO_SIZE_BATCH_ROWS
): Promise<SizedGridColumn | undefined> {
    let measured = measureColumn(ctx, theme, column, 0, [], minColumnWidth, maxColumnWidth, false, getCellRenderer);
    const maxWidth = Math.max(
        Math.ceil(column.minWidth ?? minColumnWidth),
        Math.floor(Math.min(column.maxAutoWidth ?? maxColumnWidth, column.maxWidth ?? Number.POSITIVE_INFINITY))
    );

    let sliceStarted = performance.now();
    let batchesInSlice = 0;
    for (let start = 0; start < rows && measured.width < maxWidth; start += batchRows) {
        if (signal.aborted) return undefined;
        const cellsOrThunk = getCells(start, Math.min(batchRows, rows - start), signal);
        const cells = typeof cellsOrThunk === "function" ? await resolveAutoSizeCells(cellsOrThunk, signal) : cellsOrThunk;
        if (signal.aborted) return undefined;
        const batch = measureColumn(
            ctx,
            theme,
            column,
            0,
            cells,
            minColumnWidth,
            maxColumnWidth,
            false,
            getCellRenderer
        );
        if (batch.width > measured.width) measured = batch;
        batchesInSlice++;
        if (
            start + batchRows < rows &&
            measured.width < maxWidth &&
            (performance.now() - sliceStarted >= 8 || batchesInSlice >= 64)
        ) {
            await new Promise<void>(resolve => setTimeout(resolve, 0));
            sliceStarted = performance.now();
            batchesInSlice = 0;
        }
    }
    return signal.aborted ? undefined : measured;
}

/** @category Hooks */
export function useColumnSizer(
    columns: readonly GridColumn[],
    rows: number,
    getCellsForSelection: DataGridSearchProps["getCellsForSelection"],
    clientWidth: number,
    minColumnWidth: number,
    maxColumnWidth: number,
    theme: FullTheme,
    getCellRenderer: GetCellRendererCallback,
    abortController: AbortController
): {
    readonly sizedColumns: readonly InnerGridColumn[];
    readonly nonGrowWidth: number;
    readonly columnSignature: string;
} {
    const rowsRef = React.useRef(rows);
    const getCellsForSelectionRef = React.useRef(getCellsForSelection);
    const themeRef = React.useRef(theme);
    rowsRef.current = rows;
    getCellsForSelectionRef.current = getCellsForSelection;
    themeRef.current = theme;

    // ═══════════════════════════════════════════════════════════════════
    // "Grow Once" — grow-распределение работает только при первом рендере.
    //
    // Зачем: grow пересчитывается на каждом рендере (useMemo). При ресайзе
    // колонки это вызывает "пружинящий" эффект — grow возвращает место обратно,
    // блокируя сжатие. Решение: grow отрабатывает один раз, результат
    // запекается, дальше таблица ведёт себя как будто grow нет.
    //
    // growAppliedRef — флаг "grow уже отработал", предотвращает повторный вход
    //                  в блок grow-распределения.
    // bakedWidthsRef — словарь id→width с запечёнными ширинами после grow.
    //                  Используется в getRaw() для колонок без явного width
    //                  на последующих рендерах (вместо auto-sizing).
    // columnsSignatureRef — "подпись" текущего набора колонок (id через запятую).
    //                  При изменении (добавление/удаление колонок) сбрасывает
    //                  growApplied и baked — grow отработает заново.
    //
    // Связь с DnD (data-grid-dnd.tsx, offsetColumnSize):
    //   При ресайзе DnD вычисляет: newSize = dragWidth - column.growOffset
    //   Если growOffset > 0, newSize будет меньше визуальной ширины колонки,
    //   что вызывает скачок. Поэтому после запекания мы обнуляем growOffset
    //   у всех колонок — width уже содержит полную ширину, вычитать нечего.
    // ═══════════════════════════════════════════════════════════════════
    const growAppliedRef = React.useRef(false);
    const bakedWidthsRef = React.useRef<Record<string, number>>({});
    // Сброс "Grow Once" при структурном изменении колонок (добавление/удаление).
    // Сравниваем по набору id. Ресайз колонки (изменение width) не сбрасывает,
    // т.к. id остаются прежними.
    const columnsSignatureRef = React.useRef<string>("");
    const signature = React.useMemo(() => JSON.stringify(columns.map(c => c.id ?? c.title)), [columns]);
    if (signature !== columnsSignatureRef.current) {
        columnsSignatureRef.current = signature;
        growAppliedRef.current = false;
        bakedWidthsRef.current = {};
    }

    const [canvas, ctx] = React.useMemo(() => {
        if (typeof window === "undefined") return [null, null];
        const offscreen = document.createElement("canvas");
        offscreen.style["display"] = "none";
        offscreen.style["opacity"] = "0";
        offscreen.style["position"] = "fixed";
        return [offscreen, offscreen.getContext("2d", { alpha: false })];
    }, []);

    React.useLayoutEffect(() => {
        if (canvas) document.documentElement.append(canvas);
        return () => {
            canvas?.remove();
        };
    }, [canvas]);

    const memoMap = React.useRef<Record<string, number>>({});

    const lastColumns = React.useRef<typeof columns | undefined>(undefined);
    const [selectedData, setSelectionData] = React.useState<CellArray | undefined>();

    React.useLayoutEffect(() => {
        const getCells = getCellsForSelectionRef.current;
        if (getCells === undefined || columns.every(isSizedGridColumn)) return;
        let computeRows = Math.max(1, 10 - Math.floor(columns.length / 10_000));
        let tailRows = 0;
        if (computeRows < rowsRef.current && computeRows > 1) {
            computeRows--;
            tailRows = 1;
        }

        const computeArea = {
            x: 0,
            y: 0,
            width: columns.length,
            height: Math.min(rowsRef.current, computeRows),
        };

        const tailComputeArea = {
            x: 0,
            y: rowsRef.current - 1,
            width: columns.length,
            height: 1,
        };
        const fn = async () => {
            const getResult = getCells(computeArea, abortController.signal);
            const tailGetResult = tailRows > 0 ? getCells(tailComputeArea, abortController.signal) : undefined;
            let toSet: CellArray;
            // eslint-disable-next-line unicorn/prefer-ternary
            if (typeof getResult === "object") {
                toSet = getResult;
            } else {
                toSet = await resolveCellsThunk(getResult);
            }
            if (tailGetResult !== undefined) {
                // eslint-disable-next-line unicorn/prefer-ternary
                if (typeof tailGetResult === "object") {
                    toSet = [...toSet, ...tailGetResult];
                } else {
                    toSet = [...toSet, ...(await resolveCellsThunk(tailGetResult))];
                }
            }
            lastColumns.current = columns;
            setSelectionData(toSet);
        };
        void fn();
    }, [abortController.signal, columns]);

    return React.useMemo(() => {
        const getRaw = () => {
            if (columns.every(isSizedGridColumn)) {
                // Сохраняем ссылочное равенство, если clamp ничего не изменил
                const clamped = columns.map(clampSizedColumn);
                const changed = clamped.some((c, i) => c !== columns[i]);
                return changed ? clamped : columns;
            }

            if (ctx === null) {
                return columns.map(c => {
                    if (isSizedGridColumn(c)) return clampSizedColumn(c);

                    return {
                        ...c,
                        width: defaultSize,
                    };
                });
            }

            ctx.font = themeRef.current.baseFontFull;

            return columns.map((c, colIndex) => {
                if (isSizedGridColumn(c)) return clampSizedColumn(c);

                // Grow Once: если grow уже отработал — берём запечённую ширину.
                // growOffset: 0 критичен — без него offsetColumnSize в DnD
                // вычтет старый growOffset из drag-позиции и колонка "прыгнет".
                // Пример: baked=400, growOffset был 320 → DnD: 395-320=75 → скачок.
                // С growOffset=0: 395-0=395 → корректный ресайз.
                if (growAppliedRef.current && c.id !== undefined && bakedWidthsRef.current[c.id] !== undefined) {
                    return {
                        ...c,
                        width: bakedWidthsRef.current[c.id],
                        growOffset: 0,
                    };
                }

                if (memoMap.current[c.id] !== undefined) {
                    return {
                        ...c,
                        width: memoMap.current[c.id],
                    };
                }

                if (selectedData === undefined || lastColumns.current !== columns || c.id === undefined) {
                    return {
                        ...c,
                        width: defaultSize,
                    };
                }

                const r = measureColumn(
                    ctx,
                    theme,
                    c,
                    colIndex,
                    selectedData,
                    minColumnWidth,
                    maxColumnWidth,
                    true,
                    getCellRenderer
                );
                memoMap.current[c.id] = r.width;
                return r;
            });
        };

        let result: readonly InnerGridColumn[] = getRaw();
        let totalWidth = 0;
        let totalGrow = 0;
        const distribute: number[] = [];
        for (const [i, c] of result.entries()) {
            totalWidth += c.width;
            if (c.grow !== undefined && c.grow > 0) {
                totalGrow += c.grow;
                distribute.push(i);
            }
        }
        
        // ═══════════════════════════════════════════════════════════════
        // Grow-распределение (итеративное, с потолками).
        // Входим ТОЛЬКО если:
        //   1. growAppliedRef = false (grow ещё не отработал — "Grow Once")
        //   2. totalWidth < clientWidth (есть свободное место)
        //   3. distribute.length > 0 (есть колонки с grow > 0)
        //
        // После первого распределения:
        //   - запекаем финальные ширины в bakedWidthsRef
        //   - обнуляем growOffset у всех колонок (см. комментарий выше про DnD)
        //   - ставим growAppliedRef = true → блок больше не выполняется
        //
        // На последующих рендерах getRaw() возвращает baked-ширины для
        // grow-колонок, totalWidth ≈ clientWidth, и даже без флага мы бы
        // не зашли сюда (мало remaining). Флаг — дополнительная гарантия.
        // ═══════════════════════════════════════════════════════════════
        if (!growAppliedRef.current && totalWidth < clientWidth && distribute.length > 0) {
            const writeable = [...result];
            let remaining = clientWidth - totalWidth;
            let activeIndices = [...distribute];
            let activeGrow = totalGrow;

            while (remaining > 0 && activeIndices.length > 0) {
                const nextActive: number[] = [];
                let nextGrow = 0;
                let distributed = 0;

                for (let di = 0; di < activeIndices.length; di++) {
                    const i = activeIndices[di];
                    const col = writeable[i];
                    const weighted = (col.grow ?? 0) / activeGrow;
                    const raw = di === activeIndices.length - 1
                        ? remaining - distributed
                        : Math.min(remaining - distributed, Math.floor(remaining * weighted));

                    const baseWidth = result[i].width;
                    const currentGrowOffset = (col.growOffset ?? 0);
                    const currentWidth = baseWidth + currentGrowOffset;

                    const growCap = col.maxAutoWidth ?? maxColumnWidth;
                    const hardCap = col.maxWidth;
                    let cap = growCap;
                    if (hardCap !== undefined) cap = Math.min(cap, hardCap);

                    const maxGrow = Math.max(0, cap - currentWidth);
                    const toAdd = Math.min(raw, maxGrow);

                    if (toAdd > 0) {
                        writeable[i] = {
                            ...col,
                            growOffset: currentGrowOffset + toAdd,
                            width: currentWidth + toAdd,
                        };
                    }

                    distributed += toAdd;

                    if (toAdd < raw && maxGrow <= 0) {
                        // capped — not participating in next round
                    } else if (toAdd < raw) {
                        // partially capped
                    } else {
                        nextActive.push(i);
                        nextGrow += col.grow ?? 0;
                    }
                }

                remaining -= distributed;
                if (distributed === 0) break;
                activeIndices = nextActive;
                activeGrow = nextGrow;
            }
            // Запекаем: сохраняем финальные ширины и обнуляем growOffset.
            //
            // growOffset обнуляется потому что ширина уже "полная" (base + grow).
            // Если оставить growOffset, то offsetColumnSize в DnD (data-grid-dnd.tsx:88)
            // вычтет его при ресайзе:
            //   offsetColumnSize = clamp(dragWidth - growOffset, min, max)
            // Это даст заниженную ширину → визуальный скачок колонки.
            //
            // С growOffset=0 формула становится: clamp(dragWidth, min, max) — корректно.
            const baked: Record<string, number> = {};
            const finalized = writeable.map(c => {
                if (c.id !== undefined) baked[c.id] = c.width;
                return c.growOffset !== undefined ? { ...c, growOffset: 0 } : c;
            });
            result = finalized;
            growAppliedRef.current = true;
            bakedWidthsRef.current = baked;
        }
        return {
            sizedColumns: result,
            nonGrowWidth: totalWidth,
            columnSignature: signature,
        };
    }, [clientWidth, columns, ctx, selectedData, theme, minColumnWidth, maxColumnWidth, getCellRenderer, signature]);
}
