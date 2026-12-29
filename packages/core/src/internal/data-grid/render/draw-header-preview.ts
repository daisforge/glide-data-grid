import type { DrawGridArg } from "./draw-grid-arg.js";
import { drawGridHeaders } from "./data-grid-render.header.js";
import { drawGridLines } from "./data-grid-render.lines.js";
import { getGroupLevels } from "./data-grid-render.walk.js";

// Используем исходные индексы для рендереров приложения, но отдельный массив
// без привязки к экранным координатам и обрезке прокручиваемого окна.
export function drawHeaderPreview(
    frame: DrawGridArg,
    ctx: CanvasRenderingContext2D,
    first: number,
    last: number,
    width: number,
    top: number,
    height: number,
    selected?: readonly number[]
) {
    const { drawHeaderCallback, drawGroupHeaderCallback, groupHeaderHeight, headerHeight, theme } = frame;
    const columns = selected?.map(index => frame.mappedColumns[index]) ?? frame.mappedColumns.slice(first, last + 1);
    // Компактная копия заголовка имеет собственную ширину, независимую от ширины листа.
    if (columns.length === 1 && columns[0].width !== width) columns[0] = { ...columns[0], width };
    const heights = Array.isArray(groupHeaderHeight)
        ? groupHeaderHeight
        : Array.from({ length: getGroupLevels(frame.mappedColumns) }, () => groupHeaderHeight);
    const bottom = top + height;
    ctx.save();
    try {
        ctx.scale(ctx.canvas.width / width, ctx.canvas.height / height);
        ctx.translate(0, -top);
        ctx.textBaseline = "middle";
        drawGridHeaders(
            ctx,
            columns,
            frame.enableGroups,
            undefined,
            width,
            0,
            headerHeight,
            heights,
            undefined,
            false,
            frame.selection,
            theme,
            frame.spriteManager,
            [],
            frame.verticalBorder,
            frame.getGroupDetails,
            undefined,
            drawHeaderCallback === undefined
                ? undefined
                : (args, draw) => {
                      if (args.rect.y < bottom && args.rect.y + args.rect.height > top)
                          drawHeaderCallback({ ...args, isPreview: true }, draw);
                  },
            drawGroupHeaderCallback === undefined
                ? undefined
                : (args, draw) => {
                      if (args.rect.y < bottom && args.rect.y + args.rect.height > top)
                          drawGroupHeaderCallback({ ...args, isPreview: true }, draw);
                  },
            frame.touchMode,
            frame.enableLowDprHairline,
            heights.length,
            // Скрытый из превью сосед может продолжать группу на следующем уровне.
            frame.headerGroups?.regions
        );
        drawGridLines(
            ctx,
            columns,
            0,
            0,
            0,
            width,
            bottom,
            undefined,
            undefined,
            heights,
            bottom,
            () => 0,
            undefined,
            index => frame.verticalBorder((columns[index - 1]?.sourceIndex ?? first - 1) + 1),
            0,
            0,
            theme,
            true,
            frame.enableLowDprHairline
        );
    } finally {
        ctx.restore();
    }
}
