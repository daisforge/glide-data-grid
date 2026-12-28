import { useHeaderDrag, type HeaderDrag } from "./use-header-drag.js";
import * as React from "react";
import { isResizableColumn } from "./column-resize.js";
import type { FullTheme } from "../../common/styles.js";
import {
    computeBounds,
    getColumnIndexForX,
    getFreezeTrailingHeight,
    getRowIndexForY,
    getScrollBodyRange,
    getSpanOrigin,
    getStickyWidth,
    rectBottomRight,
    remapForDnDState,
    useMappedColumns,
} from "./render/data-grid-lib.js";
import { computeColumnLayout, computeRowAxis } from "./render/data-grid-freeze.js";
import {
    findSpannedGroupRegion,
    getGroupLevels,
    getSpannedGroupRegions,
    getTotalGroupHeaderHeight,
} from "./render/data-grid-render.walk.js";
import {
    type DrawnFrame,
    GridCellKind,
    type Rectangle,
    type GridSelection,
    type InnerGridCell,
    InnerGridCellKind,
    CompactSelection,
    type Item,
    type DrawHeaderCallback,
    type DrawGroupHeaderCallback,
    isReadWriteCell,
    isInnerOnlyCell,
    booleanCellIsEditable,
    type InnerGridColumn,
    type DrawCellCallback,
    type FillHandle,
    DEFAULT_FILL_HANDLE,
    type SpanAlignment,
    type CellBorderResolver,
} from "./data-grid-types.js";
import { CellSet } from "./cell-set.js";
import { SpriteManager, type SpriteMap } from "./data-grid-sprites.js";
import { direction, getScrollBarWidth, useDebouncedMemo, useEventListener } from "../../common/utils.js";
import clamp from "lodash/clamp.js";
import makeRange from "lodash/range.js";
import { drawGrid } from "./render/data-grid-render.js";
import { type BlitData } from "./render/data-grid-render.blit.js";
import { AnimationManager, type StepCallback } from "./animation-manager.js";
import { RenderStateProvider, packColRowToNumber } from "../../common/render-state-provider.js";
import { browserIsFirefox, browserIsSafari } from "../../common/browser-detect.js";
import { type EnqueueCallback, useAnimationQueue } from "./use-animation-queue.js";
import { assert } from "../../common/support.js";
import type { CellRenderer, GetCellRendererCallback } from "../../cells/cell-types.js";
import type { DrawGridArg } from "./render/draw-grid-arg.js";
import type { ImageWindowLoader } from "./image-window-loader-interface.js";
import {
    type GridMouseEventArgs,
    type GridKeyEventArgs,
    type GridDragEventArgs,
    OutOfBoundsRegionAxis,
    outOfBoundsKind,
    groupHeaderKind,
    headerKind,
    hoverDamageItems,
    mouseEventArgsAreEqual,
} from "./event-args.js";
import { pointInRect } from "../../common/math.js";
import type { RowHeightCallback } from "../scrolling-data-grid/row-offsets.js";
import {
    type GroupDetailsCallback,
    type GetRowThemeCallback,
    type Highlight,
    drawCell,
    stickySpanContentBox,
} from "./render/data-grid-render.cells.js";
import { getActionBoundsForGroup, drawHeader, computeHeaderLayout } from "./render/data-grid-render.header.js";
import {
    getHiddenIndicatorAnchor,
    getHiddenIndicatorTopY,
    getHiddenIndicatorXBounds,
    normalizeHiddenIndicator,
    type HiddenColumnsIndicatorInfo,
} from "./hidden-columns-indicator.js";

export interface DataGridProps {
    readonly width: number;
    readonly height: number;

    readonly cellXOffset: number;
    readonly cellYOffset: number;

    readonly translateX: number | undefined;
    readonly translateY: number | undefined;

    readonly accessibilityHeight: number;

    readonly freezeColumns: number;
    /** Выравнивание текста в объединённых ячейках шапки по умолчанию. */
    readonly spanAlign?: SpanAlignment;
    /**
     * Grid-дефолт слитной шапки: включает `spanGroupHeader` у ВСЕХ листовых колонок (без
     * группы) сразу. Колонка перекрывает точечно своим `spanGroupHeader: true/false`.
     */
    readonly spanGroupHeader?: boolean;
    /**
     * Индикатор скрытых колонок: сколько колонок скрыто на левой границе колонки col.
     * col === columns.length означает «справа от последней». 0 или undefined значит, что индикатора нет.
     */
    readonly hiddenColumnsIndicator?: (col: number) => number | HiddenColumnsIndicatorInfo;
    readonly freezeTrailingRows: number;
    /**
     * Липкие колонки (индексы колонок грида, по возрастанию): стоят на месте, пока при прокрутке
     * не дойдут до закреплённой зоны, дальше остаются в ней, как `position: sticky`.
     */
    readonly stickyColumns?: readonly number[];
    /** Липкие строки (индексы по возрастанию): прилипают под шапкой так же, как липкие колонки слева. */
    readonly stickyRows?: readonly number[];
    readonly hasAppendRow: boolean;
    readonly firstColAccessible: boolean;

    /**
     * Enables or disables the overlay shadow when scrolling horizontally
     * @group Style
     */
    readonly fixedShadowX: boolean | undefined;
    /**
     * Enables or disables the overlay shadow when scrolling vertical
     * @group Style
     */
    readonly fixedShadowY: boolean | undefined;

    readonly minColumnWidth?: number;
    readonly maxColumnWidth?: number;
    readonly lockColumns?: number;
    readonly allowResize: boolean | undefined;
    readonly isResizing: boolean;
    readonly resizeColumn: number | undefined;
    readonly isDragging: boolean;
    readonly isFilling: boolean;
    readonly isFocused: boolean;

    readonly columns: readonly InnerGridColumn[];
    /**
     * The number of rows in the grid.
     * @group Data
     */
    readonly rows: number;

    readonly headerHeight: number;
    readonly groupHeaderHeight: number | number[];
    readonly enableGroups: boolean;
    readonly rowHeight: number | RowHeightCallback;

    readonly canvasRef: React.MutableRefObject<HTMLCanvasElement | null> | undefined;

    readonly eventTargetRef: React.MutableRefObject<HTMLDivElement | null> | undefined;

    readonly getCellContent: (cell: Item, forceStrict?: boolean) => InnerGridCell;
    /**
     * Provides additional details about groups to extend group functionality.
     * @group Data
     */
    readonly getGroupDetails: GroupDetailsCallback | undefined;
    /**
     * Provides per row theme overrides.
     * @group Style
     */
    readonly getRowThemeOverride: GetRowThemeCallback | undefined;
    /**
     * Emitted when a header menu disclosure indicator is clicked.
     * @group Events
     */
    readonly onHeaderMenuClick: ((col: number, screenPosition: Rectangle) => void) | undefined;

    /**
     * Emitted when a header indicator icon is clicked.
     * @group Events
     */
    readonly onHeaderIndicatorClick: ((col: number, screenPosition: Rectangle) => void) | undefined;

    readonly selection: GridSelection;
    readonly prelightCells: readonly Item[] | undefined;
    /**
     * Highlight regions provide hints to users about relations between cells and selections.
     * @group Selection
     */
    readonly highlightRegions: readonly Highlight[] | undefined;

    /**
     * Enabled/disables the fill handle.
     * @defaultValue false
     * @group Editing
     */
    readonly fillHandle: FillHandle | undefined;

    readonly disabledRows: CompactSelection | undefined;
    /**
     * Allows passing a custom image window loader.
     * @group Advanced
     */
    readonly imageWindowLoader: ImageWindowLoader;

    /**
     * Emitted when an item is hovered.
     * @group Events
     */
    readonly onItemHovered: (args: GridMouseEventArgs) => void;
    readonly onMouseMove: (args: GridMouseEventArgs) => void;
    readonly onMouseDown: (args: GridMouseEventArgs) => void;
    readonly onMouseUp: (args: GridMouseEventArgs, isOutside: boolean) => void;
    readonly onContextMenu: (args: GridMouseEventArgs, preventDefault: () => void) => void;

    readonly onCanvasFocused: () => void;
    readonly onCanvasBlur: () => void;
    readonly onCellFocused: (args: Item) => void;

    readonly onMouseMoveRaw: (event: MouseEvent) => void;

    /**
     * Emitted when the canvas receives a key down event.
     * @group Events
     */
    readonly onKeyDown: (event: GridKeyEventArgs) => void;
    /**
     * Emitted when the canvas receives a key up event.
     * @group Events
     */
    readonly onKeyUp: ((event: GridKeyEventArgs) => void) | undefined;

    readonly verticalBorder: (col: number) => boolean;
    /** Рисовать ли горизонтальную линию сверху строки row. Если не задано, линия рисуется как раньше. */
    readonly horizontalBorder?: (row: number) => boolean;
    /** Рамки отдельных ячеек. Если не задано, линии рисуются сплошными без разбивки по ячейкам. */
    readonly getCellBorder?: CellBorderResolver;

    /**
     * Determines what can be dragged using HTML drag and drop
     * @defaultValue false
     * @group Drag and Drop
     */
    readonly isDraggable: boolean | "cell" | "header" | undefined;
    /**
     * If `isDraggable` is set, the grid becomes HTML draggable, and `onDragStart` will be called when dragging starts.
     * You can use this to build a UI where the user can drag the Grid around.
     * @group Drag and Drop
     */
    readonly onDragStart: (args: GridDragEventArgs) => void;
    readonly onDragEnd: () => void;

    /** @group Drag and Drop */
    readonly onDragOverCell: ((cell: Item, dataTransfer: DataTransfer | null) => void) | undefined;
    /** @group Drag and Drop */
    readonly onDragLeave: (() => void) | undefined;

    /**
     * Called when a HTML Drag and Drop event is ended on the data grid.
     * @group Drag and Drop
     */
    readonly onDrop: ((cell: Item, dataTransfer: DataTransfer | null) => void) | undefined;

    /**
     * Overrides the rendering of a header. The grid will call this for every header it needs to render. Header
     * rendering is not as well optimized because they do not redraw as often, but very heavy drawing methods can
     * negatively impact horizontal scrolling performance.
     *
     * It is possible to return `false` after rendering just a background and the regular foreground rendering
     * will happen.
     * @group Drawing
     * @returns `false` if default header rendering should still happen, `true` to cancel rendering.
     */
    readonly drawHeader: DrawHeaderCallback | undefined;

    /**
     * Overrides the rendering of a group header. The grid will call this for every group header it needs to render.
     * Group header rendering is not as well optimized because they do not redraw as often, but very heavy drawing
     * methods can negatively impact horizontal scrolling performance.
     *
     * It is possible to return `false` after rendering just a background and the regular foreground rendering
     * will happen.
     * @group Drawing
     * @returns `false` if default group header rendering should still happen, `true` to cancel rendering.
     */
    readonly drawGroupHeader: DrawGroupHeaderCallback | undefined;

    readonly drawCell: DrawCellCallback | undefined;

    /**
     * Controls the drawing of the focus ring.
     * @defaultValue true
     * @group Style
     */
    readonly drawFocusRing: boolean;

