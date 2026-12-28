import { describe, expect, it, vi } from "vitest";
import { getDataEditorTheme, mergeAndRealizeTheme } from "../src/common/styles.js";
import { CompactSelection } from "../src/internal/data-grid/data-grid-types.js";
import { drawHeaderPreview } from "../src/internal/data-grid/render/draw-header-preview.js";
import type { DrawGridArg } from "../src/internal/data-grid/render/draw-grid-arg.js";

function render(top: number, height: number, selected?: number[], mixed = false) {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (ctx === null) throw new Error("Нет контекста canvas");
    const leaf = vi.fn();
    const group = vi.fn();
    // В превью нет тела таблицы. Заполняем только свойства кадра для шапки.
    const frame = {
        mappedColumns: ["other", "audience", "audience", "audience"].map((key, sourceIndex) => ({
            sourceIndex,
            width: 140,
            title: String(sourceIndex),
            sticky: false,
            group: sourceIndex === 0 || (mixed && sourceIndex === 2) ? [key, "nested"] : [key],
        })),
        // В смешанной группе второй лист занимает следующий уровень.
        headerGroups: mixed ? { levels: 2, regions: [] } : undefined,
        headerHeight: 34,
        groupHeaderHeight: [32, 32],
        enableGroups: true,
        selection: { columns: CompactSelection.empty(), rows: CompactSelection.empty() },
        theme: mergeAndRealizeTheme(getDataEditorTheme()),
        getGroupDetails: (name: string) => ({ name, span: true }),
        verticalBorder: () => true,
        drawHeaderCallback: leaf,
        drawGroupHeaderCallback: group,
        getCellContent: vi.fn(),
    } as unknown as DrawGridArg;
    drawHeaderPreview(frame, ctx, 1, 3, selected ? selected.length * 140 : 420, top, height, selected);
    expect(frame.getCellContent).not.toHaveBeenCalled();
    return { leaf, group };
}

describe("Шапка за пределами видимой области", () => {
    it("сохраняет высоту группы с вложенным соседом при выборе только неглубокого листа", () => {
        const full = render(0, 98, undefined, true);
        const partial = render(0, 98, [1], true);
        const height = full.group.mock.calls[0][0].rect.height;
        expect(height).toBe(31); // Рендерер оставляет один пиксель под разделитель.
        expect(partial.group.mock.calls[0][0].rect.height).toBe(height);
    });

    it("уменьшает ширину родителя до единственного выбранного листа", () => {
        const { leaf, group } = render(0, 98, [2]);
        expect(leaf).toHaveBeenCalledTimes(1);
        expect(leaf.mock.calls[0][0]).toMatchObject({ columnIndex: 2, rect: { x: 0, width: 140 } });
        expect(group.mock.calls[0][0].rect.width).toBe(140);
    });

    it("собирает несмежные листья без пустого места", () => {
        const { leaf, group } = render(0, 98, [1, 3]);
        expect(leaf.mock.calls.map(([args]) => [args.columnIndex, args.rect.x])).toEqual([
            [1, 0],
            [3, 140],
        ]);
        expect(group.mock.calls[0][0].rect.width).toBe(280);
    });
    it("передаёт в пользовательские рендереры все колонки с исходными индексами и слитую группу", () => {
        const { leaf, group } = render(0, 98);
        expect(leaf.mock.calls.map(([args]) => args.columnIndex)).toEqual([1, 2, 3]);
        expect(leaf.mock.calls[2][0]).toMatchObject({ isPreview: true, rect: { x: 280, width: 140, y: 64 } });
        expect(group).toHaveBeenCalledTimes(1);
        expect(group.mock.calls[0][0]).toMatchObject({
            isPreview: true,
            groupName: "audience",
            span: [1, 3],
            rect: { height: 64, width: 420 },
        });
    });

    it("для снимка родителя пропускает дочерние рендереры", () => {
        const { leaf, group } = render(0, 64);
        expect(leaf).not.toHaveBeenCalled();
        expect(group).toHaveBeenCalledTimes(1);
    });

    it("для снимка листьев пропускает рендерер группы", () => {
        const { leaf, group } = render(64, 34);
        expect(leaf).toHaveBeenCalledTimes(3);
        expect(group).not.toHaveBeenCalled();
    });
});
