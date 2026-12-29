import * as React from "react";
import { render, fireEvent, screen, cleanup } from "@testing-library/react";
import DataGrid, { type DataGridProps, type DataGridRef } from "../src/internal/data-grid/data-grid.js";
import { CompactSelection, GridCellKind } from "../src/internal/data-grid/data-grid-types.js";
import { getDefaultTheme } from "../src/index.js";
import { AllCellRenderers } from "../src/cells/index.js";
import { vi, expect, describe, test, beforeEach, afterEach } from "vitest";
import ImageWindowLoaderImpl from "../src/common/image-window-loader.js";
import { mergeAndRealizeTheme } from "../src/common/styles.js";
import { standardBeforeEach } from "./test-utils.js";

const basicProps: DataGridProps = {
    cellXOffset: 0,
    cellYOffset: 0,
    drawGroupHeader: undefined,
    headerIcons: undefined,
    isDraggable: undefined,
    onCanvasBlur: () => undefined,
    onCanvasFocused: () => undefined,
    onCellFocused: () => undefined,
    onContextMenu: () => undefined,
    onDragEnd: () => undefined,
    onDragLeave: () => undefined,
    onDragOverCell: () => undefined,
    onDragStart: () => undefined,
    onDrop: () => undefined,
    onHeaderIndicatorClick: () => undefined,
    onItemHovered: () => undefined,
    onKeyDown: () => undefined,
    onKeyUp: () => undefined,
    onMouseDown: () => undefined,
    onMouseMoveRaw: () => undefined,
    onMouseUp: () => undefined,
    smoothScrollX: undefined,
    smoothScrollY: undefined,
    allowResize: undefined,
    canvasRef: undefined,
    disabledRows: undefined,
    eventTargetRef: undefined,
    fillHandle: undefined,
    fixedShadowX: undefined,
    fixedShadowY: undefined,
    getGroupDetails: undefined,
    getRowThemeOverride: undefined,
    highlightRegions: undefined,
    imageWindowLoader: new ImageWindowLoaderImpl(),
    onHeaderMenuClick: undefined,
    prelightCells: undefined,
    translateX: undefined,
    translateY: undefined,
    dragAndDropState: undefined,
    drawFocusRing: true,
    drawHeader: undefined,
    drawCell: undefined,
    isFocused: true,
    experimental: undefined,
    columns: [
        {
            title: "A",
            width: 150,
        },
        {
            title: "B",
            width: 160,
        },
        {
            title: "C",
            width: 170,
        },
        {
            title: "D",
            width: 180,
        },
        {
            title: "E",
            width: 190,
        },
    ],
    isFilling: false,
    enableGroups: false,
    theme: mergeAndRealizeTheme(getDefaultTheme()),
    freezeColumns: 0,
    selection: {
        current: undefined,
        rows: CompactSelection.empty(),
        columns: CompactSelection.empty(),
    },
    firstColAccessible: true,
    onMouseMove: () => undefined,
    getCellContent: cell => ({
        kind: GridCellKind.Text,
        allowOverlay: false,
        data: `${cell[0]},${cell[1]}`,
        displayData: `${cell[0]},${cell[1]}`,
    }),
    groupHeaderHeight: 0,
    headerHeight: 36,
    accessibilityHeight: 50,
    height: 1000,
    width: 1000,
    isDragging: false,
    isResizing: false,
    resizeColumn: undefined,
    freezeTrailingRows: 0,
    hasAppendRow: false,
    rowHeight: 32,
    rows: 1000,
    verticalBorder: () => true,
    getCellRenderer: cell => {
        if (cell.kind === GridCellKind.Custom) return undefined;
        return AllCellRenderers.find(x => x.kind === cell.kind) as any;
    },
    resizeIndicator: "full",
};

const dataGridCanvasId = "data-grid-canvas";
const testHighlightColor = "#00f";
const testSolidOutlineStyle = "solid-outline";
const singleBufferRenderStrategy = "single-buffer";

