/* eslint-disable sonarjs/no-duplicate-string */
import * as React from "react";
import { act, render, fireEvent, screen } from "@testing-library/react";
import { CompactSelection, GridCellKind } from "../src/index.js";
import type { DataEditorRef } from "../src/data-editor/data-editor.js";
import { vi, expect, describe, test, beforeEach, afterEach } from "vitest";
import { EventedDataEditor, basicProps, prep, Context, standardBeforeEach, standardAfterEach } from "./test-utils.js";

describe("data-editor", () => {
    vi.mock("../src/common/resize-detector", () => {
        return {
            useResizeDetector: () => ({ ref: undefined, width: 1000, height: 1000 }),
        };
    });

    beforeEach(() => {
        standardBeforeEach();
    });

    afterEach(() => {
        standardAfterEach();
    });

    test("Resize Column", async () => {
        const spy = vi.fn();
        vi.useFakeTimers();
        render(<EventedDataEditor {...basicProps} onColumnMoved={spy} onColumnResize={spy} />, {
            wrapper: Context,
        });
        prep();
        const canvas = screen.getByTestId("data-grid-canvas");

        fireEvent.pointerDown(canvas, {
            clientX: 310, // Col B Right Edge
            clientY: 16, // Header
        });

        fireEvent.pointerMove(canvas, {
            clientX: 350,
            clientY: 16,
            buttons: 1,
        });

        fireEvent.pointerUp(canvas, {
            clientX: 350,
            clientY: 16,
        });

        fireEvent.click(canvas, {
            clientX: 350,
            clientY: 16,
        });

        expect(spy).toBeCalledWith({ icon: "headerCode", title: "B", width: 160 }, 200, 1, 200);
    });

    test("клик по границе и сразу перетаскивание не запускают автоподбор", async () => {
        const getCellsForSelection = vi.fn((r: { height: number }) =>
            Array.from({ length: r.height }, () => [
                { kind: GridCellKind.Text as const, allowOverlay: false, data: "x", displayData: "x" },
            ])
        );
        vi.useFakeTimers();
        render(
            <EventedDataEditor {...basicProps} rows={100} getCellsForSelection={getCellsForSelection} onColumnResize={vi.fn()} />,
            { wrapper: Context }
        );
        prep(false);
        const canvas = screen.getByTestId("data-grid-canvas");

        fireEvent.pointerDown(canvas, { clientX: 150, clientY: 16 });
        fireEvent.pointerUp(canvas, { clientX: 150, clientY: 16 });
        await act(async () => vi.advanceTimersByTime(100));
        fireEvent.pointerDown(canvas, { clientX: 150, clientY: 16 });
        fireEvent.pointerMove(canvas, { clientX: 190, clientY: 16, buttons: 1 });
        fireEvent.pointerMove(canvas, { clientX: 152, clientY: 16, buttons: 1 });
        await act(async () => fireEvent.pointerUp(canvas, { clientX: 152, clientY: 16 }));

        expect(getCellsForSelection).not.toHaveBeenCalled();
    });

    test("двойной клик по границе со смещением на 1 px запускает автоподбор", async () => {
        const getCellsForSelection = vi.fn((r: { height: number }) =>
            Array.from({ length: r.height }, () => [
                { kind: GridCellKind.Text as const, allowOverlay: false, data: "x", displayData: "x" },
            ])
        );
        vi.useFakeTimers();
        render(
            <EventedDataEditor {...basicProps} rows={100} getCellsForSelection={getCellsForSelection} onColumnResize={vi.fn()} />,
            { wrapper: Context }
        );
        prep(false);
        const canvas = screen.getByTestId("data-grid-canvas");
        getCellsForSelection.mockClear();
        const at = { clientX: 150, clientY: 16 };

        fireEvent.pointerDown(canvas, at);
        fireEvent.pointerUp(canvas, at);
        fireEvent.click(canvas, at);
        await act(async () => vi.advanceTimersByTime(200));
        fireEvent.pointerDown(canvas, at);
        fireEvent.pointerMove(canvas, { ...at, clientX: 151, buttons: 1 });
        fireEvent.pointerMove(canvas, { ...at, buttons: 1 });
        fireEvent.pointerUp(canvas, at);
        fireEvent.click(canvas, at);
        await act(async () => {});

        expect(getCellsForSelection).toHaveBeenCalledTimes(1);
    });

    test("Auto Resize Column", async () => {
        const spy = vi.fn();
        vi.useFakeTimers();
        render(<EventedDataEditor {...basicProps} onColumnResize={spy} />, {
            wrapper: Context,
        });
        prep();
        const canvas = screen.getByTestId("data-grid-canvas");

        fireEvent.pointerDown(canvas, {
            clientX: 310, // Col B Right Edge
            clientY: 16, // Header
        });

        fireEvent.pointerUp(canvas, {
            clientX: 310,
            clientY: 16,
        });

        fireEvent.pointerDown(canvas, {
            clientX: 310, // Col B Right Edge
            clientY: 16, // Header
        });

        fireEvent.pointerUp(canvas, {
            clientX: 310,
            clientY: 16,
        });

        fireEvent.click(canvas, {
            clientX: 310,
            clientY: 16,
        });

        expect(spy).toBeCalledWith({ icon: "headerCode", title: "B", width: 160 }, 50, 1, 50);
    });

    test("Auto Resize Column Ref", async () => {
        const spy = vi.fn();
        vi.useFakeTimers();
        const ref = React.createRef<DataEditorRef>();
        render(<EventedDataEditor {...basicProps} ref={ref} onColumnResize={spy} />, {
            wrapper: Context,
        });
        prep();

        ref.current?.remeasureColumns(CompactSelection.fromSingleSelection(1));

        expect(spy).toBeCalledWith({ icon: "headerCode", title: "B", width: 160 }, 50, 1, 50);
    });

    test("Resize Column End Called", async () => {
        const spy = vi.fn();
        vi.useFakeTimers();
        render(<EventedDataEditor {...basicProps} onColumnResize={vi.fn()} onColumnResizeEnd={spy} />, {
            wrapper: Context,
        });
        prep();
        const canvas = screen.getByTestId("data-grid-canvas");

        fireEvent.pointerDown(canvas, {
            clientX: 310, // Col B Right Edge
            clientY: 16, // Header
        });

        fireEvent.pointerMove(canvas, {
            clientX: 350,
            clientY: 16,
            buttons: 1,
        });

        fireEvent.pointerUp(canvas, {
            clientX: 350,
            clientY: 16,
        });

        fireEvent.click(canvas, {
            clientX: 350,
            clientY: 16,
        });

        expect(spy).toHaveBeenCalledTimes(1);
        expect(spy).toBeCalledWith({ icon: "headerCode", title: "B", width: 160 }, 200, 1, 200);
    });

    test("Resize column end called correct number of times", async () => {
        const spy = vi.fn();
        vi.useFakeTimers();
        render(
            <EventedDataEditor
                {...basicProps}
                onColumnResize={vi.fn()}
                onColumnResizeEnd={spy}
                gridSelection={{
                    columns: CompactSelection.fromSingleSelection(3),
                    rows: CompactSelection.empty(),
                }}
            />,
            {
                wrapper: Context,
            }
        );
        prep();
        const canvas = screen.getByTestId("data-grid-canvas");

        fireEvent.pointerDown(canvas, {
            clientX: 310, // Col B Right Edge
            clientY: 16, // Header
        });

        fireEvent.pointerMove(canvas, {
            clientX: 350,
            clientY: 16,
            buttons: 1,
        });

        fireEvent.pointerUp(canvas, {
            clientX: 350,
            clientY: 16,
        });

        fireEvent.click(canvas, {
            clientX: 350,
            clientY: 16,
        });

        expect(spy).toHaveBeenCalledTimes(1);
        expect(spy).toBeCalledWith({ icon: "headerCode", title: "B", width: 160 }, 200, 1, 200);
    });

    test("Resize Multiple Column", async () => {
        const spy = vi.fn();
        vi.useFakeTimers();
        render(
            <EventedDataEditor
                {...basicProps}
                gridSelection={{
                    columns: CompactSelection.fromSingleSelection([0, 5]),
                    rows: CompactSelection.empty(),
                    current: undefined,
                }}
                onColumnResize={spy}
            />,
            {
                wrapper: Context,
            }
        );
        prep();
        const canvas = screen.getByTestId("data-grid-canvas");

        fireEvent.pointerDown(canvas, {
            clientX: 310, // Col B Right Edge
            clientY: 16, // Header
        });

        fireEvent.pointerMove(canvas, {
            clientX: 350,
            clientY: 16,
            buttons: 1,
        });

        fireEvent.pointerUp(canvas, {
            clientX: 350,
            clientY: 16,
        });

        fireEvent.click(canvas, {
            clientX: 350,
            clientY: 16,
        });

        expect(spy).toBeCalledTimes(5);
    });

    test("Resize Last Column", async () => {
        const spy = vi.fn();
        vi.useFakeTimers();
        render(
            <EventedDataEditor
                {...basicProps}
                columns={basicProps.columns.slice(0, 2)}
                onColumnMoved={spy}
                onColumnResize={spy}
            />,
            {
                wrapper: Context,
            }
        );
        prep();
        const canvas = screen.getByTestId("data-grid-canvas");

        fireEvent.pointerDown(canvas, {
            clientX: 314, // Col B Right Edge
            clientY: 16, // Header
        });

        fireEvent.pointerMove(canvas, {
            clientX: 350,
            clientY: 16,
            buttons: 1,
        });

        fireEvent.pointerUp(canvas, {
            clientX: 350,
            clientY: 16,
        });

        fireEvent.click(canvas, {
            clientX: 350,
            clientY: 16,
        });

        expect(spy).toBeCalledWith({ icon: "headerCode", title: "B", width: 160 }, 200, 1, 200);
    });
});
