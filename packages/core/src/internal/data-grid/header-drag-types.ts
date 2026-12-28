import type { Rectangle } from "./data-grid-types.js";
import type { DragArea, DragLine, HeaderRegion } from "./header-drag-geometry.js";
import type { DrawGridArg } from "./render/draw-grid-arg.js";
import type { GridMouseEventArgs } from "./event-args.js";

type Side = "before" | "after";
export interface HeaderDrag {
    readonly startDelayMs?: number;
    readonly autoScroll?: boolean;
    readonly preview?: "header" | "branch";
    readonly previewScale?: number;
    readonly dimming?: number;
    /** Оформление разрешённого внешнего действия. Иконка остаётся во владении приложения. */
    readonly outsidePreview?: {
        readonly action: string;
        readonly color: string;
        readonly icon: () => Element | null;
    };
    readonly formatCount?: (count: number) => string;
    /** Команду открывает сфокусированный grid. Список и координаты запрашиваются только по клавише. */
    readonly onKeyboardMove?: (input: {
        columns: readonly { key: string; index: number }[];
        current?: string;
        bounds: (index: number, row: number) => Rectangle | undefined;
    }) => void;
    readonly canDrag: (key: string) => boolean;
    /** Проверяется только при захвате. Для вставки доступен весь заголовок. */
    readonly isHandle?: (key: string, col: number, row: number, x: number, y: number) => boolean;
    /** Ключи листьев различают раздельно нарисованные части одной группы. */
    readonly resolveDrag: (point: HeaderPoint) => DragPlan | null;
    readonly onPress?: () => () => void;
    readonly onPreviewInvalidate?: (redraw: () => void) => () => void;
}

export interface Layout {
    resetPointer?: () => void;
    config?: HeaderDrag;
    frame?: DrawGridArg;
    canvas: HTMLCanvasElement | null;
    header: HTMLCanvasElement | null;
    scroller: HTMLDivElement | null;
    hit: (canvas: HTMLCanvasElement, x: number, y: number) => GridMouseEventArgs;
    bounds: (canvas: HTMLCanvasElement, col: number, row: number) => Rectangle | undefined;
    columns: readonly { id?: string; sticky: boolean; spanGroupHeader?: boolean; group?: string | readonly string[] }[];
    visibleColumns?: readonly { sourceIndex: number }[];
    headerHeight: number;
    width: number;
    pinnedWidth: number;
    background: string;
    accent: string;
}

export type Hit = { key: string; col: number; row: number; bounds: Rectangle };
export type HeaderPoint = {
    key: string;
    leafKey: string;
    row: number;
    x: number;
    y: number;
    width: number;
    height: number;
    xRatio: number;
    yRatio: number;
};
export type DragPlan = {
    readonly leafKeys: readonly string[];
    readonly headerOnly?: boolean;
    readonly preview?: "header" | "branch";
    readonly previewRow?: number;
    readonly previewKeys?: readonly string[];
    readonly dimmed?: readonly (HeaderRegion & { scope: "level" | "branch" | "columns" })[];
    readonly resolve: (
        hover: HeaderPoint | undefined,
        candidate: HeaderPoint | undefined,
        area?: DragArea
    ) => {
        readonly line?: DragLine;
        readonly outside?: boolean;
        readonly action?: string;
        readonly label?: string;
        readonly rejected?: boolean;
        readonly reason?: string;
        readonly at?: "hover" | "candidate";
        readonly side?: Side | "inside";
        readonly indicator?: "level" | "branch" | "header";
        readonly drop: () => void;
    } | null;
};
