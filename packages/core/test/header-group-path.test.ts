import { describe, expect, it, vi } from "vitest";
import { getDataEditorTheme, mergeAndRealizeTheme } from "../src/common/styles.js";
import { drawGroups } from "../src/internal/data-grid/render/data-grid-render.header.js";
import { CellSet } from "../src/internal/data-grid/cell-set.js";
import { computeBounds, isGroupEqual, type MappedGridColumn } from "../src/internal/data-grid/render/data-grid-lib.js";
import { clipHeaderDamage } from "../src/internal/data-grid/render/data-grid-render.js";
import {
    findSpannedGroupRegion,
    getSpannedGroupRegions,
    walkGroups,
} from "../src/internal/data-grid/render/data-grid-render.walk.js";

// После вложения «Продаж» в «Активность» пустой третий уровень под
// «Затратами» и соседняя пустая часть под «Активностью» имеют разных родителей.
const money = ["money", "costs"];
const audience = ["audience", "activity"];
const columns = [money, money, audience, audience, audience, [...audience, "sales"], [...audience, "sales"]].map(
    (group, sourceIndex) => ({ group, sourceIndex, width: 100, title: "", sticky: false }) as MappedGridColumn
);
const heights = [30, 30, 30];
const regions = getSpannedGroupRegions(columns, heights.length, () => true);

const bounds = (col: number) =>
    computeBounds(col, -4, 700, 400, heights, 126, 0, 0, 0, 0, 10, 0, 0, columns, 32, regions);

describe("границы групп на разной глубине", () => {
    it("не объединяет пустые дочерние ячейки соседних ветвей", () => {
        const spans: number[][] = [];
        walkGroups(columns, 700, 0, heights, 2, ([first, last]) => spans.push([first, last]));
        expect(spans).toEqual([
            [0, 1],
            [2, 4],
            [5, 6],
        ]);
    });

    it("сравнивает всех предков, но не потомков текущего уровня", () => {
        expect(isGroupEqual(["a", "sub", "x"], ["b", "sub", "x"], 2)).toBe(false);
        expect(isGroupEqual(["a", "sub", "x"], ["a", "sub", "y"], 1)).toBe(true);
        expect(isGroupEqual("a", ["a", "sub"], 0)).toBe(true);
    });

    it("учитывает третий уровень за экраном и обрезку начала слитой группы при прокрутке", () => {
        const ctx = document.createElement("canvas").getContext("2d");
        if (!ctx) throw new Error("Нет контекста canvas");
        const draw = vi.fn();
        // В кадре остались последний лист «Затрат» и два листа «Активности».
        drawGroups(
            ctx,
            columns.slice(1, 4),
            300,
            0,
            heights,
            undefined,
            mergeAndRealizeTheme(getDataEditorTheme()),
            {} as Parameters<typeof drawGroups>[7],
            [],
            () => true,
            name => ({ name, span: true }),
            undefined,
            undefined,
            draw,
            false,
            heights.length,
            regions
        );
        expect(draw.mock.calls.map(([args]) => [args.groupName, args.rect.y, args.rect.height])).toEqual([
            ["money", 0, 29],
            ["audience", 0, 29],
            ["costs", 30, 60],
            ["activity", 30, 29],
            ["", 60, 30],
        ]);
    });

    it("ограничивает зону наведения под Активностью её тремя листьями", () => {
        expect(bounds(3)).toEqual({ x: 200, y: 60, width: 301, height: 30 });
        expect(bounds(1)).toEqual({ x: 0, y: 30, width: 201, height: 60 });
    });

    it("не очищает текст Затрат при частичной перерисовке соседнего заголовка", () => {
        const ctx = document.createElement("canvas").getContext("2d");
        if (!ctx) throw new Error("Нет контекста canvas");
        const rect = vi.spyOn(ctx, "rect");
        clipHeaderDamage(ctx, columns, 700, heights, 126, 0, 0, 0, new CellSet([[3, -4]]), false, name => ({
            name,
            span: true,
        }));
        const covers = (x: number) =>
            rect.mock.calls.some(([left, top, w, h]) => left <= x && x < left + w && top <= 65 && 65 < top + h);
        expect(covers(100)).toBe(false);
        expect(covers(320)).toBe(true);
    });
});

it("находит крайний регион среди 10 000 групп без полного прохода на каждый заголовок", () => {
    let reads = 0;
    const many = Array.from({ length: 10_000 }, (_, i) => ({
        level: i % 2,
        startCol: 2 * i,
        get endCol() {
            reads++;
            return 2 * i;
        },
    }));
    expect(findSpannedGroupRegion(many, 0, 0)).toBe(many[0]);
    reads = 0;
    for (let i = 9984; i < 10_000; i++) {
        expect(findSpannedGroupRegion(many, 2 * i, 1)).toBe(many[i]);
        expect(findSpannedGroupRegion(many, 2 * i + 1, 1)).toBeUndefined();
    }
    expect(reads).toBeLessThan(512);
    const wide = Array.from({ length: 20_000 }, (_, sourceIndex) => ({
        ...columns[0],
        sourceIndex,
        group: ["a", "b" + sourceIndex],
    }));
    reads = 0;
    for (let i = 9984; i < 10_000; i++)
        computeBounds(2 * i, -3, 1600, 400, heights, 126, 19_968, 0, 0, 0, 10, 0, 0, wide, 32, many);
    expect(reads).toBeLessThan(512);
});