type MockCanvasContext = CanvasRenderingContext2D & {
    __clearEvents: () => void;
    __getEvents: () => readonly { type: string; props?: Record<string, number> }[];
};

function getDataGridCanvasContext(): MockCanvasContext {
    const canvas = screen.getByTestId(dataGridCanvasId) as HTMLCanvasElement;
    return canvas.getContext("2d") as MockCanvasContext;
}

function setDevicePixelRatio(devicePixelRatio: number) {
    Object.defineProperty(window, "devicePixelRatio", {
        configurable: true,
        value: devicePixelRatio,
    });
}

describe("data-grid", () => {
    beforeEach(() => {
        standardBeforeEach();

        Element.prototype.getBoundingClientRect = () => ({
            bottom: 1000,
            height: 1000,
            left: 0,
            right: 1000,
            top: 0,
            width: 1000,
            x: 0,
            y: 0,
            toJSON: () => "",
        });
        Image.prototype.decode = vi.fn();
    });

    afterEach(() => {
        setDevicePixelRatio(1);
        cleanup();
    });

    test("перенос подавляет меню шапки и данных только до отмены", () => {
        const onContextMenu = vi.fn();
        const onPress = vi.fn(() => vi.fn());
        const resolveDrag = vi.fn(() => ({ leafKeys: ["A"], resolve: () => null }));
        const scroller = document.createElement("div");
        document.body.append(scroller);
        render(
            <DataGrid
                {...basicProps}
                columns={basicProps.columns.map(c => ({ ...c, id: c.title }))}
                eventTargetRef={{ current: scroller }}
                experimental={{ headerDrag: { canDrag: () => true, onPress, resolveDrag } }}
                onContextMenu={onContextMenu}
            />
        );
        const down = new MouseEvent("pointerdown", { clientX: 60, clientY: 16, bubbles: true });
        fireEvent(scroller, Object.assign(down, { pointerType: "mouse", pointerId: 1 }));
        expect(onPress).toHaveBeenCalledTimes(1);
        fireEvent.pointerMove(scroller, { buttons: 1, clientX: 210, clientY: 16 });
        expect(resolveDrag).toHaveBeenCalledTimes(1);
        for (const clientY of [16, 110]) {
            expect(fireEvent.contextMenu(scroller, { clientX: 210, clientY })).toBe(false);
        }
        expect(onContextMenu).not.toHaveBeenCalled();
        fireEvent.keyDown(window, { key: "Escape" });
        fireEvent.contextMenu(scroller, { clientX: 210, clientY: 16 });
        expect(onContextMenu).toHaveBeenCalledTimes(1);
        scroller.remove();
    });

    test("во время переноса клавиатура и нативный dragstart не активируют другие действия сетки", () => {
        const onKeyDown = vi.fn();
        const onKeyUp = vi.fn();
        const onDragStart = vi.fn();
        const onKeyboardMove = vi.fn();
        const scroller = document.createElement("div");
        document.body.append(scroller);
        render(
            <DataGrid
                {...basicProps}
                columns={basicProps.columns.map(c => ({ ...c, id: c.title }))}
                eventTargetRef={{ current: scroller }}
                experimental={{
                    headerDrag: {
                        canDrag: () => true,
                        resolveDrag: () => ({ leafKeys: ["A"], resolve: () => null }),
                        onKeyboardMove,
                    },
                }}
                isDraggable={true}
                onDragStart={onDragStart}
                onKeyDown={onKeyDown}
                onKeyUp={onKeyUp}
            />
        );
        const canvas = screen.getByTestId(dataGridCanvasId);
        const down = new MouseEvent("pointerdown", { clientX: 60, clientY: 16, bubbles: true });
        fireEvent(scroller, Object.assign(down, { pointerType: "mouse", pointerId: 1 }));
        fireEvent.pointerMove(scroller, { buttons: 1, clientX: 210, clientY: 16 });
        for (const key of ["Delete", "Enter", "ArrowDown"]) {
            fireEvent.keyDown(canvas, { key });
            fireEvent.keyUp(canvas, { key });
        }
        fireEvent.dragStart(scroller, { clientX: 210, clientY: 16 });
        fireEvent.keyDown(canvas, { altKey: true, code: "KeyM" });
        expect(onKeyDown).not.toHaveBeenCalled();
        expect(onKeyUp).not.toHaveBeenCalled();
        expect(onKeyboardMove).not.toHaveBeenCalled();
        expect(onDragStart).not.toHaveBeenCalled();
        fireEvent.keyDown(window, { key: "Escape" });
        fireEvent.keyDown(canvas, { key: "Enter" });
        fireEvent.keyUp(canvas, { key: "Enter" });
        expect(onKeyDown).toHaveBeenCalledTimes(1);
        expect(onKeyUp).toHaveBeenCalledTimes(1);
        scroller.remove();
    });

    test("Alt+M получает актуальные размеры и после открытия диалога", () => {
        let bounds: ((index: number, row: number) => { x: number; width: number } | undefined) | undefined;
        const view = (width: number) => (
            <DataGrid
                {...basicProps}
                columns={basicProps.columns.map((c, i) => ({ ...c, id: c.title, width: i === 0 ? width : c.width }))}
                experimental={{
                    headerDrag: {
                        canDrag: () => true,
                        resolveDrag: () => null,
                        onKeyboardMove: input => {
                            bounds = input.bounds;
                        },
                    },
                }}
            />
        );
        const { rerender } = render(view(150));
        fireEvent.keyDown(screen.getByTestId(dataGridCanvasId), { altKey: true, code: "KeyM" });
        expect(bounds?.(1, -1)?.x).toBe(150);
        rerender(view(125));
        expect(bounds?.(1, -1)?.x).toBe(125);
    });

    test("у левого края цели перенос видит текущую колонку, а нажатие по-прежнему меняет ширину предыдущей", () => {
        const scroller = document.createElement("div");
        document.body.append(scroller);
        const onMouseDown = vi.fn();
        const resolve = vi.fn(() => null);
        const down = (clientX: number) =>
            fireEvent(
                scroller,
                Object.assign(new MouseEvent("pointerdown", { clientX, clientY: 16, bubbles: true }), {
                    pointerType: "mouse",
                    pointerId: 1,
                })
            );
        const up = () =>
            fireEvent(
                scroller,
                Object.assign(new MouseEvent("pointerup", { clientX: 313, clientY: 16, bubbles: true }), {
                    pointerType: "mouse",
                    pointerId: 1,
                })
            );
        render(
            <DataGrid
                {...basicProps}
                columns={basicProps.columns.map(c => ({ ...c, id: c.title }))}
                eventTargetRef={{ current: scroller }}
                allowResize={true}
                experimental={{
                    headerDrag: { canDrag: () => true, resolveDrag: () => ({ leafKeys: ["A"], resolve }) },
                }}
                onMouseDown={onMouseDown}
            />
        );
        try {
            down(313);
            expect(onMouseDown).toHaveBeenCalledWith(expect.objectContaining({ location: [1, -1], isEdge: true }));
            up();
            down(60);
            fireEvent.pointerMove(scroller, { buttons: 1, clientX: 313, clientY: 16 });
            up();
            const target = expect.objectContaining({ key: "C", xRatio: expect.any(Number) });
            expect(resolve).toHaveBeenCalledWith(target, target, expect.objectContaining({ kind: "header" }));
        } finally {
            scroller.remove();
        }
    });

    test("Emits mouse down", () => {
        const spy = vi.fn();
        render(<DataGrid {...basicProps} onMouseDown={spy} />);

        fireEvent.pointerDown(screen.getByTestId(dataGridCanvasId), {
            clientX: 300, // Col B
            clientY: 36 + 32 + 16, // Row 1 (0 indexed)
        });

        fireEvent.pointerUp(screen.getByTestId(dataGridCanvasId), {
            clientX: 300, // Col B
            clientY: 36 + 32 + 16, // Row 1 (0 indexed)
        });

        fireEvent.click(screen.getByTestId(dataGridCanvasId), {
            clientX: 300, // Col B
            clientY: 36 + 32 + 16, // Row 1 (0 indexed)
        });

        expect(spy).toHaveBeenCalled();
        expect(spy).toHaveBeenCalledWith(
            expect.objectContaining({
                location: [1, 1],
                kind: "cell",
            })
        );
    });

    test("OOB mouse down", () => {
        const spy = vi.fn();
        render(<DataGrid {...basicProps} onMouseDown={spy} />);

        fireEvent.pointerDown(screen.getByTestId(dataGridCanvasId), {
            clientX: 990, // Col B
            clientY: 36 + 32 + 16, // Row 1 (0 indexed)
        });

        expect(spy).toHaveBeenCalled();
        expect(spy).toHaveBeenCalledWith(
            expect.objectContaining({
                kind: "out-of-bounds",
            })
        );
    });

    test("Emits mouse up", () => {
        const spy = vi.fn();
        render(<DataGrid {...basicProps} onMouseUp={spy} />);

        fireEvent.pointerDown(screen.getByTestId(dataGridCanvasId), {
            clientX: 300, // Col B
            clientY: 36 + 32 * 5 + 16, // Row 5 (0 indexed)
        });

        fireEvent.pointerUp(screen.getByTestId(dataGridCanvasId), {
            clientX: 300, // Col B
            clientY: 36 + 32 * 5 + 16, // Row 5 (0 indexed)
        });

        fireEvent.click(screen.getByTestId(dataGridCanvasId), {
            clientX: 300, // Col B
            clientY: 36 + 32 * 5 + 16, // Row 5 (0 indexed)
        });

        expect(spy).toHaveBeenCalledWith(
            expect.objectContaining({
                location: [1, 5],
                kind: "cell",
                localEventX: 150,
                localEventY: 16,
            }),
            false
        );
    });

    test("Does not emit mousedown/up over header menu", () => {
        const downSpy = vi.fn();
        const upSpy = vi.fn();

        render(
            <DataGrid
                {...basicProps}
                columns={basicProps.columns.map(c => ({ ...c, hasMenu: true }))}
                onMouseUp={upSpy}
                onMouseDown={downSpy}
            />
        );

        const el = screen.getByTestId(dataGridCanvasId);
        fireEvent.pointerDown(el, {
            clientX: 140,
            clientY: 18,
        });

        fireEvent.pointerUp(el, {
            clientX: 140,
            clientY: 18,
        });

        expect(downSpy).not.toBeCalled();
        expect(upSpy).not.toBeCalled();
    });

    test("Cell hovered", () => {
        const spy = vi.fn();

        render(<DataGrid {...basicProps} onItemHovered={spy} />);

        const el = screen.getByTestId(dataGridCanvasId);
        fireEvent.pointerMove(el, {
            clientX: 350, // Col C
            clientY: 36 + 32 * 5 + 16, // Row 5 (0 indexed)
        });

        expect(spy).toBeCalledWith(
            expect.objectContaining({
                kind: "cell",
                location: [2, 5],
            })
        );
    });

    test("Cell is not hovered when target is not data grid", () => {
        const spy = vi.fn();

        render(
            <>
                <DataGrid {...basicProps} onItemHovered={spy} />
                <div
                    data-testid="outside-element"
                    style={{
                        position: "absolute",
                        width: "100vh",
                        height: "100vh",
                    }}
                />
            </>
        );

        const outsideElement = screen.getByTestId("outside-element");
        fireEvent.pointerMove(outsideElement, {
            clientX: 350, // Col C
            clientY: 36 + 32 * 5 + 16, // Row 5 (0 indexed)
        });

        expect(spy).not.toHaveBeenCalled();
    });

    test("Header hovered", () => {
        const spy = vi.fn();

        render(<DataGrid {...basicProps} onItemHovered={spy} />);

        const el = screen.getByTestId(dataGridCanvasId);
        fireEvent.pointerMove(el, {
            clientX: 350, // Col C
            clientY: 16, // Header
        });

        expect(spy).toBeCalledWith(
            expect.objectContaining({
                kind: "header",
                location: [2, -1],
            })
        );
    });

    test("Header hovered when scrolled", () => {
        const spy = vi.fn();
        const groupedColumns = basicProps.columns.map(col => ({ ...col, group: "A" }));

        render(
            <DataGrid
                {...basicProps}
                columns={groupedColumns}
                groupHeaderHeight={32}
                enableGroups={true}
                cellYOffset={10}
                onItemHovered={spy}
            />
        );

        const el = screen.getByTestId(dataGridCanvasId);
        fireEvent.pointerMove(el, {
            clientX: 350, // Col C
            clientY: 46, // Header
        });

        expect(spy).toBeCalledWith(
            expect.objectContaining({
                kind: "header",
                location: [2, -1],
            })
        );
    });

    test("Group header hovered", () => {
        const spy = vi.fn();

        const groupedColumns = basicProps.columns.map(col => ({ ...col, group: "A" }));
        // TODO old test
        //render(<DataGrid {...basicProps} onItemHovered={spy} enableGroups={true} groupHeaderHeight={28} />);

        render(
            <DataGrid
                {...basicProps}
                columns={groupedColumns}
                onItemHovered={spy}
                enableGroups={true}
                groupHeaderHeight={28}
            />
        );

        const el = screen.getByTestId(dataGridCanvasId);
        fireEvent.pointerMove(el, {
            clientX: 350, // Col C
            clientY: 14, // Header
        });

        expect(spy).toBeCalledWith(
            expect.objectContaining({
                kind: "group-header",
                location: [2, -2],
            })
        );
    });

    test("spanGroupHeader: hover on group band reports header, not group-header", () => {
        const spy = vi.fn();
        // Колонка A (index 0) — слитая (spanGroupHeader, без группы), остальные в группе "G".
        const columns = basicProps.columns.map((c, i) =>
            i === 0 ? { ...c, spanGroupHeader: true } : { ...c, group: "G" }
        );

        render(
            <DataGrid
                {...basicProps}
                columns={columns}
                enableGroups={true}
                groupHeaderHeight={28}
                onItemHovered={spy}
            />
        );

        const el = screen.getByTestId(dataGridCanvasId);
        // Верхняя (групповая) зона колонки A: x внутри 0..150, y внутри 0..28.
        fireEvent.pointerMove(el, { clientX: 75, clientY: 14 });

        // Без фикса тут был бы group-header; слитая колонка → header (-1).
        expect(spy).toBeCalledWith(
            expect.objectContaining({
                kind: "header",
                location: [0, -1],
            })
        );
    });

    test("spanGroupHeader: hover on column band still reports header", () => {
        const spy = vi.fn();
        const columns = basicProps.columns.map((c, i) =>
            i === 0 ? { ...c, spanGroupHeader: true } : { ...c, group: "G" }
        );

        render(
            <DataGrid
                {...basicProps}
                columns={columns}
                enableGroups={true}
                groupHeaderHeight={28}
                onItemHovered={spy}
            />
        );

        const el = screen.getByTestId(dataGridCanvasId);
        // Нижняя (колоночная) зона колонки A: y внутри 28..(28+36).
        fireEvent.pointerMove(el, { clientX: 75, clientY: 28 + 18 });

        expect(spy).toBeCalledWith(
            expect.objectContaining({
                kind: "header",
                location: [0, -1],
            })
        );
    });

    test("spanGroupHeader is ignored on a column that has its own group", () => {
        const spy = vi.fn();
        // Колонка A имеет И группу, И флаг — флаг должен гаситься (нормализация в useMappedColumns).
        const columns = basicProps.columns.map(c => ({ ...c, group: "G", spanGroupHeader: true }));

        render(
            <DataGrid
                {...basicProps}
                columns={columns}
                enableGroups={true}
                groupHeaderHeight={28}
                onItemHovered={spy}
            />
        );

        const el = screen.getByTestId(dataGridCanvasId);
        // Групповая зона колонки A: раз флаг погашен — это group-header, а не header.
        fireEvent.pointerMove(el, { clientX: 75, clientY: 14 });

        expect(spy).toBeCalledWith(
            expect.objectContaining({
                kind: "group-header",
                location: [0, -2],
            })
        );
    });

    test("Simple damage", () => {
        const spy = vi.fn(basicProps.getCellContent);
        const ref = React.createRef<DataGridRef>();

        render(<DataGrid ref={ref} {...basicProps} getCellContent={spy} enableGroups={true} groupHeaderHeight={28} />);

        spy.mockClear();
        expect(spy).not.toBeCalled();
        ref.current?.damage([{ cell: [1, 1] }]);
        expect(spy).toBeCalled();
    });

    test("Low DPR damage keeps old redraw path when hairline is disabled", () => {
        setDevicePixelRatio(0.5);
        const ref = React.createRef<DataGridRef>();

        render(
            <DataGrid
                ref={ref}
                {...basicProps}
                experimental={{ renderStrategy: singleBufferRenderStrategy, enableLowDprHairline: false }}
            />
        );

        const ctx = getDataGridCanvasContext();
        ctx.__clearEvents();
        ref.current?.damage([{ cell: [1, 1] }]);

        expect(ctx.__getEvents().some(e => e.type === "stroke")).toBe(false);
        expect(
            ctx.__getEvents().some(e => {
                if (e.type !== "rect") return false;
                const { x, y, width, height } = e.props ?? {};

                return x === 148 && y === 66 && width === 164 && height === 36;
            })
        ).toBe(false);
    });

    test("Damage redraws grid lines when low DPR hairline is enabled", () => {
        const ref = React.createRef<DataGridRef>();

        render(
            <DataGrid
                ref={ref}
                {...basicProps}
                experimental={{ renderStrategy: singleBufferRenderStrategy, enableLowDprHairline: true }}
            />
        );

        const ctx = getDataGridCanvasContext();
        ctx.__clearEvents();
        ref.current?.damage([{ cell: [1, 1] }]);

        expect(ctx.__getEvents().some(e => e.type === "stroke")).toBe(true);
    });

    test("Double-buffer damage redraws grid lines when low DPR hairline is enabled", () => {
        const ref = React.createRef<DataGridRef>();

        render(
            <DataGrid
                ref={ref}
                {...basicProps}
                experimental={{ renderStrategy: "double-buffer", enableLowDprHairline: true }}
            />
        );

        const ctx = getDataGridCanvasContext();
        ctx.__clearEvents();
        ref.current?.damage([{ cell: [1, 1] }]);

        expect(ctx.__getEvents().some(e => e.type === "stroke")).toBe(true);
    });

    test("Damage redraws highlight rings when low DPR hairline is enabled", () => {
        const ref = React.createRef<DataGridRef>();

        render(
            <DataGrid
                ref={ref}
                {...basicProps}
                experimental={{ renderStrategy: singleBufferRenderStrategy, enableLowDprHairline: true }}
                highlightRegions={[
                    {
                        color: testHighlightColor,
                        range: { x: 1, y: 1, width: 1, height: 1 },
                        style: testSolidOutlineStyle,
                    },
                ]}
            />
        );

        const ctx = getDataGridCanvasContext();
        ctx.__clearEvents();
        ref.current?.damage([{ cell: [1, 1] }]);

        expect(ctx.__getEvents().some(e => e.type === "strokeRect")).toBe(true);
    });

    test("Low DPR solid highlight rings use hairline width and inset", () => {
        setDevicePixelRatio(0.5);
        const ref = React.createRef<DataGridRef>();

        render(
            <DataGrid
                ref={ref}
                {...basicProps}
                experimental={{ renderStrategy: singleBufferRenderStrategy, enableLowDprHairline: true }}
                highlightRegions={[
                    {
                        color: testHighlightColor,
                        range: { x: 1, y: 1, width: 1, height: 1 },
                        style: testSolidOutlineStyle,
                    },
                ]}
            />
        );

        const ctx = getDataGridCanvasContext();
        ctx.__clearEvents();
        ref.current?.damage([{ cell: [1, 1] }]);

        expect(ctx.__getEvents().some(e => e.type === "lineWidth" && e.props?.value === 2)).toBe(true);
        expect(
            ctx.__getEvents().some(e => {
                if (e.type !== "strokeRect") return false;
                const { x, y, width, height } = e.props ?? {};

                return x === 151 && y === 69 && width === 159 && height === 31;
            })
        ).toBe(true);
    });

    test("Low DPR solid highlight rings keep old geometry when hairline is disabled", () => {
        setDevicePixelRatio(0.5);
        const ref = React.createRef<DataGridRef>();

        render(
            <DataGrid
                ref={ref}
                {...basicProps}
                experimental={{ renderStrategy: singleBufferRenderStrategy, enableLowDprHairline: false }}
                highlightRegions={[
                    {
                        color: testHighlightColor,
                        range: { x: 1, y: 1, width: 1, height: 1 },
                        style: testSolidOutlineStyle,
                    },
                ]}
            />
        );

        const ctx = getDataGridCanvasContext();

        expect(ctx.__getEvents().some(e => e.type === "lineWidth" && e.props?.value === 2)).toBe(false);
        expect(
            ctx.__getEvents().some(e => {
                if (e.type !== "strokeRect") return false;
                const { x, y, width, height } = e.props ?? {};

                return x === 150.5 && y === 68.5 && width === 160 && height === 32;
            })
        ).toBe(true);
    });

    test("Low DPR damage uses expanded visual regions", () => {
        setDevicePixelRatio(0.5);
        const ref = React.createRef<DataGridRef>();

        render(
            <DataGrid
                ref={ref}
                {...basicProps}
                experimental={{ renderStrategy: singleBufferRenderStrategy, enableLowDprHairline: true }}
            />
        );

        const ctx = getDataGridCanvasContext();
        ctx.__clearEvents();
        ref.current?.damage([{ cell: [1, 1] }]);

        expect(
            ctx.__getEvents().some(e => {
                if (e.type !== "rect") return false;
                const { x, y, width, height } = e.props ?? {};

                return x === 148 && y === 66 && width === 164 && height === 36;
            })
        ).toBe(true);
    });

    test("Out of bounds damage", () => {
        const spy = vi.fn(basicProps.getCellContent);
        const ref = React.createRef<DataGridRef>();

        render(<DataGrid ref={ref} {...basicProps} getCellContent={spy} enableGroups={true} groupHeaderHeight={28} />);

        spy.mockClear();
        expect(spy).not.toBeCalled();
        ref.current?.damage([{ cell: [1, 900] }]);
        expect(spy).not.toBeCalled();
    });

    test("Freeze column simple check", () => {
        const spy = vi.fn();
        render(<DataGrid {...basicProps} freezeColumns={1} cellXOffset={3} onMouseUp={spy} />);

        fireEvent.pointerDown(screen.getByTestId(dataGridCanvasId), {
            clientX: 50, // Col A
            clientY: 36 + 32 * 5 + 16, // Row 5 (0 indexed)
        });

        fireEvent.pointerUp(screen.getByTestId(dataGridCanvasId), {
            clientX: 50, // Col A
            clientY: 36 + 32 * 5 + 16, // Row 5 (0 indexed)
        });

        fireEvent.click(screen.getByTestId(dataGridCanvasId), {
            clientX: 50, // Col A
            clientY: 36 + 32 * 5 + 16, // Row 5 (0 indexed)
        });

        expect(spy).toHaveBeenCalledWith(
            expect.objectContaining({
                location: [0, 5],
                kind: "cell",
                localEventX: 50,
                localEventY: 16,
            }),
            false
        );
    });
});
