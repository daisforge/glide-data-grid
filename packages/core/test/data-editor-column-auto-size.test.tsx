import * as React from "react";
import { flushSync } from "react-dom";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CompactSelection, GridCellKind, type DataEditorRef, type GridCell } from "../src/index.js";
import { getDataEditorTheme, mergeAndRealizeTheme } from "../src/common/styles.js";
import { AUTO_SIZE_BATCH_ROWS, AUTO_SIZE_SOURCE_BATCH_ROWS, measureColumnInBatches } from "../src/data-editor/use-column-sizer.js";
import { EventedDataEditor, basicProps, prep, Context, standardBeforeEach, standardAfterEach } from "./test-utils.js";

const ROW_COUNT = 1000;
const GRID_CANVAS = "data-grid-canvas";
const OFFSCREEN_LONG_TEXT = "длинное значение за пределами видимой области ".repeat(5);

const clickAt = (canvas: HTMLElement, x: number) => {
    fireEvent.pointerDown(canvas, { clientX: x, clientY: 16 });
    fireEvent.pointerUp(canvas, { clientX: x, clientY: 16 });
    fireEvent.click(canvas, { clientX: x, clientY: 16 });
};


function createPendingCells() {
    const finish: Array<() => void> = [];
    const pending = () =>
        new Promise<readonly (readonly [])[]>(resolve => {
            finish.push(() => resolve([]));
        });
    const getCellsForSelection = vi.fn((_range: { x: number }, _signal: AbortSignal) => pending);
    return { getCellsForSelection, finish };
}

function renderAndDoubleClick(scope?: "visible" | "all", scrollOffsetY = 0, rowCount = ROW_COUNT) {
    const getCellsForSelection = vi.fn((range: { x: number; y: number; width: number; height: number }) =>
        Array.from({ length: range.height }, (_, rowOffset) => {
            const value = range.y + rowOffset === rowCount - 1 ? OFFSCREEN_LONG_TEXT : "значение";
            return [
                {
                    kind: GridCellKind.Text as const,
                    allowOverlay: false,
                    data: value,
                    displayData: value,
                },
            ];
        })
    );
    const onColumnResize = vi.fn();
    const onVisibleRegionChanged = vi.fn();

    vi.useFakeTimers();
    render(
        <EventedDataEditor
            {...basicProps}
            rows={rowCount}
            scrollOffsetY={scrollOffsetY}
            getCellsForSelection={getCellsForSelection}
            onColumnResize={onColumnResize}
            onVisibleRegionChanged={onVisibleRegionChanged}
            autoSizeColumnScope={scope}
        />,
        { wrapper: Context }
    );
    prep(false);

    const canvas = screen.getByTestId(GRID_CANVAS);
    clickAt(canvas, 150);
    clickAt(canvas, 150);

    return { getCellsForSelection, onColumnResize, onVisibleRegionChanged };
}