    /**
     * Открыт редактор ячейки. Если при этом рамка фокуса не рисуется, выделение,
     * растянутое до объединённого блока, не заливает блок под редактором.
     */
    readonly editorOpen?: boolean;

    readonly dragAndDropState:
        | {
              src: number;
              dest: number;
          }
        | undefined;

    /**
     * Experimental features
     * @group Advanced
     * @experimental
     */
    readonly experimental:
        | {
              readonly headerDrag?: HeaderDrag;
              readonly disableAccessibilityTree?: boolean;
              readonly disableMinimumCellWidth?: boolean;
              readonly paddingRight?: number;
              readonly paddingBottom?: number;
              readonly enableFirefoxRescaling?: boolean;
              readonly enableSafariRescaling?: boolean;
              readonly kineticScrollPerfHack?: boolean;
              readonly isSubGrid?: boolean;
              readonly strict?: boolean;
              readonly scrollbarWidthOverride?: number;
              readonly hyperWrapping?: boolean;
              readonly renderStrategy?: "single-buffer" | "double-buffer" | "direct";
              /**
               * Включает компенсацию тонких canvas-линий при browser zoom ниже 100%, когда devicePixelRatio меньше 1.
               * Влияет на grid/header/sticky hairline borders и solid highlight outlines,
               * включая repair этих линий после damage redraw.
               */
              readonly enableLowDprHairline?: boolean;
              /**
               * Отладочный вызов после каждого нарисованного кадра холста: вид кадра (целиком, сдвиг
               * прошлого, только выделение, только ячейки), перерисованные области и признак шапки.
               * Нужен тестам частичной перерисовки; без него ничего не стоит.
               */
              readonly onFrameDrawn?: (frame: DrawnFrame) => void;
              /**
               * Allows providing a custom event target for event listeners.
               * If not provided, the grid will use the window as the event target.
               */
              readonly eventTarget?: HTMLElement | Window | Document;
          }
        | undefined;

    /**
     * Additional header icons for use by `GridColumn`.
     *
     * Providing custom header icons to the data grid must be done with a somewhat non-standard mechanism to allow
     * theming and scaling. The `headerIcons` property takes a dictionary which maps icon names to functions which can
     * take a foreground and background color and returns back a string representation of an svg. The svg should contain
     * a header similar to this `<svg width="20" height="20" fill="none" xmlns="http://www.w3.org/2000/svg">` and
     * interpolate the fg/bg colors into the string.
     *
     * We recognize this process is not fantastic from a graphics workflow standpoint, improvements are very welcome
     * here.
     *
     * @group Style
     */
    readonly headerIcons: SpriteMap | undefined;

    /** Controls smooth scrolling in the data grid. If smooth scrolling is not enabled the grid will always be cell
     * aligned.
     * @defaultValue `false`
     * @group Style
     */
    readonly smoothScrollX: boolean | undefined;
    /** Controls smooth scrolling in the data grid. If smooth scrolling is not enabled the grid will always be cell
     * aligned.
     * @defaultValue `false`
     * @group Style
     */
    readonly smoothScrollY: boolean | undefined;

    readonly theme: FullTheme;

    readonly getCellRenderer: <T extends InnerGridCell>(cell: T) => CellRenderer<T> | undefined;

    /**
     * Controls the resize indicator behavior.
     *
     * - `full` will show the resize indicator on the full height.
     * - `header` will show the resize indicator only on the header.
     * - `none` will not show the resize indicator.
     *
     * @defaultValue "full"
     * @group Style
     */
    readonly resizeIndicator: "full" | "header" | "none" | undefined;
    /**
     * Also shows the resize indicator while a mouse hovers over a resizable header edge.
     * Hover is limited to the complete header and uses `theme.resizeIndicatorColor`.
     * `resizeIndicator` selects the drag height; "none" hides both states.
     * Does not enable column resizing by itself.
     * @defaultValue false
     * @group Style
     */
    readonly resizeIndicatorOnHover?: boolean;
}

type DamageUpdateList = readonly {
    cell: Item;
    // newValue: GridCell,
}[];

export interface DataGridRef {
    focus: () => void;
    getBounds: (col?: number, row?: number) => Rectangle | undefined;
    /**
     * Границы нарисованного содержимого ячейки в координатах страницы. У слитого
     * блока это весь блок, а при прилипании (spanAlign.sticky) его видимая часть.
     */
    getContentBounds: (col: number, row: number) => Rectangle | undefined;
    /**
     * Верх и низ области прокрутки в координатах страницы. Для блока, задевающего
     * закреплённые или итоговые строки, undefined: он лежит не в этой области.
     */
    getScrollBodyBounds: (spanRows: readonly [number, number]) => { top: number; bottom: number } | undefined;
    damage: (cells: DamageUpdateList) => void;
    getMouseArgsForPosition: (
        posX: number,
        posY: number,
        ev?: MouseEvent | TouchEvent
    ) => GridMouseEventArgs | undefined;
}

const getRowData = (cell: InnerGridCell, getCellRenderer?: GetCellRendererCallback) => {
    if (cell.kind === GridCellKind.Custom) return cell.copyData;
    const r = getCellRenderer?.(cell);
    return r?.getAccessibilityString(cell) ?? "";
};

/** Одна функция на все кадры: новая ссылка на каждом кадре выключала бы частичную перерисовку шапки */
const defaultGroupDetails: GroupDetailsCallback = name => ({ name });

