import type { GetCellRendererCallback } from "../../../cells/cell-types.js";
import type { RenderStateProvider } from "../../../common/render-state-provider.js";
import type { FullTheme } from "../../../common/styles.js";
import type { HoverValues } from "../animation-manager.js";
import type { MappedGridColumn } from "./data-grid-lib.js";
import type { HiddenColumnsIndicatorInfo } from "../hidden-columns-indicator.js";
import type { BlitData } from "./data-grid-render.blit.js";
import type { SpriteManager } from "../data-grid-sprites.js";
import type {
    DrawnFrame,
    CompactSelection,
    GridSelection,
    Item,
    InnerGridCell,
    DrawHeaderCallback,
    DrawGroupHeaderCallback,
    CellList,
    DrawCellCallback,
    FillHandle,
    CellBorderResolver,
} from "../data-grid-types.js";
import type { SpannedGroupRegionCols } from "./data-grid-render.walk.js";
import type { CellSet } from "../cell-set.js";
import type { EnqueueCallback } from "../use-animation-queue.js";
import type { ImageWindowLoader } from "../image-window-loader-interface.js";
import type { GroupDetailsCallback, GetRowThemeCallback, Highlight } from "./data-grid-render.cells.js";
import type { RowHeightCallback } from "../../scrolling-data-grid/row-offsets.js";

export type HoverInfo = readonly [Item, readonly [number, number]];

export interface DragAndDropState {
    src: number;
    dest: number;
}

export interface DrawGridArg {
    readonly canvasCtx: CanvasRenderingContext2D;
    readonly headerCanvasCtx: CanvasRenderingContext2D;
    readonly bufferACtx: CanvasRenderingContext2D;
    readonly bufferBCtx: CanvasRenderingContext2D;
    readonly width: number;
    readonly height: number;
    readonly cellXOffset: number;
    readonly cellYOffset: number;
    readonly translateX: number;
    readonly translateY: number;
    readonly mappedColumns: readonly MappedGridColumn[];
    readonly enableGroups: boolean;
    readonly headerGroups?: { levels: number; regions: readonly SpannedGroupRegionCols[] };
    readonly freezeColumns: number;
    readonly dragAndDropState: DragAndDropState | undefined;
    readonly theme: FullTheme;
    readonly headerHeight: number;
    readonly groupHeaderHeight: number | number[];
    readonly disabledRows: CompactSelection;
    readonly rowHeight: number | RowHeightCallback;
    readonly verticalBorder: (col: number) => boolean;
    /** Рисовать ли горизонтальную линию сверху строки row. Если не задано, линия рисуется. */
    readonly horizontalBorder?: (row: number) => boolean;
    /** Рамки отдельных ячеек. Если не задано, линии рисуются сплошными без разбивки по ячейкам. */
    readonly getCellBorder?: CellBorderResolver;
    /** Индикатор скрытых колонок: сколько колонок скрыто на левой границе колонки col. */
    readonly hiddenColumnsIndicator?: (col: number) => number | HiddenColumnsIndicatorInfo;
    readonly isResizing: boolean;
    readonly resizeCol: number | undefined;
    /** Header edge under the mouse; independent of the actual resize interaction. */
    readonly hoveredResizeCol?: number;
    readonly isFocused: boolean;
    readonly drawFocus: boolean;
    /** Открыт редактор ячейки: без рамки фокуса блок, растянутый выделением, не заливаем. */
    readonly editorOpen?: boolean;
    readonly selection: GridSelection;
    readonly fillHandle: FillHandle;
    readonly freezeTrailingRows: number;
    /** Липкие строки сверху (индексы по возрастанию). */
    readonly stickyRows?: readonly number[];
    readonly hasAppendRow: boolean;
    readonly hyperWrapping: boolean;
    readonly rows: number;
    readonly getCellContent: (cell: Item) => InnerGridCell;
    readonly overrideCursor: (cursor: React.CSSProperties["cursor"]) => void;
    readonly getGroupDetails: GroupDetailsCallback;
    readonly getRowThemeOverride: GetRowThemeCallback | undefined;
    readonly drawHeaderCallback: DrawHeaderCallback | undefined;
    readonly drawGroupHeaderCallback: DrawGroupHeaderCallback | undefined;
    readonly drawCellCallback: DrawCellCallback | undefined;
    readonly prelightCells: CellList | undefined;
    readonly highlightRegions: readonly Highlight[] | undefined;
    readonly imageLoader: ImageWindowLoader;
    readonly lastBlitData: React.MutableRefObject<BlitData | undefined>;
    readonly damage: CellSet | undefined;
    readonly hoverValues: HoverValues;
    readonly hoverInfo: HoverInfo | undefined;
    readonly spriteManager: SpriteManager;
    readonly maxScaleFactor: number;
    readonly enableLowDprHairline: boolean;
    readonly touchMode: boolean;
    readonly renderStrategy: "single-buffer" | "double-buffer" | "direct";
    readonly enqueue: EnqueueCallback;
    readonly renderStateProvider: RenderStateProvider;
    readonly getCellRenderer: GetCellRendererCallback;
    readonly minimumCellWidth: number;
    readonly resizeIndicator: "full" | "header" | "none";
    /** Отладочный вызов после каждого нарисованного кадра, см. `experimental.onFrameDrawn`. */
    readonly onFrameDrawn: ((frame: DrawnFrame) => void) | undefined;
}