describe("data-editor: autoSizeColumnScope", () => {
    vi.mock("../src/common/resize-detector", () => ({
        useResizeDetector: () => ({ ref: undefined, width: 1000, height: 1000 }),
    }));

    beforeEach(standardBeforeEach);
    afterEach(standardAfterEach);

    test.each([
        [undefined, false], [undefined, true],
        ["visible", false], ["all", false], ["visible", true], ["all", true],
        ["visible", "overlay"], ["all", "overlay"],
        ["visible", "empty"], ["all", "outside"],
    ] as const)("%s, выделение=%s: массовый автоподбор включается только явно", async (scope, selectionKind) => {
        vi.useFakeTimers();
        const onColumnResize = vi.fn();
        render(
            <EventedDataEditor
                {...basicProps}
                rows={3}
                autoSizeColumnSelection={selectionKind === "overlay" ? [0, 2]
                    : selectionKind === "empty" ? [] : selectionKind === "outside" ? [1, 2] : undefined}
                gridSelection={typeof selectionKind === "string" ? {
                    columns: CompactSelection.empty(), rows: CompactSelection.empty(),
                } : selectionKind ? {
                    columns: CompactSelection.empty(),
                    rows: CompactSelection.empty(),
                    current: {
                        cell: [0, 0],
                        range: { x: 0, y: 0, width: 2, height: 3 },
                        rangeStack: [],
                    },
                } : { columns: CompactSelection.fromArray([0, 2]), rows: CompactSelection.empty() }}
                autoSizeColumnScope={scope}
                getCellsForSelection={range => {
                    const text = range.x === 0 ? "x" : OFFSCREEN_LONG_TEXT;
                    return [[{ kind: GridCellKind.Text, allowOverlay: false, data: text, displayData: text }]];
                }}
                onColumnResize={onColumnResize}
            />,
            { wrapper: Context }
        );
        prep(false);
        const canvas = screen.getByTestId(GRID_CANVAS);
        await act(async () => {
            clickAt(canvas, 150);
            clickAt(canvas, 150);
        });
        expect(onColumnResize.mock.calls.map(call => call[2])).toEqual(selectionKind === "overlay" ? [0, 2] : [0]);
        if (selectionKind === "overlay") {
            expect(onColumnResize.mock.calls[0][1]).toBeLessThan(onColumnResize.mock.calls[1][1]);
        }
    });

    test.each([0, 1])("оба двойных клика меняют ширины при первом завершении колонки %s", async first => {
        const finish: Array<() => void> = [];
        const getCellsForSelection = vi.fn((range: { x: number }) => () =>
            new Promise<GridCell[][]>(resolve => {
                const text = `Длинный текст колонки ${range.x} `.repeat(3);
                finish.push(() => resolve([[{ kind: GridCellKind.Text, allowOverlay: false, data: text, displayData: text }]]));
            })
        );
        const onResize = vi.fn();
        let actualWidths = [150, 160];
        function Editor() {
            const [widths, setWidths] = React.useState([150, 160]);
            actualWidths = widths;
            const getCellContent = React.useCallback(() => {
                const text = `Ширина ${widths[0]}`;
                return { kind: GridCellKind.Text as const, allowOverlay: false, data: text, displayData: text };
            }, [widths]);
            return (
                <EventedDataEditor
                    {...basicProps}
                    rows={100}
                    columns={basicProps.columns.map((column, i) => ({ ...column, width: widths[i] ?? 150 }))}
                    getCellContent={getCellContent}
                    getCellsForSelection={getCellsForSelection}
                    autoSizeColumnScope="all"
                    onColumnResize={(_, width, index) => {
                        onResize(index, width);
                        flushSync(() => setWidths(previous => previous.map((value, i) => (i === index ? width : value))));
                    }}
                />
            );
        }
        vi.useFakeTimers();
        render(<Editor />, { wrapper: Context });
        prep(false);
        const canvas = screen.getByTestId(GRID_CANVAS);
        clickAt(canvas, 150);
        clickAt(canvas, 150);
        act(() => {
            vi.advanceTimersByTime(600);
        });
        clickAt(canvas, 310);
        clickAt(canvas, 310);
        expect(getCellsForSelection.mock.calls.map(([range]) => range.x)).toEqual([0, 1]);
        await act(async () => finish[first]?.());
        await act(async () => finish[1 - first]?.());
        expect(getCellsForSelection).toHaveBeenCalledTimes(2);
        expect(onResize.mock.calls.map(([index]) => index)).toEqual([first, 1 - first]);
        expect(onResize.mock.calls.every(([, width]) => width > 0)).toBe(true);
        for (const [index, width] of onResize.mock.calls) expect(actualWidths[index]).toBe(width);
        expect(actualWidths[0]).not.toBe(150);
        expect(actualWidths[1]).not.toBe(160);
    });

    test("по умолчанию запрашивает строки видимой области", () => {
        const { getCellsForSelection, onColumnResize, onVisibleRegionChanged } = renderAndDoubleClick(undefined, 3200);
        const range = getCellsForSelection.mock.calls.at(-1)?.[0];
        const visibleRegion = onVisibleRegionChanged.mock.calls.at(-1)?.[0];

        if (range === undefined) {
            throw new Error("Glide не запросил строки для автоподбора");
        }

        expect(visibleRegion.y).toBeGreaterThan(0);
        expect(range).toEqual({
            x: 0,
            y: visibleRegion.y,
            width: 1,
            height: Math.min(visibleRegion.height, ROW_COUNT - visibleRegion.y),
        });
        expect(range.y + range.height).toBeLessThan(ROW_COUNT);
        expect(onColumnResize).toHaveBeenCalled();
    });

    test.each(["getCellContent", "theme", "rows"])("visible: изменение %s не отменяет автоподбор", async change => {
        const { getCellsForSelection, finish } = createPendingCells();
        const onColumnResize = vi.fn();
        const props = { ...basicProps, rows: 100, getCellsForSelection, onColumnResize };
        vi.useFakeTimers();
        const editor = (updated: boolean) => (
            <EventedDataEditor
                {...props}
                getCellContent={change === "getCellContent" ? item => basicProps.getCellContent(item) : basicProps.getCellContent}
                theme={change === "theme" ? {} : undefined}
                rows={updated && change === "rows" ? 200 : 100}
            />
        );
        const { rerender } = render(editor(false), { wrapper: Context });
        prep(false);
        const canvas = screen.getByTestId(GRID_CANVAS);
        clickAt(canvas, 150);
        clickAt(canvas, 150);
        rerender(editor(true));
        expect(getCellsForSelection.mock.calls[0][1].aborted).toBe(false);
        await act(async () => finish[0]());
        expect(onColumnResize).toHaveBeenCalledTimes(1);
    });

    test.each(["visible", "all"] as const)("%s: передаёт в onColumnResize исходный объект колонки", async scope => {
        vi.useFakeTimers();
        const column = { id: "a", title: "A", width: 150, minWidth: 200 };
        const onColumnResize = vi.fn();
        const ref = React.createRef<DataEditorRef>();
        render(
            <EventedDataEditor {...basicProps} ref={ref} columns={[column]} rows={100}
                autoSizeColumnScope={scope} onColumnResize={onColumnResize} />,
            { wrapper: Context }
        );
        prep(false);
        await act(async () => ref.current?.remeasureColumns(CompactSelection.fromSingleSelection(0)));
        expect(onColumnResize).toHaveBeenCalledTimes(1);
        expect(onColumnResize.mock.calls[0][0]).toBe(column);
        expect(onColumnResize.mock.calls[0][2]).toBe(0);
    });

    test("visible: применяет результат по индексу без row marker после его включения", async () => {
        const pending = createPendingCells();
        const onColumnResize = vi.fn();
        const props = { ...basicProps, rows: 100, getCellsForSelection: pending.getCellsForSelection, onColumnResize };
        vi.useFakeTimers();
        const { rerender } = render(
            <EventedDataEditor {...props} rowMarkers="none" />,
            { wrapper: Context }
        );
        prep(false);
        const canvas = screen.getByTestId(GRID_CANVAS);
        clickAt(canvas, 150);
        clickAt(canvas, 150);
        rerender(<EventedDataEditor {...props} rowMarkers="number" />);
        await act(async () => pending.finish[0]());
        expect(onColumnResize).toHaveBeenCalledWith(expect.anything(), expect.any(Number), 0, expect.any(Number));
        expect(onColumnResize.mock.calls[0][0]).toBe(props.columns[0]);
    });

    test("all: двойной клик пересчитывает большую колонку при смене источника и догрузке строк", async () => {
        vi.useFakeTimers();
        const onColumnResize = vi.fn();
        let lastRead = -1;
        const read = (lastRow: number) => ([, row]: readonly [number, number]): GridCell => {
            lastRead = Math.max(lastRead, row);
            const text = row === lastRow ? OFFSCREEN_LONG_TEXT : "x";
            return { kind: GridCellKind.Text, allowOverlay: false, data: text, displayData: text };
        };
        const initial = read(-1);
        const updated = read(500_000);
        const editor = (rows: number, getCellContent: typeof initial) => (
            <EventedDataEditor {...basicProps} rows={rows} getCellContent={getCellContent}
                getCellsForSelection={true} autoSizeColumnScope="all" onColumnResize={onColumnResize} />
        );
        const { rerender } = render(editor(500_000, initial), { wrapper: Context });
        prep(false);
        const canvas = screen.getByTestId(GRID_CANVAS);
        clickAt(canvas, 150);
        clickAt(canvas, 150);
        expect(onColumnResize).not.toHaveBeenCalled();
        lastRead = -1;
        rerender(editor(500_000, updated));
        await act(async () => { await vi.advanceTimersToNextTimerAsync(); });
        expect(lastRead).toBeGreaterThanOrEqual(AUTO_SIZE_BATCH_ROWS);
        rerender(editor(500_001, updated));
        await act(async () => { await vi.runAllTimersAsync(); });
        expect(lastRead).toBe(500_000);
        expect(onColumnResize).toHaveBeenCalledTimes(1);
        expect(onColumnResize.mock.lastCall?.[1]).toBeGreaterThan(200);
    }, 20_000);

    test("all: асинхронный источник получает 98 последовательных запросов на 100 000 строк", async () => {
        const ref = React.createRef<DataEditorRef>();
        const onColumnResize = vi.fn();
        const getCellsForSelection = vi.fn((range: { y: number; height: number }) => async () => {
            const text = range.y + range.height === 100_000 ? OFFSCREEN_LONG_TEXT : "x";
            return [[{ kind: GridCellKind.Text as const, allowOverlay: false, data: text, displayData: text }]];
        });
        vi.useFakeTimers();
        render(
            <EventedDataEditor
                {...basicProps}
                ref={ref}
                rows={100_000}
                getCellsForSelection={getCellsForSelection}
                autoSizeColumnScope="all"
                onColumnResize={onColumnResize}
            />,
            { wrapper: Context }
        );
        prep(false);
        await act(async () => {
            ref.current?.remeasureColumns(CompactSelection.fromSingleSelection(0));
            await vi.runAllTimersAsync();
        });
        expect(getCellsForSelection).toHaveBeenCalledTimes(98);
        expect(getCellsForSelection.mock.lastCall?.[0]).toMatchObject({ y: 99_328, height: 672 });
        expect(onColumnResize.mock.lastCall?.[1]).toBeGreaterThan(200);
    });

    test("в режиме all запрашивает весь столбец", () => {
        const { getCellsForSelection, onColumnResize } = renderAndDoubleClick("all");

        expect(getCellsForSelection.mock.calls.at(-1)?.[0]).toEqual({
            x: 0,
            y: 0,
            width: 1,
            height: ROW_COUNT,
        });
        const resizedWidth = onColumnResize.mock.lastCall?.[1];
        expect(resizedWidth).toBeGreaterThan(200);
    });

    test("измеряет большой столбец порциями и учитывает последнюю строку", async () => {
        const { getCellsForSelection, onColumnResize } = renderAndDoubleClick("all", 0, AUTO_SIZE_SOURCE_BATCH_ROWS * 2 + 1);
        // Длинное значение находится в последней порции.
        await act(async () => {
            await vi.runAllTimersAsync();
        });
        expect(getCellsForSelection.mock.calls.map(([range]) => [range.y, range.height])).toEqual([
            [0, AUTO_SIZE_SOURCE_BATCH_ROWS],
            [AUTO_SIZE_SOURCE_BATCH_ROWS, AUTO_SIZE_SOURCE_BATCH_ROWS],
            [AUTO_SIZE_SOURCE_BATCH_ROWS * 2, 1],
        ]);
        expect(onColumnResize.mock.lastCall?.[1]).toBeGreaterThan(200);
    });

    test("remeasureColumns измеряет большие колонки последовательно", async () => {
        vi.useFakeTimers();
        const ref = React.createRef<DataEditorRef>();
        const getCellsForSelection = vi.fn((range: { x: number; height: number }) =>
            Array.from({ length: range.height }, () => [
                {
                    kind: GridCellKind.Text as const,
                    allowOverlay: false,
                    data: "x",
                    displayData: "x",
                },
            ])
        );
        const onColumnResize = vi.fn();
        render(
            <EventedDataEditor
                {...basicProps}
                ref={ref}
                rows={AUTO_SIZE_SOURCE_BATCH_ROWS * 2 + 1}
                autoSizeColumnScope="all"
                getCellsForSelection={getCellsForSelection}
                onColumnResize={onColumnResize}
            />,
            { wrapper: Context }
        );
        prep(false);
        act(() => ref.current?.remeasureColumns(CompactSelection.fromArray([0, 1])));
        await act(async () => {
            await vi.runAllTimersAsync();
        });
        const columns = getCellsForSelection.mock.calls.map(([range]) => range.x);
        expect(columns).toEqual([0, 0, 0, 1, 1, 1]);
        expect(onColumnResize).toHaveBeenCalledTimes(2);
    });

    test("повторный автоподбор не даёт старому ответу перезаписать новую ширину", async () => {
        const ref = React.createRef<DataEditorRef>();
        const { getCellsForSelection, finish } = createPendingCells();
        const onColumnResize = vi.fn();
        render(
            <EventedDataEditor
                {...basicProps}
                ref={ref}
                rows={100}
                autoSizeColumnScope="all"
                getCellsForSelection={getCellsForSelection}
                onColumnResize={onColumnResize}
            />,
            { wrapper: Context }
        );
        prep(false);
        act(() => {
            ref.current?.remeasureColumns(CompactSelection.fromSingleSelection(0));
            ref.current?.remeasureColumns(CompactSelection.fromSingleSelection(0));
        });
        expect(getCellsForSelection.mock.calls[0][1].aborted).toBe(true);
        await act(async () => finish[1]());
        expect(onColumnResize).toHaveBeenCalledTimes(1);
        await act(async () => finish[0]());
        expect(onColumnResize).toHaveBeenCalledTimes(1);
    });

    test("не измеряет полученные ячейки, если запрос автоподбора уже прерван", async () => {
        const theme = mergeAndRealizeTheme(getDataEditorTheme());
        const ctx = {
            font: "",
            measureText: (text: string) => ({ width: text.length * 5 }),
        } as CanvasRenderingContext2D;
        const controller = new AbortController();
        const getCells = vi.fn(() => {
            controller.abort();
            return [];
        });
        const result = await measureColumnInBatches(
            ctx,
            theme,
            { id: "c", title: "C" },
            AUTO_SIZE_BATCH_ROWS * 2,
            0,
            1000,
            vi.fn(),
            getCells,
            controller.signal
        );
        expect(result).toBeUndefined();
        expect(getCells).toHaveBeenCalledTimes(1);
    });

    test("не запрашивает оставшиеся строки, если автоподбор прерван между порциями", async () => {
        vi.useRealTimers();
        const theme = mergeAndRealizeTheme(getDataEditorTheme());
        const ctx = {
            font: "",
            measureText: (text: string) => ({ width: text.length * 5 }),
        } as CanvasRenderingContext2D;
        const controller = new AbortController();
        const getCells = vi.fn(() => []);
        const pending = measureColumnInBatches(
            ctx,
            theme,
            { id: "c", title: "C" },
            AUTO_SIZE_BATCH_ROWS * 100,
            0,
            1000,
            vi.fn(),
            getCells,
            controller.signal
        );
        controller.abort();
        expect(await pending).toBeUndefined();
        expect(getCells.mock.calls.length).toBeLessThan(100);
    });

    test("останавливается при достижении максимальной ширины", async () => {
        const theme = mergeAndRealizeTheme(getDataEditorTheme());
        const ctx = {
            font: "",
            measureText: (text: string) => ({ width: text.length * 5 }),
        } as CanvasRenderingContext2D;
        const getCells = vi.fn(() => [
            [
                {
                    kind: GridCellKind.Text as const,
                    allowOverlay: false,
                    data: "x",
                    displayData: "x",
                },
            ],
        ]);
        const renderer = (() => ({ measure: () => 500 })) as unknown as Parameters<typeof measureColumnInBatches>[6];
        const result = await measureColumnInBatches(
            ctx,
            theme,
            { id: "c", title: "C", maxWidth: 100 },
            AUTO_SIZE_BATCH_ROWS * 2,
            0,
            1000,
            renderer,
            getCells,
            new AbortController().signal
        );
        expect(result?.width).toBe(100);
        expect(getCells).toHaveBeenCalledTimes(1);
    });

    test("после переключения с all на visible снова измеряет видимые строки", () => {
        const getCellsForSelection = vi.fn((range: { x: number; y: number; width: number; height: number }) =>
            Array.from({ length: range.height }, (_, rowOffset) => {
                const value = range.y + rowOffset === ROW_COUNT - 1 ? OFFSCREEN_LONG_TEXT : "значение";
                return [{ kind: GridCellKind.Text as const, allowOverlay: false, data: value, displayData: value }];
            })
        );
        const onColumnResize = vi.fn();
        const onVisibleRegionChanged = vi.fn();
        vi.useFakeTimers();
        const Editor = ({ scope }: { scope: "visible" | "all" }) => {
            const [width, setWidth] = React.useState(150);
            return (
                <EventedDataEditor
                    {...basicProps}
                    columns={[{ ...basicProps.columns[0], width }, ...basicProps.columns.slice(1)]}
                    rows={ROW_COUNT}
                    getCellsForSelection={getCellsForSelection}
                    onColumnResize={(column, size, index, sizeWithGrow) => {
                        onColumnResize(column, size, index, sizeWithGrow);
                        setWidth(size);
                    }}
                    onVisibleRegionChanged={onVisibleRegionChanged}
                    autoSizeColumnScope={scope}
                />
            );
        };
        const { rerender } = render(<Editor scope="visible" />, { wrapper: Context });
        prep(false);
        const canvas = screen.getByTestId(GRID_CANVAS);
        const doubleClick = (boundary: number) => {
            act(() => {
                vi.advanceTimersByTime(600);
            });
            clickAt(canvas, boundary);
            clickAt(canvas, boundary);
        };

        doubleClick(150);
        const visibleWidth = onColumnResize.mock.lastCall?.[1];
        rerender(<Editor scope="all" />);
        doubleClick(visibleWidth);
        const allWidth = onColumnResize.mock.lastCall?.[1];
        expect(allWidth).toBeGreaterThan(visibleWidth);
        rerender(<Editor scope="visible" />);
        const callsBefore = onColumnResize.mock.calls.length;
        doubleClick(allWidth);
        expect(onColumnResize).toHaveBeenCalledTimes(callsBefore + 1);
        expect(onColumnResize.mock.lastCall?.[1]).toBe(visibleWidth);
        expect(getCellsForSelection.mock.lastCall?.[0].height).toBeLessThan(ROW_COUNT);
    });
});