const DataGrid: React.ForwardRefRenderFunction<DataGridRef, DataGridProps> = (p, forwardedRef) => {
    const {
        width,
        height,
        accessibilityHeight,
        columns,
        cellXOffset: cellXOffsetReal,
        cellYOffset,
        headerHeight,
        fillHandle = false,
        groupHeaderHeight: configuredGroupHeight,
        rowHeight,
        rows,
        getCellContent,
        getRowThemeOverride,
        onHeaderMenuClick,
        onHeaderIndicatorClick,
        enableGroups,
        isFilling,
        onCanvasFocused,
        onCanvasBlur,
        isFocused,
        selection,
        freezeColumns,
        stickyColumns,
        stickyRows,
        spanAlign,
        spanGroupHeader,
        hiddenColumnsIndicator,
        onContextMenu,
        freezeTrailingRows,
        fixedShadowX = true,
        fixedShadowY = true,
        drawFocusRing,
        editorOpen = false,
        onMouseDown,
        onMouseUp,
        onMouseMoveRaw,
        onMouseMove,
        onItemHovered,
        dragAndDropState,
        firstColAccessible,
        onKeyDown,
        onKeyUp,
        highlightRegions,
        canvasRef,
        onDragStart,
        onDragEnd,
        eventTargetRef,
        isResizing,
        resizeColumn: resizeCol,
        isDragging,
        isDraggable = false,
        allowResize,
        minColumnWidth,
        maxColumnWidth,
        lockColumns,
        disabledRows,
        hasAppendRow,
        getGroupDetails,
        theme,
        prelightCells,
        headerIcons,
        verticalBorder,
        horizontalBorder,
        getCellBorder,
        drawCell: drawCellCallback,
        drawHeader: drawHeaderCallback,
        drawGroupHeader: drawGroupHeaderCallback,
        onCellFocused,
        onDragOverCell,
        onDrop,
        onDragLeave,
        imageWindowLoader,
        smoothScrollX = false,
        smoothScrollY = false,
        experimental,
        getCellRenderer,
        resizeIndicator = "full",
        resizeIndicatorOnHover = false,
    } = p;
    const translateX = p.translateX ?? 0;
    const translateY = p.translateY ?? 0;
    const cellXOffset = Math.max(freezeColumns, Math.min(columns.length - 1, cellXOffsetReal));

    const ref = React.useRef<HTMLCanvasElement | null>(null);
    const windowEventTargetRef = React.useRef<HTMLElement | Window | Document>(experimental?.eventTarget ?? window);
    const windowEventTarget = windowEventTargetRef.current;

    const imageLoader = imageWindowLoader;
    const damageRegion = React.useRef<CellSet | undefined>(undefined);
    const [scrolling, setScrolling] = React.useState<boolean>(false);
    const hoverValues = React.useRef<readonly { item: Item; hoverAmount: number }[]>([]);
    const lastBlitData = React.useRef<BlitData | undefined>(undefined);
    const [hoveredItemInfo, setHoveredItemInfo] = React.useState<[Item, readonly [number, number]] | undefined>();
    const [hoveredResizeCol, setHoveredResizeCol] = React.useState<number>();
    const resizeHoverPointer = React.useRef<MouseEvent | undefined>(undefined);
    const mouseDown = React.useRef(false);
    const overlayRef = React.useRef<HTMLCanvasElement | null>(null);
    const [drawCursorOverride, setDrawCursorOverride] = React.useState<React.CSSProperties["cursor"] | undefined>();

    const [lastWasTouch, setLastWasTouch] = React.useState(false);
    const lastWasTouchRef = React.useRef(lastWasTouch);
    lastWasTouchRef.current = lastWasTouch;

    const spriteManager = React.useMemo(
        () =>
            new SpriteManager(headerIcons, () => {
                lastArgsRef.current = undefined;
                lastDrawRef.current();
            }),
        [headerIcons]
    );
    const scrollingStopRef = React.useRef(-1);
    const enableFirefoxRescaling = (experimental?.enableFirefoxRescaling ?? false) && browserIsFirefox.value;
    const enableSafariRescaling = (experimental?.enableSafariRescaling ?? false) && browserIsSafari.value;
    React.useLayoutEffect(() => {
        if (window.devicePixelRatio === 1 || (!enableFirefoxRescaling && !enableSafariRescaling)) return;
        // We don't want to go into scroll mode for a single repaint
        if (scrollingStopRef.current !== -1) {
            setScrolling(true);
        }
        window.clearTimeout(scrollingStopRef.current);
        scrollingStopRef.current = window.setTimeout(() => {
            setScrolling(false);
            scrollingStopRef.current = -1;
        }, 200);
    }, [cellYOffset, cellXOffset, translateX, translateY, enableFirefoxRescaling, enableSafariRescaling]);

    const mappedColumns = useMappedColumns(columns, freezeColumns, spanAlign, spanGroupHeader, stickyColumns);
    // Раскладка колонок для мыши, bounds и тени. Рендер считает свою (с учётом DnD) в drawGrid.
    const columnLayout = React.useMemo(
        () => computeColumnLayout(mappedColumns, cellXOffset, translateX, width, freezeColumns),
        [mappedColumns, cellXOffset, translateX, width, freezeColumns]
    );
    const groupHeaderLevels = enableGroups ? getGroupLevels(mappedColumns) : 0;
    // Рендер, расчёт границ и hit-test должны использовать одну высоту каждого уровня.
    const groupHeaderHeight = React.useMemo(
        () => typeof configuredGroupHeight === "number" && enableGroups
            ? Array.from({ length: groupHeaderLevels }, () => configuredGroupHeight)
            : configuredGroupHeight,
        [configuredGroupHeight, groupHeaderLevels, enableGroups]
    );
    // Слитые группы (rowspan) — единый расчёт регионов для hit-test и bounds, чтобы они
    // совпадали с рендером. Пусто, если групп нет или ни одна группа не помечена span.
    const spannedGroupRegions = React.useMemo(
        () =>
            enableGroups
                ? getSpannedGroupRegions(mappedColumns, groupHeaderLevels, name => getGroupDetails?.(name)?.span === true)
                : [],
        [enableGroups, mappedColumns, groupHeaderLevels, getGroupDetails]
    );
    const totalGroupHeaderHeight = enableGroups ? getTotalGroupHeaderHeight(groupHeaderHeight, mappedColumns) : 0;
    const totalHeaderHeight = headerHeight + totalGroupHeaderHeight;
    const rowAxis = React.useMemo(
        () =>
            computeRowAxis(
                stickyRows,
                rows - freezeTrailingRows,
                cellYOffset,
                translateY,
                totalHeaderHeight,
                height,
                typeof rowHeight === "number" ? () => rowHeight : rowHeight
            ),
        [stickyRows, rows, freezeTrailingRows, cellYOffset, translateY, totalHeaderHeight, height, rowHeight]
    );
    const stickyX = React.useMemo(() => {
        if (!fixedShadowX) return 0;
        // Во время DnD зона считается по переставленным колонкам, как в рендере.
        return dragAndDropState === undefined
            ? columnLayout.axis.pinnedEnd
            : getStickyWidth(mappedColumns, dragAndDropState);
    }, [fixedShadowX, dragAndDropState, columnLayout, mappedColumns]);

    // row: -1 === columnHeader, -2, -3, -4... === groupHeader levels (from top to bottom)
    const getBoundsForItem = React.useCallback(
        (canvas: HTMLCanvasElement, col: number, row: number): Rectangle | undefined => {
            const rect = canvas.getBoundingClientRect();

            if (col >= mappedColumns.length || row >= rows) {
                return undefined;
            }

            const scale = rect.width / width;

            const result = computeBounds(
                col,
                row,
                width,
                height,
                groupHeaderHeight,
                totalHeaderHeight,
                cellXOffset,
                cellYOffset,
                translateX,
                translateY,
                rows,
                freezeColumns,
                freezeTrailingRows,
                mappedColumns,
                rowHeight,
                spannedGroupRegions,
                columnLayout,
                rowAxis
            );

            if (scale !== 1) {
                result.x *= scale;
                result.y *= scale;
                result.width *= scale;
                result.height *= scale;
            }

            result.x += rect.x;
            result.y += rect.y;

            return result;
        },
        [
            width,
            height,
            groupHeaderHeight,
            totalHeaderHeight,
            cellXOffset,
            cellYOffset,
            translateX,
            translateY,
            rows,
            freezeColumns,
            freezeTrailingRows,
            mappedColumns,
            rowHeight,
            spannedGroupRegions,
            columnLayout,
            rowAxis,
        ]
    );

    const getScrollBodyBounds = React.useCallback(
        (canvas: HTMLCanvasElement) => {
            const rect = canvas.getBoundingClientRect();
            const scale = rect.width / width;
            const body = getScrollBodyRange(
                height,
                totalHeaderHeight,
                rowAxis.pinnedCount > 0 ? rowAxis.pinnedEnd : undefined,
                freezeTrailingRows > 0 ? getFreezeTrailingHeight(rows, freezeTrailingRows, rowHeight) : 0
            );
            return { top: rect.y + (body.top + 1) * scale, bottom: rect.y + body.bottom * scale };
        },
        [width, height, totalHeaderHeight, rowAxis, freezeTrailingRows, rows, rowHeight]
    );

    // Блок, задевающий закреплённые или итоговые строки, лежит не в области прокрутки.
    const isBlockInScrollBody = React.useCallback(
        ([fromRow, toRow]: readonly [number, number]) => {
            if (toRow >= rows - freezeTrailingRows) return false;
            if (rowAxis.pinnedCount > 0) {
                for (let row = fromRow; row <= toRow; row++) {
                    if (rowAxis.isPinned(row)) return false;
                }
            }
            return true;
        },
        [rows, freezeTrailingRows, rowAxis]
    );

    // Границы нарисованного содержимого ячейки в координатах страницы. У слитого
    // блока это весь блок, а при прилипании (spanAlign.sticky) его видимая часть,
    // как в drawCells. Клик, наведение и редактор считают координаты от неё.
    const getSpanContentBounds = React.useCallback(
        (canvas: HTMLCanvasElement, cell: InnerGridCell, originCol: number, originRow: number) => {
            const first = getBoundsForItem(canvas, originCol, originRow);
            if (cell.span === undefined && cell.spanRows === undefined) return first;
            const last = getBoundsForItem(canvas, cell.span?.[1] ?? originCol, cell.spanRows?.[1] ?? originRow);
            if (first === undefined || last === undefined) return first;
            const block = {
                x: first.x,
                y: first.y,
                width: last.x + last.width - first.x,
                height: last.y + last.height - first.y,
            };
            const multiRow = cell.spanRows !== undefined && cell.spanRows[1] > cell.spanRows[0];
            if (!multiRow || cell.spanAlign?.sticky !== true) return block;
            // drawCells не считает прилипание у закреплённых строк, блок стоит там, где нарисован.
            if (cell.spanRows !== undefined && !isBlockInScrollBody(cell.spanRows)) {
                return { ...block, height: Math.max(0, block.height) };
            }
            const scale = canvas.getBoundingClientRect().width / width;
            const body = getScrollBodyBounds(canvas);
            // Высота в getBoundsForItem на 1px больше строки, расчёт идёт по настоящей, как в drawCells.
            const box = stickySpanContentBox(
                block.y,
                block.height - scale,
                body.top,
                body.bottom,
                first.height - scale,
                last.height - scale,
                (cell.spanAlign.stickyContentHeight ?? 0) * scale
            );
            return { ...block, y: box.y, height: box.height + scale };
        },
        [getBoundsForItem, getScrollBodyBounds, isBlockInScrollBody, width]
    );

    const getMouseArgsForPosition = React.useCallback(
        (
            canvas: HTMLCanvasElement,
            posX: number,
            posY: number,
            ev?: PointerEvent | MouseEvent | TouchEvent,
            mode: "pointer" | "header-drag" = "pointer"
        ): GridMouseEventArgs => {
            const rect = canvas.getBoundingClientRect();
            const scale = rect.width / width;
            const x = (posX - rect.left) / scale;
            const y = (posY - rect.top) / scale;
            const edgeDetectionBuffer = 5;
            // При переносе край принадлежит ячейке под указателем, даже в зоне ресайза соседа.
            const isResizeEdge = (index: number) =>
                mode === "pointer" &&
                index >= (lockColumns ?? (firstColAccessible ? 0 : 1)) &&
                isResizableColumn(mappedColumns[index], minColumnWidth, maxColumnWidth);

            const effectiveCols = columnLayout.effectiveCols;

            let button = 0;
            let buttons = 0;

            const isMouse =
                (typeof PointerEvent !== "undefined" && ev instanceof PointerEvent && ev.pointerType === "mouse") ||
                (typeof MouseEvent !== "undefined" && ev instanceof MouseEvent);

            const isTouch =
                (typeof PointerEvent !== "undefined" && ev instanceof PointerEvent && ev.pointerType === "touch") ||
                (typeof TouchEvent !== "undefined" && ev instanceof TouchEvent);

            if (isMouse) {
                button = ev.button;
                buttons = ev.buttons;
            }

            // -1 === off right edge
            const col = getColumnIndexForX(x, effectiveCols, translateX);

            // -1: header or above
            // undefined: offbottom
            let row = getRowIndexForY(
                y,
                height,
                enableGroups,
                headerHeight,
                groupHeaderHeight,
                rows,
                rowHeight,
                cellYOffset,
                translateY,
                freezeTrailingRows,
                groupHeaderLevels,
                rowAxis
            );

            // spanGroupHeader: слитая КОЛОНКА — одна ячейка на всю высоту шапки; любое
            // попадание в её групповую зону трактуем как header (-1). Слитая ГРУППА —
            // попадание в её нижние (пустые) групп-уровни трактуем как верхний уровень
            // группы, чтобы hover/click/bounds работали по всей слитой высоте.
            if (enableGroups && row !== undefined && row <= -2 && col >= 0 && col < mappedColumns.length) {
                if (mappedColumns[col].spanGroupHeader === true) {
                    row = -1;
                } else {
                    const region = findSpannedGroupRegion(spannedGroupRegions, col, -2 - row);
                    if (region !== undefined) {
                        row = -2 - region.level;
                    }
                }
            }

            const shiftKey = ev?.shiftKey === true;
            const ctrlKey = ev?.ctrlKey === true;
            const metaKey = ev?.metaKey === true;

            const scrollEdge: GridMouseEventArgs["scrollEdge"] = [
                x < 0 ? -1 : width < x ? 1 : 0,
                y < Math.max(totalHeaderHeight, rowAxis.pinnedEnd) ? -1 : height < y ? 1 : 0,
            ];

            let result: GridMouseEventArgs;
            if (col === -1 || y < 0 || x < 0 || row === undefined || x > width || y > height) {
                const horizontal = x > width ? 1 : x < 0 ? -1 : 0;
                const vertical = y > height ? 1 : y < 0 ? -1 : 0;

                let innerHorizontal: OutOfBoundsRegionAxis = horizontal * 2;
                let innerVertical: OutOfBoundsRegionAxis = vertical * 2;
                if (horizontal === 0)
                    innerHorizontal = col === -1 ? OutOfBoundsRegionAxis.EndPadding : OutOfBoundsRegionAxis.Center;
                if (vertical === 0)
                    innerVertical = row === undefined ? OutOfBoundsRegionAxis.EndPadding : OutOfBoundsRegionAxis.Center;

                let isEdge = false;
                if (
                    innerHorizontal === OutOfBoundsRegionAxis.EndPadding &&
                    innerVertical === OutOfBoundsRegionAxis.Center &&
                    row === -1 &&
                    isResizeEdge(mappedColumns.length - 1)
                ) {
                    const b = getBoundsForItem(canvas, mappedColumns.length - 1, -1);
                    assert(b !== undefined);
                    isEdge = posX < b.x + b.width + edgeDetectionBuffer;
                }

                // This is used to ensure that clicking on the scrollbar doesn't unset the selection.
                // Unfortunately this doesn't work for overlay scrollbars because they are just a broken interaction
                // by design.
                const isMaybeScrollbar =
                    (x > width && x < width + getScrollBarWidth()) || (y > height && y < height + getScrollBarWidth());

                result = {
                    kind: outOfBoundsKind,
                    location: [col !== -1 ? col : x < 0 ? 0 : mappedColumns.length - 1, row ?? rows - 1],
                    region: [innerHorizontal, innerVertical],
                    shiftKey,
                    ctrlKey,
                    metaKey,
                    isEdge,
                    isTouch,
                    button,
                    buttons,
                    scrollEdge,
                    isMaybeScrollbar,
                };
            } else if (row <= -1) {
                let bounds = getBoundsForItem(canvas, col, row);
                assert(bounds !== undefined);

                // Индикатор скрытых колонок: если курсор на полосе, кладём её границу в args
                // (hiddenIndicatorCol) для подсказки и двойного клика. Ресайз перетаскиванием
                // тут работает как обычно. Геометрию берём по колоночной ячейке шапки (ряд -1),
                // а не по групп-ряду: у группы bounds шире, охватывает всю группу.
                let hiddenIndicatorCol: number | undefined;
                let hiddenIndicatorAboveLeaf: number | undefined;
                if (hiddenColumnsIndicator !== undefined) {
                    const colHeaderBounds = row === -1 ? bounds : getBoundsForItem(canvas, col, -1);
                    assert(colHeaderBounds !== undefined);
                    const groupLevels = enableGroups ? getGroupLevels(mappedColumns) : 0;
                    const checkBoundary = (boundary: number, borderX: number) => {
                        const info = normalizeHiddenIndicator(hiddenColumnsIndicator(boundary));
                        if (info.count <= 0) return undefined;
                        // Верх полосы по groupDepth (сколько верхних групп-рядов пропустить).
                        // Зона попадания совпадает с полосой: выше её (в пропущенных групп-рядах)
                        // индикатор не ловим. posY отсчитывается от верха шапки.
                        const topY = getHiddenIndicatorTopY(info.groupDepth, groupHeaderHeight, groupLevels);
                        if (posY < topY) return undefined;
                        const anchor = getHiddenIndicatorAnchor(boundary, mappedColumns.length);
                        const geometry = getHiddenIndicatorXBounds(borderX, anchor);
                        // Зона попадания не уже зоны ресайза, чтобы в узкую полоску было легко попасть.
                        const pad = Math.max(edgeDetectionBuffer - geometry.width / 2, 0);
                        if (posX < geometry.x - pad || posX > geometry.x + geometry.width + pad) return undefined;
                        return { boundary, topY };
                    };
                    const hit =
                        checkBoundary(col, colHeaderBounds.x) ??
                        checkBoundary(col + 1, colHeaderBounds.x + colHeaderBounds.width);
                    if (hit !== undefined) {
                        hiddenIndicatorCol = hit.boundary;
                        // На сколько полоса выступает над листовым рядом (по нему потребитель
                        // ставит подсказку на верх полосы). Ноль значит полоса только в листовом ряду.
                        hiddenIndicatorAboveLeaf = Math.max(0, totalGroupHeaderHeight - hit.topY);
                    }
                }

                // Колонка с resizable: false не отдаёт свою правую грань под ресайз:
                // нет курсора, перетаскивания и автоподбора по двойному клику.
                let isEdge =
                    bounds !== undefined &&
                    bounds.x + bounds.width - posX <= edgeDetectionBuffer &&
                    isResizeEdge(col);

                const previousCol = col - 1;
                if (
                    posX - bounds.x <= edgeDetectionBuffer &&
                    previousCol >= 0 &&
                    isResizeEdge(previousCol)
                ) {
                    isEdge = true;
                    bounds = getBoundsForItem(canvas, previousCol, row);
                    assert(bounds !== undefined);
                    result = {
                        kind: enableGroups && row <= -2 ? groupHeaderKind : headerKind,
                        location: [previousCol, row] as any,
                        bounds: bounds,
                        group: row <= -2 
                            ? (Array.isArray(mappedColumns[previousCol].group) 
                                ? mappedColumns[previousCol].group[-2 - row] ?? ""
                                : (row === -2 ? mappedColumns[previousCol].group ?? "" : ""))
                            : "",
                        isEdge,
                        shiftKey,
                        ctrlKey,
                        metaKey,
                        isTouch,
                        localEventX: posX - bounds.x,
                        localEventY: posY - bounds.y,
                        button,
                        buttons,
                        scrollEdge,
                        hiddenIndicatorCol,
                        hiddenIndicatorAboveLeaf,
                    };
                } else {
                    result = {
                        kind: enableGroups && row <= -2 ? groupHeaderKind : headerKind,
                        group: row <= -2 
                            ? (Array.isArray(mappedColumns[col].group) 
                                ? mappedColumns[col].group[-2 - row] ?? ""
                                : (row === -2 ? mappedColumns[col].group ?? "" : ""))
                            : "",
                        location: [col, row] as any,
                        bounds: bounds,
                        isEdge,
                        shiftKey,
                        ctrlKey,
                        metaKey,
                        isTouch,
                        localEventX: posX - bounds.x,
                        localEventY: posY - bounds.y,
                        button,
                        buttons,
                        scrollEdge,
                        hiddenIndicatorCol,
                        hiddenIndicatorAboveLeaf,
                    };
                }

                // Высокую полосу можно тянуть за ресайз по всей высоте. В групп-рядах
                // (row меньше или равно -2) ресайз обычно не работает, он есть только у
                // листового ряда. Поэтому если курсор на полосе, отдаём грань колонки слева
                // от неё (её правый край и есть полоса), как будто курсор в листовом ряду
                // (-1). Двойной клик по полосе по-прежнему раскрывает промежуток, а одиночное
                // перетаскивание меняет ширину этой левой колонки.
                if (
                    hiddenIndicatorCol !== undefined &&
                    row <= -2 &&
                    hiddenIndicatorCol - 1 >= 0 &&
                    isResizeEdge(hiddenIndicatorCol - 1)
                ) {
                    const resizeTargetCol = hiddenIndicatorCol - 1;
                    const resizeBounds = getBoundsForItem(canvas, resizeTargetCol, -1);
                    if (resizeBounds !== undefined) {
                        result = {
                            kind: headerKind,
                            location: [resizeTargetCol, -1] as any,
                            bounds: resizeBounds,
                            group: "",
                            isEdge: true,
                            shiftKey,
                            ctrlKey,
                            metaKey,
                            isTouch,
                            localEventX: posX - resizeBounds.x,
                            localEventY: posY - resizeBounds.y,
                            button,
                            buttons,
                            scrollEdge,
                            hiddenIndicatorCol,
                            hiddenIndicatorAboveLeaf,
                        };
                    }
                }
            } else {
                // Объединённая ячейка тела (colspan/rowspan/прямоугольник): попадание в любую
                // точку блока трактуем как origin [startCol, startRow], чтобы клик/выделение/
                // редактирование/hover работали по всему блоку. Границы и координаты события
                // считаются от нарисованного содержимого блока.
                const spanCell = getCellContent([col, row]);
                const [cellCol, cellRow] = getSpanOrigin(spanCell, col, row);
                const bounds = getSpanContentBounds(canvas, spanCell, cellCol, cellRow);
                assert(bounds !== undefined);
                const isEdge = bounds !== undefined && bounds.x + bounds.width - posX < edgeDetectionBuffer;

                let isFillHandle = false;
                const drawFill = fillHandle !== false && fillHandle !== undefined;
                if (drawFill && selection.current !== undefined) {
                    const fill =
                        typeof fillHandle === "object"
                            ? { ...DEFAULT_FILL_HANDLE, ...fillHandle }
                            : DEFAULT_FILL_HANDLE;

                    const fillHandleClickSize = fill.size;
                    const half = fillHandleClickSize / 2;

                    const fillHandleLocation = rectBottomRight(selection.current.range);
                    const fillBounds = getBoundsForItem(canvas, fillHandleLocation[0], fillHandleLocation[1]);

                    if (fillBounds !== undefined) {
                        // Handle center sits exactly on the bottom-right corner of the cell.
                        // Offset by half pixel to align with grid lines.
                        const centerX = fillBounds.x + fillBounds.width + fill.offsetX - half + 0.5;
                        const centerY = fillBounds.y + fillBounds.height + fill.offsetY - half + 0.5;

                        // Check if posX and posY are within fillHandleClickSize from handleLogicalCenter
                        isFillHandle =
                            Math.abs(centerX - posX) < fillHandleClickSize &&
                            Math.abs(centerY - posY) < fillHandleClickSize;
                    }
                }

                result = {
                    kind: "cell",
                    location: [cellCol, cellRow],
                    rawLocation: [col, row],
                    bounds: bounds,
                    isEdge,
                    shiftKey,
                    ctrlKey,
                    isFillHandle,
                    metaKey,
                    isTouch,
                    localEventX: posX - bounds.x,
                    localEventY: posY - bounds.y,
                    button,
                    buttons,
                    scrollEdge,
                };
            }
            return result;
        },
        [
            columnLayout,
            rowAxis,
            lockColumns,
            firstColAccessible,
            minColumnWidth,
            maxColumnWidth,
            width,
            mappedColumns,
            translateX,
            height,
            enableGroups,
            headerHeight,
            groupHeaderHeight,
            groupHeaderLevels,
            rows,
            rowHeight,
            cellYOffset,
            translateY,
            freezeTrailingRows,
            getBoundsForItem,
            getSpanContentBounds,
            getCellContent,
            fillHandle,
            selection,
            totalHeaderHeight,
            totalGroupHeaderHeight,
            spannedGroupRegions,
            hiddenColumnsIndicator,
        ]
    );

    const clearResizeHover = React.useCallback(() => {
        resizeHoverPointer.current = undefined;
        setHoveredResizeCol(undefined);
    }, []);

    const updateResizeHover = React.useCallback(
        (args: GridMouseEventArgs, ev: MouseEvent) => {
            const overHeader =
                args.kind === headerKind ||
                (args.kind === outOfBoundsKind &&
                    args.region[0] === OutOfBoundsRegionAxis.EndPadding &&
                    args.region[1] === OutOfBoundsRegionAxis.Center &&
                    args.location[1] === -1);
            if (allowResize !== true || !overHeader || args.isTouch || mouseDown.current || args.buttons !== 0) {
                clearResizeHover();
                return;
            }
            resizeHoverPointer.current = ev;
            setHoveredResizeCol(args.isEdge ? args.location[0] : undefined);
        },
        [allowResize, clearResizeHover]
    );

    // Сдвиг колонок сбрасывает наведение; вертикальная прокрутка положение шапки не меняет.
    React.useLayoutEffect(clearResizeHover, [clearResizeHover, cellXOffset, translateX]);

    // Берём актуальный hit-test, но смена данных и выделения сама по себе не требует замеров DOM.
    const boundsRef = React.useRef(getBoundsForItem);
    const hitTestRef = React.useRef(getMouseArgsForPosition);
    React.useLayoutEffect(() => {
        hitTestRef.current = getMouseArgsForPosition;
        boundsRef.current = getBoundsForItem;
    }, [getMouseArgsForPosition, getBoundsForItem]);
    React.useLayoutEffect(() => {
        const pointer = resizeHoverPointer.current;
        const canvas = ref.current;
        if (allowResize !== true) {
            clearResizeHover();
        } else if (pointer !== undefined && canvas !== null && !isResizing && !mouseDown.current) {
            updateResizeHover(hitTestRef.current(canvas, pointer.clientX, pointer.clientY, pointer), pointer);
        }
    }, [
        columnLayout,
        headerHeight,
        groupHeaderHeight,
        enableGroups,
        hiddenColumnsIndicator,
        lockColumns,
        firstColAccessible,
        minColumnWidth,
        maxColumnWidth,
        isResizing,
        allowResize,
        updateResizeHover,
        clearResizeHover,
    ]);

    useEventListener("blur", clearResizeHover, window, true);
    useEventListener(
        "pointerout",
        ev => {
            if (ev.relatedTarget === null) clearResizeHover();
        },
        windowEventTarget,
        true
    );

    const hoveredOnEdge = allowResize === true && hoveredResizeCol !== undefined;
    const hoverIndicatorCol =
        resizeIndicatorOnHover && hoveredOnEdge && !isDragging && !isFilling ? hoveredResizeCol : undefined;
    const [hoveredItem] = hoveredItemInfo ?? [];

    const enqueueRef = React.useRef<EnqueueCallback>(() => {
        // do nothing
    });
    const hoverInfoRef = React.useRef(hoveredItemInfo);
    hoverInfoRef.current = hoveredItemInfo;

    const [bufferACtx, bufferBCtx] = React.useMemo(() => {
        const a = document.createElement("canvas");
        const b = document.createElement("canvas");
        a.style["display"] = "none";
        a.style["opacity"] = "0";
        a.style["position"] = "fixed";
        b.style["display"] = "none";
        b.style["opacity"] = "0";
        b.style["position"] = "fixed";
        return [a.getContext("2d", { alpha: false }), b.getContext("2d", { alpha: false })];
    }, []);

    React.useLayoutEffect(() => {
        if (bufferACtx === null || bufferBCtx === null) return;
        document.documentElement.append(bufferACtx.canvas);
        document.documentElement.append(bufferBCtx.canvas);
        return () => {
            bufferACtx.canvas.remove();
            bufferBCtx.canvas.remove();
        };
    }, [bufferACtx, bufferBCtx]);

    const renderStateProvider = React.useMemo(() => new RenderStateProvider(), []);

    const maxDPR = enableFirefoxRescaling && scrolling ? 1 : enableSafariRescaling && scrolling ? 2 : 5;
    const minimumCellWidth = experimental?.disableMinimumCellWidth === true ? 1 : 10;
    const lastArgsRef = React.useRef<DrawGridArg | undefined>(undefined);

    const canvasCtx = React.useRef<CanvasRenderingContext2D | null>(null);
    const overlayCtx = React.useRef<CanvasRenderingContext2D | null>(null);

    const draw = React.useCallback(() => {
        const canvas = ref.current;
        const overlay = overlayRef.current;
        if (canvas === null || overlay === null) return;

        if (canvasCtx.current === null) {
            canvasCtx.current = canvas.getContext("2d", { alpha: false });
            canvas.width = 0;
            canvas.height = 0;
        }

        if (overlayCtx.current === null) {
            overlayCtx.current = overlay.getContext("2d", { alpha: false });
            overlay.width = 0;
            overlay.height = 0;
        }

        if (canvasCtx.current === null || overlayCtx.current === null || bufferACtx === null || bufferBCtx === null) {
            return;
        }

        let didOverride = false;
        const overrideCursor = (cursor: React.CSSProperties["cursor"]) => {
            didOverride = true;
            setDrawCursorOverride(cursor);
        };

        const last = lastArgsRef.current;
        const current = {
            headerCanvasCtx: overlayCtx.current,
            canvasCtx: canvasCtx.current,
            bufferACtx,
            bufferBCtx,
            width,
            height,
            cellXOffset,
            cellYOffset,
            translateX: Math.round(translateX),
            translateY: Math.round(translateY),
            mappedColumns,
            enableGroups,
            headerGroups: enableGroups && dragAndDropState === undefined
                ? { levels: groupHeaderLevels, regions: spannedGroupRegions }
                : undefined,
            freezeColumns,
            dragAndDropState,
            theme,
            headerHeight,
            groupHeaderHeight,
            disabledRows: disabledRows ?? CompactSelection.empty(),
            rowHeight,
            verticalBorder,
            horizontalBorder,
            getCellBorder,
            hiddenColumnsIndicator,
            isResizing,
            resizeCol,
            hoveredResizeCol: hoverIndicatorCol,
            isFocused,
            selection,
            fillHandle,
            drawCellCallback,
            hasAppendRow,
            overrideCursor,
            maxScaleFactor: maxDPR,
            enableLowDprHairline: experimental?.enableLowDprHairline === true,
            freezeTrailingRows,
            stickyRows,
            rows,
            drawFocus: drawFocusRing,
            editorOpen,
            getCellContent,
            getGroupDetails: getGroupDetails ?? defaultGroupDetails,
            getRowThemeOverride,
            drawHeaderCallback,
            drawGroupHeaderCallback,
            prelightCells,
            highlightRegions,
            imageLoader,
            lastBlitData,
            damage: damageRegion.current,
            hoverValues: hoverValues.current,
            hoverInfo: hoverInfoRef.current,
            spriteManager,
            scrolling,
            hyperWrapping: experimental?.hyperWrapping ?? false,
            touchMode: lastWasTouch,
            enqueue: enqueueRef.current,
            renderStateProvider,
            renderStrategy: experimental?.renderStrategy ?? (browserIsSafari.value ? "double-buffer" : "single-buffer"),
            getCellRenderer,
            minimumCellWidth,
            resizeIndicator,
            onFrameDrawn: experimental?.onFrameDrawn,
        };

        // This confusing bit of code due to some poor design. Long story short, the damage property is only used
        // with what is effectively the "last args" for the last normal draw anyway. We don't want the drawing code
        // to look at this and go "shit dawg, nothing changed" so we force it to draw frash, but the damage restricts
        // the draw anyway.
        //
        // Dear future Jason, I'm sorry. It was expedient, it worked, and had almost zero perf overhead. THe universe
        // basically made me do it. What choice did I have?
        if (current.damage === undefined) {
            lastArgsRef.current = current;
            drawGrid(current, last);
        } else {
            drawGrid(current, undefined);
        }

        // don't reset on damage events
        if (!didOverride && (current.damage === undefined || current.damage.has(hoverInfoRef?.current?.[0]))) {
            setDrawCursorOverride(undefined);
        }
    }, [
        bufferACtx,
        bufferBCtx,
        width,
        height,
        cellXOffset,
        cellYOffset,
        translateX,
        translateY,
        mappedColumns,
        enableGroups,
        groupHeaderLevels,
        spannedGroupRegions,
        freezeColumns,
        dragAndDropState,
        theme,
        headerHeight,
        groupHeaderHeight,
        disabledRows,
        rowHeight,
        verticalBorder,
        horizontalBorder,
        getCellBorder,
        hiddenColumnsIndicator,
        isResizing,
        hoverIndicatorCol,
        hasAppendRow,
        resizeCol,
        isFocused,
        selection,
        fillHandle,
        freezeTrailingRows,
        stickyRows,
        rows,
        drawFocusRing,
        editorOpen,
        maxDPR,
        getCellContent,
        getGroupDetails,
        getRowThemeOverride,
        drawCellCallback,
        drawHeaderCallback,
        drawGroupHeaderCallback,
        prelightCells,
        highlightRegions,
        imageLoader,
        spriteManager,
        scrolling,
        experimental?.hyperWrapping,
        experimental?.renderStrategy,
        experimental?.enableLowDprHairline,
        experimental?.onFrameDrawn,
        lastWasTouch,
        renderStateProvider,
        getCellRenderer,
        minimumCellWidth,
        resizeIndicator,
    ]);

    const lastDrawRef = React.useRef(draw);
    React.useLayoutEffect(() => {
        draw();
        lastDrawRef.current = draw;
    }, [draw]);

    React.useLayoutEffect(() => {
        const fn = async () => {
            if (document?.fonts?.ready === undefined) return;
            await document.fonts.ready;
            lastArgsRef.current = undefined;
            lastDrawRef.current();
        };
        void fn();
    }, []);

    const damageInternal = React.useCallback((locations: CellSet) => {
        damageRegion.current = locations;
        lastDrawRef.current();
        damageRegion.current = undefined;
    }, []);

    const enqueue = useAnimationQueue(damageInternal);
    enqueueRef.current = enqueue;

    const damage = React.useCallback(
        (cells: DamageUpdateList) => {
            damageInternal(new CellSet(cells.map(x => x.cell)));
        },
        [damageInternal]
    );

    imageLoader.setCallback(damageInternal);

    const [overFill, setOverFill] = React.useState(false);

    const [hCol, hRow] = hoveredItem ?? [];
    const headerHovered =
        hCol !== undefined &&
        hRow === -1 &&
        hCol >= 0 &&
        hCol < mappedColumns.length &&
        mappedColumns[hCol].headerRowMarkerDisabled !== true;
    const groupHeaderHovered = hCol !== undefined && hRow !== undefined && hRow <= -2;
    let clickableInnerCellHovered = false;
    let editableBoolHovered = false;
    let cursorOverride: React.CSSProperties["cursor"] | undefined = drawCursorOverride;
    if (cursorOverride === undefined && hCol !== undefined && hRow !== undefined && hRow > -1 && hRow < rows) {
        const cell = getCellContent([hCol, hRow], true);
        clickableInnerCellHovered =
            cell.kind === InnerGridCellKind.NewRow ||
            (cell.kind === InnerGridCellKind.Marker && cell.markerKind !== "number");
        editableBoolHovered = cell.kind === GridCellKind.Boolean && booleanCellIsEditable(cell);
        cursorOverride = cell.cursor;
    }
    const cursor = isDragging
        ? "grabbing"
        : hoveredOnEdge || isResizing
          ? "col-resize"
          : overFill || isFilling
            ? "crosshair"
            : cursorOverride !== undefined
              ? cursorOverride
              : headerHovered || clickableInnerCellHovered || editableBoolHovered || groupHeaderHovered
                ? "pointer"
                : "default";

    const style = React.useMemo(
        () => ({
            // width,
            // height,
            contain: "strict",
            display: "block",
            cursor,
        }),
        [cursor]
    );

    const lastSetCursor = React.useRef<typeof cursor>("default");
    const target = eventTargetRef?.current;
    if (target !== null && target !== undefined && lastSetCursor.current !== style.cursor) {
        // because we have an event target we need to set its cursor instead.
        target.style.cursor = lastSetCursor.current = style.cursor;
    }

    const groupHeaderActionForEvent = React.useCallback(
        (group: string, bounds: Rectangle, localEventX: number, localEventY: number) => {
            if (getGroupDetails === undefined) return undefined;
            const groupDesc = getGroupDetails(group);
            if (groupDesc.actions !== undefined) {
                const boxes = getActionBoundsForGroup(bounds, groupDesc.actions);
                for (const [i, box] of boxes.entries()) {
                    if (pointInRect(box, localEventX + bounds.x, localEventY + box.y)) {
                        return groupDesc.actions[i];
                    }
                }
            }
            return undefined;
        },
        [getGroupDetails]
    );

    const isOverHeaderElement = React.useCallback(
        (
            canvas: HTMLCanvasElement,
            col: number,
            clientX: number,
            clientY: number
        ):
            | {
                  area: "menu" | "indicator";
                  bounds: Rectangle;
              }
            | undefined => {
            const header = mappedColumns[col];

            if (!isDragging && !isResizing && !hoveredOnEdge) {
                const headerBounds = getBoundsForItem(canvas, col, -1);
                assert(headerBounds !== undefined);
                const headerLayout = computeHeaderLayout(
                    undefined,
                    header,
                    headerBounds.x,
                    headerBounds.y,
                    headerBounds.width,
                    headerBounds.height,
                    theme,
                    direction(header.title) === "rtl"
                );
                if (
                    header.hasMenu === true &&
                    headerLayout.menuBounds !== undefined &&
                    pointInRect(headerLayout.menuBounds, clientX, clientY)
                ) {
                    return {
                        area: "menu",
                        bounds: headerLayout.menuBounds,
                    };
                } else if (
                    header.indicatorIcon !== undefined &&
                    headerLayout.indicatorIconBounds !== undefined &&
                    pointInRect(headerLayout.indicatorIconBounds, clientX, clientY)
                ) {
                    return {
                        area: "indicator",
                        bounds: headerLayout.indicatorIconBounds,
                    };
                }
            }
            return undefined;
        },
        [mappedColumns, getBoundsForItem, hoveredOnEdge, isDragging, isResizing, theme]
    );

    const headerDrag = useHeaderDrag(() => ({
        config: experimental?.headerDrag,
        resetPointer: () => {
            mouseDown.current = false;
            downPosition.current = undefined;
            lastUpTime.current = 0;
        },
        frame: lastArgsRef.current,
        canvas: ref.current,
        header: overlayRef.current,
        scroller: eventTargetRef?.current ?? null,
        hit: (canvas, x, y) => getMouseArgsForPosition(canvas, x, y, undefined, "header-drag"),
        bounds: getBoundsForItem,
        columns: mappedColumns,
        visibleColumns: columnLayout.effectiveCols,
        width,
        pinnedWidth: columnLayout.axis.pinnedEnd,
        headerHeight: totalHeaderHeight,
        background: theme.bgCell,
        accent: theme.resizeIndicatorColor ?? theme.accentColor,
    }));
    const downTime = React.useRef(0);
    const downPosition = React.useRef<Item | undefined>(undefined);
    const onPointerDown = React.useCallback(
        (ev: PointerEvent) => {
            const canvas = ref.current;
            const eventTarget = eventTargetRef?.current;
            if (canvas === null || (ev.target !== canvas && ev.target !== eventTarget)) return;
            if (headerDrag.foreign(ev)) return;
            headerDrag.resetIgnoredUp();
            mouseDown.current = true;
            clearResizeHover();

            const clientX = ev.clientX;
            const clientY = ev.clientY;

            if (ev.target === eventTarget && eventTarget !== null) {
                const bounds = eventTarget.getBoundingClientRect();
                if (clientX > bounds.right || clientY > bounds.bottom) return;
            }

            const args = getMouseArgsForPosition(canvas, clientX, clientY, ev);
            downPosition.current = args.location;

            if (args.isTouch) {
                downTime.current = Date.now();
            }
            if (lastWasTouchRef.current !== args.isTouch) {
                setLastWasTouch(args.isTouch);
            }

            if (
                args.kind === headerKind &&
                isOverHeaderElement(canvas, args.location[0], clientX, clientY) !== undefined
            ) {
                return;
            } else if (args.kind === groupHeaderKind) {
                const action = groupHeaderActionForEvent(args.group, args.bounds, args.localEventX, args.localEventY);
                if (action !== undefined) {
                    return;
                }
            }

            if (!headerDrag.down(ev, args, onMouseDown)) onMouseDown?.(args);
            if (
                !args.isTouch &&
                isDraggable !== true &&
                isDraggable !== args.kind &&
                args.button < 3 &&
                args.button !== 1
            ) {
                // preventing default in touch events stops scroll
                ev.preventDefault();
            }
        },
        [
            eventTargetRef,
            isDraggable,
            getMouseArgsForPosition,
            groupHeaderActionForEvent,
            isOverHeaderElement,
            headerDrag,
            onMouseDown,
            clearResizeHover,
        ]
    );
    useEventListener("pointerdown", onPointerDown, windowEventTarget, false);

    const lastUpTime = React.useRef(0);

    const onPointerUp = React.useCallback(
        (ev: PointerEvent) => {
            if (headerDrag.foreign(ev)) return;
            if (headerDrag.up(ev)) {
                mouseDown.current = false;
                downPosition.current = undefined;
                lastUpTime.current = 0;
                return;
            }
            const lastUpTimeValue = lastUpTime.current;
            lastUpTime.current = Date.now();
            const canvas = ref.current;
            mouseDown.current = false;
            if (onMouseUp === undefined || canvas === null) return;
            const eventTarget = eventTargetRef?.current;

            const isOutside = ev.target !== canvas && ev.target !== eventTarget;
            const clientX = ev.clientX;
            const clientY = ev.clientY;
            const canCancel = ev.pointerType === "mouse" ? ev.button < 3 : true;

            let args = getMouseArgsForPosition(canvas, clientX, clientY, ev);
            if (isOutside) {
                clearResizeHover();
            } else {
                updateResizeHover(args, ev);
            }

            if (args.isTouch && downTime.current !== 0 && Date.now() - downTime.current > 500) {
                args = {
                    ...args,
                    isLongTouch: true,
                };
            }

            if (lastUpTimeValue !== 0 && Date.now() - lastUpTimeValue < (args.isTouch ? 1000 : 500)) {
                args = {
                    ...args,
                    isDoubleClick: true,
                };
            }

            if (lastWasTouchRef.current !== args.isTouch) {
                setLastWasTouch(args.isTouch);
            }

            if (!isOutside && ev.cancelable && canCancel) {
                ev.preventDefault();
            }

            const [col] = args.location;
            const headerBounds = isOverHeaderElement(canvas, col, clientX, clientY);
            if (args.kind === headerKind && headerBounds !== undefined) {
                if (args.button !== 0 || downPosition.current?.[0] !== col || downPosition.current?.[1] !== -1) {
                    // force outside so that click will not process
                    onMouseUp(args, true);
                }
                return;
            } else if (args.kind === groupHeaderKind) {
                const action = groupHeaderActionForEvent(args.group, args.bounds, args.localEventX, args.localEventY);
                if (action !== undefined) {
                    if (args.button === 0) {
                        action.onClick(args);
                    }
                    return;
                }
            }

            onMouseUp(args, isOutside);
        },
        [
            headerDrag,
            onMouseUp,
            eventTargetRef,
            getMouseArgsForPosition,
            isOverHeaderElement,
            groupHeaderActionForEvent,
            updateResizeHover,
            clearResizeHover,
        ]
    );
    useEventListener("pointerup", onPointerUp, windowEventTarget, false);

    const onClickImpl = React.useCallback(
        (ev: MouseEvent | TouchEvent) => {
            const canvas = ref.current;
            if (canvas === null) return;
            const eventTarget = eventTargetRef?.current;

            const isOutside = ev.target !== canvas && ev.target !== eventTarget;

            let clientX: number;
            let clientY: number;
            let canCancel = true;
            if (ev instanceof MouseEvent) {
                clientX = ev.clientX;
                clientY = ev.clientY;
                canCancel = ev.button < 3;
            } else {
                clientX = ev.changedTouches[0].clientX;
                clientY = ev.changedTouches[0].clientY;
            }

            const args = getMouseArgsForPosition(canvas, clientX, clientY, ev);

            if (lastWasTouchRef.current !== args.isTouch) {
                setLastWasTouch(args.isTouch);
            }

            if (!isOutside && ev.cancelable && canCancel) {
                ev.preventDefault();
            }

            const [col] = args.location;
            if (args.kind === headerKind) {
                const headerBounds = isOverHeaderElement(canvas, col, clientX, clientY);
                if (
                    headerBounds !== undefined &&
                    args.button === 0 &&
                    downPosition.current?.[0] === col &&
                    downPosition.current?.[1] === -1
                ) {
                    if (headerBounds.area === "menu") {
                        onHeaderMenuClick?.(col, headerBounds.bounds);
                    } else if (headerBounds.area === "indicator") {
                        onHeaderIndicatorClick?.(col, headerBounds.bounds);
                    }
                }
            }
        },
        [eventTargetRef, getMouseArgsForPosition, isOverHeaderElement, onHeaderMenuClick, onHeaderIndicatorClick]
    );
    useEventListener("click", onClickImpl, windowEventTarget, false);

    const onContextMenuImpl = React.useCallback(
        (ev: MouseEvent) => {
            const canvas = ref.current;
            const eventTarget = eventTargetRef?.current;
            if (canvas === null || (ev.target !== canvas && ev.target !== eventTarget)) return;
            if (headerDrag.active()) {
                ev.preventDefault();
                return;
            }
            if (onContextMenu === undefined) return;
            const args = getMouseArgsForPosition(canvas, ev.clientX, ev.clientY, ev);
            onContextMenu(args, () => {
                if (ev.cancelable) ev.preventDefault();
            });
        },
        [eventTargetRef, getMouseArgsForPosition, headerDrag, onContextMenu]
    );
    useEventListener("contextmenu", onContextMenuImpl, eventTargetRef?.current ?? null, false);

    const onAnimationFrame = React.useCallback<StepCallback>(values => {
        damageRegion.current = new CellSet(values.map(x => x.item));
        hoverValues.current = values;
        lastDrawRef.current();
        damageRegion.current = undefined;
    }, []);

    const animManagerValue = React.useMemo(() => new AnimationManager(onAnimationFrame), [onAnimationFrame]);
    const animationManager = React.useRef(animManagerValue);
    animationManager.current = animManagerValue;
    React.useLayoutEffect(() => {
        const am = animationManager.current;
        if (hoveredItem === undefined || hoveredItem[1] < 0) {
            am.setHovered(hoveredItem);
            return;
        }
        const cell = getCellContent(hoveredItem as [number, number], true);
        const r = getCellRenderer(cell);
        const cellNeedsHover =
            (r === undefined && cell.kind === GridCellKind.Custom) ||
            (r?.needsHover !== undefined && (typeof r.needsHover === "boolean" ? r.needsHover : r.needsHover(cell)));
        am.setHovered(cellNeedsHover ? hoveredItem : undefined);
    }, [getCellContent, getCellRenderer, hoveredItem]);

    const hoveredRef = React.useRef<GridMouseEventArgs | undefined>(undefined);
    const onPointerMove = React.useCallback(
        (ev: MouseEvent) => {
            const canvas = ref.current;
            if (canvas === null) return;

            const eventTarget = eventTargetRef?.current;
            if (headerDrag.move(ev)) return;
            const isIndirect = ev.target !== canvas && ev.target !== eventTarget;

            const args = getMouseArgsForPosition(canvas, ev.clientX, ev.clientY, ev);
            if (args.kind !== "out-of-bounds" && isIndirect && !mouseDown.current && !args.isTouch) {
                // we are obscured by something else, so we want to not register events if we are not doing anything
                // important already
                clearResizeHover();
                return;
            }
            if (isIndirect) clearResizeHover();
            else updateResizeHover(args, ev);

            // the point here is not to trigger re-renders every time the mouse moves over a cell
            // that doesn't care about the mouse positon.
            const maybeSetHoveredInfo = (newVal: typeof hoveredItemInfo, needPosition: boolean) => {
                setHoveredItemInfo(cv => {
                    if (cv === newVal) return cv;
                    if (
                        cv?.[0][0] === newVal?.[0][0] &&
                        cv?.[0][1] === newVal?.[0][1] &&
                        ((cv?.[1][0] === newVal?.[1][0] && cv?.[1][1] === newVal?.[1][1]) || !needPosition)
                    ) {
                        return cv;
                    }
                    return newVal;
                });
            };

            if (!mouseEventArgsAreEqual(args, hoveredRef.current)) {
                setDrawCursorOverride(undefined);
                const newInfo: typeof hoverInfoRef.current =
                    args.kind === outOfBoundsKind ? undefined : [args.location, [args.localEventX, args.localEventY]];
                // Ссылку обновляем до onItemHovered, как в ветке ниже для той же ячейки:
                // ре-рендер со стейтом придёт позже, а обработчик может синхронно вызвать
                // damage/updateCells, и тогда прежняя ячейка рисовалась бы с уже устаревшими
                // координатами курсора, а новая без них.
                hoverInfoRef.current = newInfo;
                onItemHovered?.(args);
                maybeSetHoveredInfo(newInfo, true);
                hoveredRef.current = args;
            } else if (args.kind === "cell" || args.kind === headerKind || args.kind === groupHeaderKind) {
                let needsDamageCell = false;
                let needsHoverPosition = true;

                if (args.kind === "cell") {
                    const toCheck = getCellContent(args.location);
                    const rendererNeeds = getCellRenderer(toCheck)?.needsHoverPosition;
                    // custom cells we will assume need the position if they don't explicitly say they don't, everything
                    // else we will assume doesn't need it.
                    needsHoverPosition = rendererNeeds ?? toCheck.kind === GridCellKind.Custom;
                    needsDamageCell = needsHoverPosition;
                } else {
                    needsDamageCell = true;
                }

                const newInfo: typeof hoverInfoRef.current = [args.location, [args.localEventX, args.localEventY]];
                maybeSetHoveredInfo(newInfo, needsHoverPosition);
                hoverInfoRef.current = newInfo;
                if (needsDamageCell) {
                    damageInternal(new CellSet(args.kind === "cell" ? hoverDamageItems(args) : [args.location]));
                }
            }

            setOverFill(args.kind === "cell" && args.isFillHandle);

            onMouseMoveRaw?.(ev);
            onMouseMove(args);
        },
        [
            eventTargetRef,
            getMouseArgsForPosition,
            headerDrag,
            onMouseMoveRaw,
            onMouseMove,
            onItemHovered,
            getCellContent,
            getCellRenderer,
            damageInternal,
            updateResizeHover,
            clearResizeHover,
        ]
    );
    useEventListener("pointermove", onPointerMove, windowEventTarget, true);

    const onKeyDownImpl = React.useCallback(
        (event: React.KeyboardEvent<HTMLCanvasElement>) => {
            if (headerDrag.active()) {
                event.preventDefault();
                event.stopPropagation();
                return;
            }
            const canvas = ref.current;
            if (canvas === null) return;

            const keyboardMove = experimental?.headerDrag?.onKeyboardMove;
            if (
                keyboardMove &&
                event.altKey &&
                !event.ctrlKey &&
                !event.metaKey &&
                !event.shiftKey &&
                event.code === "KeyM"
            ) {
                event.preventDefault();
                event.stopPropagation();
                if (!event.repeat && !mouseDown.current) {
                    const selected = selection.current?.cell[0];
                    keyboardMove({
                        current: selected === undefined ? undefined : mappedColumns[selected]?.id,
                        columns: mappedColumns.flatMap((column, index) =>
                            column.sticky || column.id === undefined ? [] : [{ key: column.id, index }]
                        ),
                        bounds: (index, row) => boundsRef.current(canvas, index, row),
                    });
                }
                return;
            }

            let bounds: Rectangle | undefined;
            let location: Item | undefined = undefined;
            if (selection.current !== undefined) {
                bounds = getBoundsForItem(canvas, selection.current.cell[0], selection.current.cell[1]);
                location = selection.current.cell;
            }

            onKeyDown?.({
                bounds,
                stopPropagation: () => event.stopPropagation(),
                preventDefault: () => event.preventDefault(),
                cancel: () => undefined,
                ctrlKey: event.ctrlKey,
                metaKey: event.metaKey,
                shiftKey: event.shiftKey,
                altKey: event.altKey,
                key: event.key,
                keyCode: event.keyCode,
                rawEvent: event,
                location,
            });
        },
        [onKeyDown, headerDrag, selection, getBoundsForItem, experimental?.headerDrag?.onKeyboardMove, mappedColumns]
    );

    const onKeyUpImpl = React.useCallback(
        (event: React.KeyboardEvent<HTMLCanvasElement>) => {
            if (headerDrag.active()) {
                event.preventDefault();
                event.stopPropagation();
                return;
            }
            const canvas = ref.current;
            if (canvas === null) return;

            let bounds: Rectangle | undefined;
            let location: Item | undefined = undefined;
            if (selection.current !== undefined) {
                bounds = getBoundsForItem(canvas, selection.current.cell[0], selection.current.cell[1]);
                location = selection.current.cell;
            }

            onKeyUp?.({
                bounds,
                stopPropagation: () => event.stopPropagation(),
                preventDefault: () => event.preventDefault(),
                cancel: () => undefined,
                ctrlKey: event.ctrlKey,
                metaKey: event.metaKey,
                shiftKey: event.shiftKey,
                altKey: event.altKey,
                key: event.key,
                keyCode: event.keyCode,
                rawEvent: event,
                location,
            });
        },
        [onKeyUp, headerDrag, selection, getBoundsForItem]
    );

    const refImpl = React.useCallback(
        (instance: HTMLCanvasElement | null) => {
            ref.current = instance;
            if (canvasRef !== undefined) {
                canvasRef.current = instance;
            }

            if (experimental?.eventTarget) {
                windowEventTargetRef.current = experimental.eventTarget;
            } else if (instance === null) {
                windowEventTargetRef.current = window;
            } else {
                const docRoot = instance.getRootNode();

                if (docRoot === document) windowEventTargetRef.current = window;
                windowEventTargetRef.current = docRoot as any;
            }
        },
        [canvasRef, experimental?.eventTarget]
    );

    const onDragStartImpl = React.useCallback(
        (event: DragEvent) => {
            const canvas = ref.current;
            if (canvas === null || headerDrag.active() || isDraggable === false || isResizing) {
                event.preventDefault();
                return;
            }

            let dragMime: string | undefined;
            let dragData: string | undefined;

            const args = getMouseArgsForPosition(canvas, event.clientX, event.clientY);

            if (isDraggable !== true && args.kind !== isDraggable) {
                event.preventDefault();
                return;
            }

            const setData = (mime: string, payload: string) => {
                dragMime = mime;
                dragData = payload;
            };

            let dragImage: Element | undefined;
            let dragImageX: number | undefined;
            let dragImageY: number | undefined;
            const setDragImage = (image: Element, x: number, y: number) => {
                dragImage = image;
                dragImageX = x;
                dragImageY = y;
            };

            let prevented = false;

            onDragStart?.({
                ...args,
                setData,
                setDragImage,
                preventDefault: () => (prevented = true),
                defaultPrevented: () => prevented,
            });
            if (!prevented && dragMime !== undefined && dragData !== undefined && event.dataTransfer !== null) {
                event.dataTransfer.setData(dragMime, dragData);
                event.dataTransfer.effectAllowed = "copyLink";

                if (dragImage !== undefined && dragImageX !== undefined && dragImageY !== undefined) {
                    event.dataTransfer.setDragImage(dragImage, dragImageX, dragImageY);
                } else {
                    const [col, row] = args.location;
                    if (row !== undefined) {
                        const offscreen = document.createElement("canvas");
                        const boundsForDragTarget = getBoundsForItem(canvas, col, row);

                        assert(boundsForDragTarget !== undefined);
                        const dpr = Math.ceil(window.devicePixelRatio ?? 1);
                        offscreen.width = boundsForDragTarget.width * dpr;
                        offscreen.height = boundsForDragTarget.height * dpr;

                        const ctx = offscreen.getContext("2d");
                        if (ctx !== null) {
                            ctx.scale(dpr, dpr);
                            ctx.textBaseline = "middle";
                            if (row === -1) {
                                ctx.font = theme.headerFontFull;
                                ctx.fillStyle = theme.bgHeader;
                                ctx.fillRect(0, 0, offscreen.width, offscreen.height);
                                drawHeader(
                                    ctx,
                                    0,
                                    0,
                                    boundsForDragTarget.width,
                                    boundsForDragTarget.height,
                                    mappedColumns[col],
                                    false,
                                    theme,
                                    false,
                                    undefined,
                                    undefined,
                                    false,
                                    0,
                                    spriteManager,
                                    drawHeaderCallback,
                                    false
                                );
                            } else {
                                ctx.font = theme.baseFontFull;
                                ctx.fillStyle = theme.bgCell;
                                ctx.fillRect(0, 0, offscreen.width, offscreen.height);
                                drawCell(
                                    ctx,
                                    getCellContent([col, row]),
                                    0,
                                    row,
                                    false,
                                    false,
                                    0,
                                    0,
                                    boundsForDragTarget.width,
                                    boundsForDragTarget.height,
                                    false,
                                    theme,
                                    theme.bgCell,
                                    imageLoader,
                                    spriteManager,
                                    1,
                                    undefined,
                                    false,
                                    0,
                                    undefined,
                                    undefined,
                                    undefined,
                                    renderStateProvider,
                                    getCellRenderer,
                                    () => undefined
                                );
                            }
                        }

                        offscreen.style.left = "-100%";
                        offscreen.style.position = "absolute";
                        offscreen.style.width = `${boundsForDragTarget.width}px`;
                        offscreen.style.height = `${boundsForDragTarget.height}px`;

                        document.body.append(offscreen);

                        event.dataTransfer.setDragImage(
                            offscreen,
                            boundsForDragTarget.width / 2,
                            boundsForDragTarget.height / 2
                        );

                        window.setTimeout(() => {
                            offscreen.remove();
                        }, 0);
                    }
                }
            } else {
                event.preventDefault();
            }
        },
        [
            isDraggable,
            isResizing,
            headerDrag,
            getMouseArgsForPosition,
            onDragStart,
            getBoundsForItem,
            theme,
            mappedColumns,
            spriteManager,
            drawHeaderCallback,
            getCellContent,
            imageLoader,
            renderStateProvider,
            getCellRenderer,
        ]
    );
    useEventListener("dragstart", onDragStartImpl, eventTargetRef?.current ?? null, false, false);

    const activeDropTarget = React.useRef<Item | undefined>(undefined);

    const onDragOverImpl = React.useCallback(
        (event: DragEvent) => {
            const canvas = ref.current;
            if (onDrop !== undefined) {
                // Need to preventDefault to allow drop
                event.preventDefault();
            }

            if (canvas === null || onDragOverCell === undefined) {
                return;
            }

            const args = getMouseArgsForPosition(canvas, event.clientX, event.clientY);

            const [rawCol, row] = args.location;
            const col = rawCol - (firstColAccessible ? 0 : 1);
            const [activeCol, activeRow] = activeDropTarget.current ?? [];

            if (activeCol !== col || activeRow !== row) {
                activeDropTarget.current = [col, row];
                onDragOverCell([col, row], event.dataTransfer);
            }
        },
        [firstColAccessible, getMouseArgsForPosition, onDragOverCell, onDrop]
    );
    useEventListener("dragover", onDragOverImpl, eventTargetRef?.current ?? null, false, false);

    const onDragEndImpl = React.useCallback(() => {
        activeDropTarget.current = undefined;
        onDragEnd?.();
    }, [onDragEnd]);
    useEventListener("dragend", onDragEndImpl, eventTargetRef?.current ?? null, false, false);

    const onDropImpl = React.useCallback(
        (event: DragEvent) => {
            const canvas = ref.current;
            if (canvas === null || onDrop === undefined) {
                return;
            }

            // Default can mess up sometimes.
            event.preventDefault();

            const args = getMouseArgsForPosition(canvas, event.clientX, event.clientY);

            const [rawCol, row] = args.location;
            const col = rawCol - (firstColAccessible ? 0 : 1);

            onDrop([col, row], event.dataTransfer);
        },
        [firstColAccessible, getMouseArgsForPosition, onDrop]
    );
    useEventListener("drop", onDropImpl, eventTargetRef?.current ?? null, false, false);

    const onDragLeaveImpl = React.useCallback(() => {
        onDragLeave?.();
    }, [onDragLeave]);
    useEventListener("dragleave", onDragLeaveImpl, eventTargetRef?.current ?? null, false, false);

    const selectionRef = React.useRef(selection);
    selectionRef.current = selection;
    const focusRef = React.useRef<HTMLElement | null>(null);
    const focusElement = React.useCallback(
        (el: HTMLElement | null) => {
            // We don't want to steal the focus if we don't currently own the focus.
            if (ref.current === null || !ref.current.contains(document.activeElement)) return;
            if (el === null && selectionRef.current.current !== undefined) {
                canvasRef?.current?.focus({
                    preventScroll: true,
                });
            } else if (el !== null) {
                el.focus({
                    preventScroll: true,
                });
            }
            focusRef.current = el;
        },
        [canvasRef]
    );

    React.useImperativeHandle(
        forwardedRef,
        () => ({
            focus: () => {
                const el = focusRef.current;
                // The element in the ref may have been removed however our callback method ref
                // won't see the removal so bad things happen. Checking to see if the element is
                // no longer attached is enough to resolve the problem. In the future this
                // should be replaced with something much more robust.
                if (el === null || !document.contains(el)) {
                    canvasRef?.current?.focus({
                        preventScroll: true,
                    });
                } else {
                    el.focus({
                        preventScroll: true,
                    });
                }
            },
            getBounds: (col?: number, row?: number) => {
                if (canvasRef === undefined || canvasRef.current === null) {
                    return undefined;
                }

                return getBoundsForItem(canvasRef.current, col ?? 0, row ?? -1);
            },
            getContentBounds: (col: number, row: number) => {
                if (canvasRef === undefined || canvasRef.current === null) {
                    return undefined;
                }
                const cell = getCellContent([col, row]);
                const [originCol, originRow] = getSpanOrigin(cell, col, row);
                return getSpanContentBounds(canvasRef.current, cell, originCol, originRow);
            },
            getScrollBodyBounds: (spanRows: readonly [number, number]) => {
                if (canvasRef === undefined || canvasRef.current === null || !isBlockInScrollBody(spanRows)) {
                    return undefined;
                }
                return getScrollBodyBounds(canvasRef.current);
            },
            damage,
            getMouseArgsForPosition: (posX: number, posY: number, ev?: MouseEvent | TouchEvent) => {
                if (canvasRef === undefined || canvasRef.current === null) {
                    return undefined;
                }

                return getMouseArgsForPosition(canvasRef.current, posX, posY, ev);
            },
        }),
        [
            canvasRef,
            damage,
            getBoundsForItem,
            getMouseArgsForPosition,
            getCellContent,
            getSpanContentBounds,
            getScrollBodyBounds,
            isBlockInScrollBody,
        ]
    );

    const lastFocusedSubdomNode = React.useRef<Item | undefined>(undefined);

    const accessibilityTree = useDebouncedMemo(
        () => {
            if (width < 50 || experimental?.disableAccessibilityTree === true) return null;
            let effectiveCols = computeColumnLayout(
                remapForDnDState(mappedColumns, dragAndDropState),
                cellXOffset,
                translateX,
                width,
                freezeColumns
            ).effectiveCols;
            const colOffset = firstColAccessible ? 0 : -1;
            if (!firstColAccessible && effectiveCols[0]?.sourceIndex === 0) {
                effectiveCols = effectiveCols.slice(1);
            }

            const [fCol, fRow] = selection.current?.cell ?? [];
            const range = selection.current?.range;

            const visibleCols = effectiveCols.map(c => c.sourceIndex);
            const visibleRows = makeRange(cellYOffset, Math.min(rows, cellYOffset + accessibilityHeight));

            // Maintain focus within grid if we own it but focused cell is outside visible viewport
            // and not rendered.
            if (
                fCol !== undefined &&
                fRow !== undefined &&
                !(visibleCols.includes(fCol) && visibleRows.includes(fRow))
            ) {
                focusElement(null);
            }

            return (
                <table
                    key="access-tree"
                    role="grid"
                    aria-rowcount={rows + 1}
                    aria-multiselectable="true"
                    aria-colcount={mappedColumns.length + colOffset}>
                    <thead role="rowgroup">
                        <tr role="row" aria-rowindex={1}>
                            {effectiveCols.map(c => (
                                <th
                                    role="columnheader"
                                    aria-selected={selection.columns.hasIndex(c.sourceIndex)}
                                    aria-colindex={c.sourceIndex + 1 + colOffset}
                                    tabIndex={-1}
                                    onFocus={e => {
                                        if (e.target === focusRef.current) return;
                                        return onCellFocused?.([c.sourceIndex, -1]);
                                    }}
                                    key={c.sourceIndex}>
                                    {c.title}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody role="rowgroup">
                        {visibleRows.map(row => (
                            <tr
                                role="row"
                                aria-selected={selection.rows.hasIndex(row)}
                                key={row}
                                aria-rowindex={row + 2}>
                                {effectiveCols.map(c => {
                                    const col = c.sourceIndex;
                                    const key = packColRowToNumber(col, row);
                                    const focused = fCol === col && fRow === row;
                                    const selected =
                                        range !== undefined &&
                                        col >= range.x &&
                                        col < range.x + range.width &&
                                        row >= range.y &&
                                        row < range.y + range.height;
                                    const id = `glide-cell-${col}-${row}`;
                                    const location: Item = [col, row];
                                    const cellContent = getCellContent(location, true);
                                    return (
                                        <td
                                            key={key}
                                            role="gridcell"
                                            aria-colindex={col + 1 + colOffset}
                                            aria-selected={selected}
                                            aria-readonly={
                                                isInnerOnlyCell(cellContent) || !isReadWriteCell(cellContent)
                                            }
                                            id={id}
                                            data-testid={id}
                                            onClick={() => {
                                                const canvas = canvasRef?.current;
                                                if (canvas === null || canvas === undefined) return;
                                                return onKeyDown?.({
                                                    bounds: getBoundsForItem(canvas, col, row),
                                                    cancel: () => undefined,
                                                    preventDefault: () => undefined,
                                                    stopPropagation: () => undefined,
                                                    ctrlKey: false,
                                                    key: "Enter",
                                                    keyCode: 13,
                                                    metaKey: false,
                                                    shiftKey: false,
                                                    altKey: false,
                                                    rawEvent: undefined,
                                                    location,
                                                });
                                            }}
                                            onFocusCapture={e => {
                                                if (
                                                    e.target === focusRef.current ||
                                                    (lastFocusedSubdomNode.current?.[0] === col &&
                                                        lastFocusedSubdomNode.current?.[1] === row)
                                                )
                                                    return;
                                                lastFocusedSubdomNode.current = location;
                                                return onCellFocused?.(location);
                                            }}
                                            ref={focused ? focusElement : undefined}
                                            tabIndex={-1}>
                                            {getRowData(cellContent, getCellRenderer)}
                                        </td>
                                    );
                                })}
                            </tr>
                        ))}
                    </tbody>
                </table>
            );
        },
        [
            width,
            mappedColumns,
            cellXOffset,
            dragAndDropState,
            translateX,
            rows,
            cellYOffset,
            accessibilityHeight,
            selection,
            focusElement,
            getCellContent,
            canvasRef,
            onKeyDown,
            getBoundsForItem,
            onCellFocused,
        ],
        200
    );

    const opacityX =
        stickyX === 0 ? 0 : cellXOffset > freezeColumns ? 1 : clamp(-translateX / 100, 0, 1);

    const absoluteOffsetY = -cellYOffset * 32 + translateY;
    const opacityY = !fixedShadowY ? 0 : clamp(-absoluteOffsetY / 100, 0, 1);

    const shadowTopY = Math.max(totalHeaderHeight, rowAxis.pinnedEnd);
    const stickyShadow = React.useMemo(() => {
        if (!opacityX && !opacityY) {
            return null;
        }

        const styleX: React.CSSProperties = {
            position: "absolute",
            top: 0,
            left: stickyX,
            width: width - stickyX,
            height: height,
            opacity: opacityX,
            pointerEvents: "none",
            transition: !smoothScrollX ? "opacity 0.2s" : undefined,
            boxShadow: "inset 13px 0 10px -13px rgba(0, 0, 0, 0.2)",
        };

        const styleY: React.CSSProperties = {
            position: "absolute",
            top: shadowTopY,
            left: 0,
            width: width,
            height: height,
            opacity: opacityY,
            pointerEvents: "none",
            transition: !smoothScrollY ? "opacity 0.2s" : undefined,
            boxShadow: "inset 0 13px 10px -13px rgba(0, 0, 0, 0.2)",
        };

        return (
            <>
                {opacityX > 0 && <div id="shadow-x" style={styleX} />}
                {opacityY > 0 && <div id="shadow-y" style={styleY} />}
            </>
        );
    }, [opacityX, opacityY, stickyX, width, smoothScrollX, shadowTopY, height, smoothScrollY]);

    const overlayStyle = React.useMemo<React.CSSProperties>(
        () => ({
            position: "absolute",
            top: 0,
            left: 0,
        }),
        []
    );

    return (
        <>
            <canvas
                data-testid="data-grid-canvas"
                tabIndex={0}
                aria-keyshortcuts={experimental?.headerDrag?.onKeyboardMove ? "Alt+M" : undefined}
                onKeyDown={onKeyDownImpl}
                onKeyUp={onKeyUpImpl}
                onFocus={onCanvasFocused}
                onBlur={onCanvasBlur}
                ref={refImpl}
                style={style}>
                {accessibilityTree}
            </canvas>
            <canvas ref={overlayRef} style={overlayStyle} />
            {stickyShadow}
        </>
    );
};

export default React.memo(React.forwardRef(DataGrid));
