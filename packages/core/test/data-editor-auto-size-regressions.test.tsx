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

    test("останавливает автоподбор при смене данных таблицы", async () => {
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
        rerender(<EventedDataEditor {...props} getCellContent={getCellContent} ref={ref} />);
        expect(getCellsForSelection.mock.calls[0]?.[1].aborted).toBe(true);
        const cells: GridCell[][] = [
            [{ kind: GridCellKind.Text, allowOverlay: false, data: "новое", displayData: "новое" }],
        ];
        await act(async () => pending[0]?.(cells));
        expect(onColumnResize).not.toHaveBeenCalled();
        expect(getCellsForSelection).toHaveBeenCalledTimes(1);
    });

    // Пока изменение данных и обновление ширины нельзя различить по props.
    test.fails(
        "отбрасывает результат автоподбора, если во время расчёта изменились данные и ширина другой колонки",
        async () => {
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

            const getCellContent = (): GridCell => ({
                kind: GridCellKind.Text,
                allowOverlay: false,
                data: "новые данные",
                displayData: "новые данные",
            });
            rerender(
                <EventedDataEditor
                    {...props}
                    ref={ref}
                    columns={basicProps.columns.map((column, index) =>
                        index === 1 ? { ...column, width: 222 } : column
                    )}
                    getCellContent={getCellContent}
                    getCellsForSelection={getShortCells}
                />
            );
            const oldCells: GridCell[][] = [
                [{ kind: GridCellKind.Text, allowOverlay: false, data: "старые данные", displayData: "старые данные" }],
            ];
            await act(async () => pending[0]?.(oldCells));
            expect(onColumnResize).not.toHaveBeenCalled();
            expect(getCellsForSelection.mock.calls[0]?.[1].aborted).toBe(true);
        }
    );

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

    test("учитывает заголовок и иконки, соблюдая maxAutoWidth", () => {
        const theme = mergeAndRealizeTheme(getDataEditorTheme());
        const ctx = {
            font: "",
            measureText: (text: string) => ({ width: text.length * 10 }),
        } as unknown as CanvasRenderingContext2D;
        const longTitleText = "Очень длинный заголовок";
        const column = { id: "c", title: "Имя", autoSizeHeaderExtraWidth: 60, maxAutoWidth: 100 };
        const measured = measureColumn(ctx, theme, column, 0, [], 0, 1000, false, vi.fn());
        expect(measured.width).toBe(Math.min(100, 30 + 60 + theme.cellHorizontalPadding * 2));
        const shortCell: GridCell = { kind: GridCellKind.Text, allowOverlay: false, data: "x", displayData: "x" };
        const renderer = (() => ({ measure: () => 10 })) as unknown as Parameters<typeof measureColumn>[8];
        const uncapped = { ...column, maxAutoWidth: 1000 };
        expect(measureColumn(ctx, theme, uncapped, 0, [[shortCell]], 0, 1000, false, renderer).width).toBe(
            30 + 60 + theme.cellHorizontalPadding * 2
        );
        expect(
            measureColumn(
                ctx,
                theme,
                { ...uncapped, title: longTitleText, autoSizeHeaderExtraWidth: 0 },
                0,
                [[shortCell]],
                0,
                1000,
                false,
                renderer
            ).width
        ).toBe(longTitleText.length * 10 + theme.cellHorizontalPadding * 2);
        const longTitle = measureColumn(
            ctx,
            theme,
            { ...column, title: longTitleText },
            0,
            [],
            0,
            1000,
            false,
            vi.fn()
        );
        expect(longTitle.width).toBe(100);
    });
});
