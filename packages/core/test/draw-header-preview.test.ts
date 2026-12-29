import { describe, expect, it, vi } from "vitest";
import { getDataEditorTheme, mergeAndRealizeTheme } from "../src/common/styles.js";
import { CompactSelection } from "../src/internal/data-grid/data-grid-types.js";
import { drawHeaderPreview } from "../src/internal/data-grid/render/draw-header-preview.js";
import { getSpannedGroupRegions } from "../src/internal/data-grid/render/data-grid-render.walk.js";
import type { DrawGridArg } from "../src/internal/data-grid/render/draw-grid-arg.js";

function render(top: number, height: number, selected?: number[], paths?: string[][]) {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (ctx === null) throw new Error("Нет контекста canvas");
    const leaf = vi.fn();
    const group = vi.fn();
    // В превью нет тела таблицы. Заполняем только свойства кадра для шапки.
    const frame = {
        mappedColumns: (paths ?? [["other", "nested"], ["audience"], ["audience"], ["audience"]]).map(
            (group, sourceIndex) => ({
                sourceIndex,
                width: 140,
                title: String(sourceIndex),
                sticky: false,
                group,
            })
        ),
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
    const headerGroups = { levels: 2, regions: getSpannedGroupRegions(frame.mappedColumns, 2, () => true) };
    const first = selected?.[0] ?? 1;
    const last = selected?.[selected.length - 1] ?? 3;
    drawHeaderPreview(
        { ...frame, headerGroups },
        ctx,
        first,
        last,
        (selected?.length ?? 3) * 140,
        top,
        height,
        selected
    );
    expect(frame.getCellContent).not.toHaveBeenCalled();
    return { leaf, group };
}

describe("Шапка за пределами видимой области", () => {
    it("сохраняет высоту группы с вложенным соседом при выборе только неглубокого листа", () => {
        const paths = [["other"], ["audience"], ["audience", "nested"], ["audience"]];
        const full = render(0, 98, undefined, paths);
        const partial = render(0, 98, [1], paths);
        const height = full.group.mock.calls[0][0].rect.height;
        expect(height).toBe(31); // Рендерер оставляет один пиксель под разделитель.
        expect(partial.group.mock.calls[0][0].rect.height).toBe(height);
    });

    it("не перекрывает вложенную B при сближении разных фрагментов A", () => {
        const { group } = render(0, 98, [0, 2], [["A"], ["X"], ["A", "B"]]);
        expect(group.mock.calls.map(([args]) => args)).toMatchObject([
            { groupName: "A", span: [0, 0], rect: { x: 0, width: 140, height: 64 } },
            { groupName: "A", span: [2, 2], rect: { x: 141, width: 139, height: 31 } },
            { groupName: "B", span: [2, 2], rect: { x: 141, y: 32, height: 32 } },
        ]);
    });

    it("сохраняет высоту второго фрагмента A после вложенной группы", () => {
        const { group } = render(0, 98, [0, 2], [["A", "B"], ["X"], ["A"]]);
        expect(group.mock.calls.map(([args]) => args)).toMatchObject([
            { groupName: "A", span: [0, 0], rect: { height: 31 } },
            { groupName: "A", span: [2, 2], rect: { height: 64 } },
            { groupName: "B", span: [0, 0], rect: { y: 32, height: 32 } },
        ]);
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
