import * as React from "react";
import { act, render, waitFor } from "@testing-library/react";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CompactSelection, GridCellKind, type DataEditorRef, type GridCell } from "../src/index.js";
import { getDataEditorTheme, mergeAndRealizeTheme } from "../src/common/styles.js";
import { measureColumn } from "../src/data-editor/use-column-sizer.js";
import { EventedDataEditor, basicProps, Context, prep, standardBeforeEach, standardAfterEach } from "./test-utils.js";

const createPendingCells = () => {
    const pending: Array<(cells: GridCell[][]) => void> = [];
    // Запрос должен сохранять свой resolve до завершения тестом.
    // eslint-disable-next-line unicorn/consistent-function-scoping
    const requestCells = (_range: unknown, _signal: AbortSignal) => () =>
        new Promise<GridCell[][]>(resolve => {
            pending.push(resolve);
        });
    const getCellsForSelection = vi.fn(requestCells);
    return { pending, getCellsForSelection };
};

const getShortCells = (range: { height: number }): GridCell[][] =>
    Array.from({ length: range.height }, () => [
        { kind: GridCellKind.Text, allowOverlay: false, data: "x", displayData: "x" },
    ]);

describe("автоподбор: дополнительные сценарии", () => {
    beforeEach(() => {
        standardBeforeEach();
        vi.useFakeTimers();
    });
    afterEach(standardAfterEach);

    test("автоподбор читает ячейки отдельно от обычной отрисовки", async () => {
        const ref = React.createRef<DataEditorRef>();
        const getCellContentForAutoSize = vi.fn((): GridCell => ({
            kind: GridCellKind.Text,
            allowOverlay: false,
            data: "Длинный текст",
            displayData: "Длинный текст",
        }));
        const getCellContent = vi.fn((): GridCell => ({
            kind: GridCellKind.Text,
            allowOverlay: false,
            data: "x",
            displayData: "x",
        }));
        const onColumnResize = vi.fn();
        render(
            <EventedDataEditor
                {...basicProps}
                ref={ref}
                rows={20}
                getCellContent={getCellContent}
                getCellContentForAutoSize={getCellContentForAutoSize}
                getCellsForSelection={true}
                autoSizeColumnScope="all"
                onColumnResize={onColumnResize}
            />,
            { wrapper: Context }
        );
        prep(false);
        getCellContent.mockClear();
        await act(async () => ref.current?.remeasureColumns(CompactSelection.fromArray([0])));
        expect(getCellContentForAutoSize).toHaveBeenCalledTimes(20);
        expect(getCellContent).not.toHaveBeenCalled();
        expect(onColumnResize).toHaveBeenCalledTimes(1);
    });

    test("пользовательский getCellsForSelection сохраняет приоритет при автоподборе", async () => {
        const ref = React.createRef<DataEditorRef>();
        const getCellContentForAutoSize = vi.fn((): GridCell => ({
            kind: GridCellKind.Text, allowOverlay: false, data: "x", displayData: "x",
        }));
        const getCellsForSelection = vi.fn(getShortCells);
        const onColumnResize = vi.fn();
        render(
            <EventedDataEditor
                {...basicProps}
                ref={ref}
                rows={20}
                getCellContentForAutoSize={getCellContentForAutoSize}
                getCellsForSelection={getCellsForSelection}
                autoSizeColumnScope="all"
                onColumnResize={onColumnResize}
            />,
            { wrapper: Context }
        );
        prep(false);
        await act(async () => ref.current?.remeasureColumns(CompactSelection.fromArray([0])));
        expect(getCellsForSelection).toHaveBeenCalled();
        expect(getCellContentForAutoSize).not.toHaveBeenCalled();
        expect(onColumnResize).toHaveBeenCalledTimes(1);
    });

    test("автоподбор большой колонки не запускает отрисовку и передаёт итоговую ширину", async () => {
        const ref = React.createRef<DataEditorRef>();
        const getCellContent = vi.fn((): GridCell => ({
            kind: GridCellKind.Text, allowOverlay: false, data: "x", displayData: "x",
        }));
        const getCellContentForAutoSize = vi.fn(([_, row]: readonly [number, number]): GridCell => {
            const text = row === 2047 ? "Длинное значение в последней строке" : "x";
            return { kind: GridCellKind.Text, allowOverlay: false, data: text, displayData: text };
        });
        const onColumnResize = vi.fn();
        render(
            <EventedDataEditor
                {...basicProps}
                ref={ref}
                rows={2048}
                getCellContent={getCellContent}
                getCellContentForAutoSize={getCellContentForAutoSize}
                getCellsForSelection={true}
                autoSizeColumnScope="all"
                onColumnResize={onColumnResize}
            />,
            { wrapper: Context }
        );
        prep(false);
        getCellContent.mockClear();
        vi.useRealTimers();
        act(() => ref.current?.remeasureColumns(CompactSelection.fromArray([0])));
        await waitFor(() => expect(onColumnResize).toHaveBeenCalledTimes(1));
        expect(getCellContent).not.toHaveBeenCalled();
        expect(getCellContentForAutoSize).toHaveBeenCalledWith([0, 2047]);
    });

    test.each([undefined, "visible", "all"] as const)(
        "remeasureColumns измеряет обе колонки в режиме %s",
        async scope => {
            const ref = React.createRef<DataEditorRef>();
            const getCellsForSelection = vi.fn((range: { height: number }) =>
                Array.from({ length: range.height }, () => [
                    { kind: GridCellKind.Text as const, allowOverlay: false, data: "x", displayData: "x" },
                ])
            );
            const onColumnResize = vi.fn();
            render(
                <EventedDataEditor
                    {...basicProps}
                    ref={ref}
                    rows={100}
                    autoSizeColumnScope={scope}
                    getCellsForSelection={getCellsForSelection}
                    onColumnResize={onColumnResize}
                />,
                { wrapper: Context }
            );
            prep(false);
            await act(async () => ref.current?.remeasureColumns(CompactSelection.fromArray([0, 1])));
            const ranges = getCellsForSelection.mock.calls.map(([range]) => range as { x: number; height: number });
            expect(ranges.map(range => range.x)).toEqual([0, 1]);
            for (const range of ranges) {
                if (scope === "all") expect(range.height).toBe(100);
                else expect(range.height).toBeLessThan(100);
            }
            expect(onColumnResize).toHaveBeenCalledTimes(2);
        }
    );

    test("visible: обе колонки измеряются при обновлении управляемых ширин и темы", async () => {
        const ref = React.createRef<DataEditorRef>();
        const { pending, getCellsForSelection } = createPendingCells();
        const onResize = vi.fn();
        function Editor() {
            const [columns, setColumns] = React.useState(basicProps.columns);
            return (
                <EventedDataEditor
                    {...basicProps}
                    ref={ref}
                    columns={columns}
                    theme={{}}
                    getCellsForSelection={getCellsForSelection}
                    onColumnResize={(_, width, index) => {
                        onResize(index);
                        flushSync(() => setColumns(previous => previous.map((c, i) => i === index ? { ...c, width } : c)));
                    }}
                />
            );
        }
        render(<Editor />, { wrapper: Context });
        prep(false);
        act(() => ref.current?.remeasureColumns(CompactSelection.fromArray([0, 1])));
        await act(async () => pending[0](getShortCells({ height: 1 })));
        await act(async () => pending[1](getShortCells({ height: 1 })));
        expect(onResize.mock.calls.map(([index]) => index)).toEqual([0, 1]);
    });

    test.each(["visible", "all"] as const)("%s: размонтирование отменяет автоподбор", async autoSizeColumnScope => {
        const ref = React.createRef<DataEditorRef>();
        const { pending, getCellsForSelection } = createPendingCells();
        const onColumnResize = vi.fn();
        const { unmount } = render(
            <EventedDataEditor {...basicProps} ref={ref} autoSizeColumnScope={autoSizeColumnScope}
                getCellsForSelection={getCellsForSelection} onColumnResize={onColumnResize} />,
            { wrapper: Context }
        );
        prep(false);
        act(() => ref.current?.remeasureColumns(CompactSelection.fromSingleSelection(0)));
        unmount();
        expect(getCellsForSelection.mock.calls[0][1].aborted).toBe(true);
        await act(async () => pending[0](getShortCells({ height: 1 })));
        expect(onColumnResize).not.toHaveBeenCalled();
    });

    test("remeasureColumns измеряет все колонки при обновлении управляемых ширин", async () => {
        const ref = React.createRef<DataEditorRef>();
        const onResize = vi.fn();
        function ControlledEditor() {
            const [widths, setWidths] = React.useState([150, 160]);
            const getCellContent = React.useCallback((): GridCell => {
                const text = `width ${widths[0]}`;
                return { kind: GridCellKind.Text, allowOverlay: false, data: text, displayData: text };
            }, [widths]);
            return (
                <EventedDataEditor
                    {...basicProps}
                    ref={ref}
                    rows={2048}
                    columns={basicProps.columns.map((column, index) => ({ ...column, width: widths[index] ?? 150 }))}
                    getCellContent={getCellContent}
                    getCellsForSelection={getShortCells}
                    autoSizeColumnScope="all"
                    onColumnResize={(_, width, index) => {
                        onResize(index);
                        flushSync(() =>
                            setWidths(previous => previous.map((value, i) => (i === index ? width : value)))
                        );
                    }}
                />
            );
        }

        render(<ControlledEditor />, { wrapper: Context });
        prep(false);
        vi.useRealTimers();
        act(() => ref.current?.remeasureColumns(CompactSelection.fromArray([0, 1])));
        await waitFor(() => expect(onResize.mock.calls.map(([index]) => index)).toEqual([0, 1]));
    });

    test("повторный пакет не пропускает колонки из предыдущего", async () => {
        const ref = React.createRef<DataEditorRef>();
        const { pending, getCellsForSelection } = createPendingCells();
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
        act(() => ref.current?.remeasureColumns(CompactSelection.fromArray([0, 1])));
        act(() => ref.current?.remeasureColumns(CompactSelection.fromSingleSelection(2)));
        const cells = getShortCells({ height: 100 });
        await act(async () => pending[1]?.(cells));
        await act(async () => pending[0]?.(cells));
        expect(getCellsForSelection.mock.calls.map(([range]) => (range as { x: number }).x)).toEqual([0, 2, 1]);
        await act(async () => pending[2]?.(cells));
        expect(onColumnResize.mock.calls.map(args => args[2])).toEqual([2, 0, 1]);
    });

    test("новый пакет заменяет только запросы совпадающих колонок", async () => {
        const ref = React.createRef<DataEditorRef>();
        const { pending, getCellsForSelection } = createPendingCells();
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
        act(() => ref.current?.remeasureColumns(CompactSelection.fromArray([0, 1])));
        act(() => ref.current?.remeasureColumns(CompactSelection.fromArray([1, 2])));
        const cells = getShortCells({ height: 100 });
        await act(async () => pending[0]?.(cells));
        expect(getCellsForSelection.mock.calls.map(([range]) => (range as { x: number }).x)).toEqual([0, 1]);
        await act(async () => pending[1]?.(cells));
        await act(async () => pending[2]?.(cells));
        expect(getCellsForSelection.mock.calls.map(([range]) => (range as { x: number }).x)).toEqual([0, 1, 2]);
        expect(onColumnResize.mock.calls.map(args => args[2])).toEqual([0, 1, 2]);
    });

    test("перезапускает автоподбор при смене данных таблицы", async () => {
        const ref = React.createRef<DataEditorRef>();
        const { pending, getCellsForSelection } = createPendingCells();
        const onColumnResize = vi.fn();
        const props = {
            ...basicProps,
            rows: 100,
            getCellsForSelection,
            onColumnResize,
            autoSizeColumnScope: "all" as const,
        };
        const { rerender } = render(<EventedDataEditor {...props} ref={ref} />, { wrapper: Context });
        prep(false);
        act(() => ref.current?.remeasureColumns(CompactSelection.fromArray([0, 1])));
        const getCellContent = (): GridCell => ({
            kind: GridCellKind.Text,
            allowOverlay: false,
            data: "новое",
            displayData: "новое",
        });
        rerender(<EventedDataEditor {...props} rows={101} getCellContent={getCellContent} ref={ref} />);
        expect(getCellsForSelection.mock.calls[0]?.[1].aborted).toBe(true);
        const cells: GridCell[][] = [
            [{ kind: GridCellKind.Text, allowOverlay: false, data: "новое", displayData: "новое" }],
        ];
        await act(async () => pending[0]?.(cells));
        expect(onColumnResize).not.toHaveBeenCalled();
        expect(getCellsForSelection).toHaveBeenCalledTimes(2);
    });

    test("при смене источника и ширины другой колонки применяется только новый результат", async () => {
        const ref = React.createRef<DataEditorRef>();
        const old = createPendingCells();
        const updated = createPendingCells();
        const onColumnResize = vi.fn();
        const props = { ...basicProps, ref, rows: 100, onColumnResize, autoSizeColumnScope: "all" as const };
        const { rerender } = render(
            <EventedDataEditor {...props} getCellsForSelection={old.getCellsForSelection} />,
            { wrapper: Context }
        );
        prep(false);
        act(() => ref.current?.remeasureColumns(CompactSelection.fromSingleSelection(0)));
        await act(async () => {
            rerender(
                <EventedDataEditor
                    {...props}
                    columns={basicProps.columns.map((column, index) =>
                        index === 1 ? { ...column, width: 222 } : column
                    )}
                    getCellsForSelection={updated.getCellsForSelection}
                />
            );
        });
        expect(old.getCellsForSelection.mock.calls[0][1].aborted).toBe(true);
        expect(updated.getCellsForSelection).toHaveBeenCalledTimes(1);
        expect(onColumnResize).not.toHaveBeenCalled();
        await act(async () => updated.pending[0](getShortCells({ height: 100 })));
        expect(onColumnResize).toHaveBeenCalledTimes(1);
        expect(onColumnResize.mock.calls[0][1]).toBeLessThan(150);
        await act(async () => old.pending[0]([[
            { kind: GridCellKind.Text, allowOverlay: false, data: "старые данные", displayData: "старые данные".repeat(20) },
        ]]));
        expect(onColumnResize).toHaveBeenCalledTimes(1);
    });

    test("при свёрнутой группе автоподбор использует те же индексы, что и отрисовка", () => {
        const ref = React.createRef<DataEditorRef>();
        const onColumnResize = vi.fn();
        const read = vi.fn(([, row]: readonly [number, number]): GridCell => {
            const text = row === 2 ? "Длинное значение".repeat(20) : "x";
            return { kind: GridCellKind.Text, allowOverlay: false, data: text, displayData: text };
        });
        render(
            <EventedDataEditor
                {...basicProps}
                ref={ref}
                rows={6}
                rowGrouping={{ height: 32, groups: [
                    { headerIndex: 0, isCollapsed: true }, { headerIndex: 4, isCollapsed: false },
                ] }}
                getCellContent={read}
                getCellContentForAutoSize={read}
                autoSizeColumnScope="all"
                onColumnResize={onColumnResize}
            />,
            { wrapper: Context }
        );
        prep(false);
        read.mockClear();
        act(() => ref.current?.remeasureColumns(CompactSelection.fromSingleSelection(0)));
        expect(read.mock.calls.map(([item]) => item)).toEqual([[0, 0], [0, 1], [0, 2]]);
        expect(onColumnResize.mock.lastCall?.[1]).toBeGreaterThan(200);
    });

    test("не применяет результат после перестановки колонок", async () => {
        const ref = React.createRef<DataEditorRef>();
        const { pending, getCellsForSelection } = createPendingCells();
        const onColumnResize = vi.fn();
        const props = {
            ...basicProps,
            rows: 100,
            getCellsForSelection,
            onColumnResize,
            autoSizeColumnScope: "all" as const,
        };
        const { rerender } = render(<EventedDataEditor {...props} ref={ref} />, { wrapper: Context });
        prep(false);
        act(() => ref.current?.remeasureColumns(CompactSelection.fromSingleSelection(0)));
        const signal = getCellsForSelection.mock.lastCall?.[1];
        rerender(<EventedDataEditor {...props} columns={[...basicProps.columns].reverse()} ref={ref} />);
        expect(signal?.aborted).toBe(true);
        await act(async () =>
            pending[0]?.([[{ kind: GridCellKind.Text, allowOverlay: false, data: "старое", displayData: "старое" }]])
        );
        expect(onColumnResize).not.toHaveBeenCalled();
    });

    test("повторный автоподбор отменяет предыдущий запрос той же колонки", async () => {
        const ref = React.createRef<DataEditorRef>();
        const { pending, getCellsForSelection } = createPendingCells();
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
        act(() => ref.current?.remeasureColumns(CompactSelection.fromSingleSelection(0)));
        act(() => ref.current?.remeasureColumns(CompactSelection.fromSingleSelection(0)));
        expect(getCellsForSelection.mock.calls[0]?.[1].aborted).toBe(true);
        const cells: GridCell[][] = [
            [{ kind: GridCellKind.Text, allowOverlay: false, data: "новое", displayData: "новое" }],
        ];
        await act(async () => pending[1]?.(cells));
        await act(async () => pending[0]?.(cells));
        expect(onColumnResize).toHaveBeenCalledTimes(1);
    });

    test("учитывает текст заголовка и ограничение maxAutoWidth", () => {
        const theme = mergeAndRealizeTheme(getDataEditorTheme());
        const ctx = {
            font: "",
            measureText: (text: string) => ({ width: text.length * 10 }),
        } as unknown as CanvasRenderingContext2D;
        const column = { id: "c", title: "Имя", maxAutoWidth: 100 };
        expect(measureColumn(ctx, theme, column, 0, [], 0, 1000, false, vi.fn()).width).toBe(
            Math.min(100, 30 + theme.cellHorizontalPadding * 2)
        );
        expect(
            measureColumn(ctx, theme, { ...column, title: "Очень длинный заголовок" }, 0, [], 0, 1000, false, vi.fn()).width
        ).toBe(100);
    });
});
