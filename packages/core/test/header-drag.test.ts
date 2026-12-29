import * as previewRenderer from "../src/internal/data-grid/render/draw-header-preview.js";
import type { DrawGridArg } from "../src/internal/data-grid/render/draw-grid-arg.js";
import { maskInset, maskPath } from "../src/internal/data-grid/header-drag-geometry.js";
import { renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { type HeaderDrag, useHeaderDrag } from "../src/internal/data-grid/use-header-drag.js";

afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

const bounds = (_canvas: HTMLCanvasElement, col: number) => ({ x: col * 100, y: 0, width: 101, height: 40 });
const event = (clientX: number, buttons = 1, clientY = 10) =>
    Object.assign(new MouseEvent("pointermove", { clientX, clientY, buttons }), { pointerType: "mouse", pointerId: 1 });
const sourceSelector = "[data-header-drag=source]";
const indicatorSelector = "[data-header-drag=indicator]";
const previewSelector = "[data-header-drag=preview]";
const dragSelector = "[data-header-drag]";

function setup(
    isHandle?: (key: string, col: number, row: number, x: number, y: number) => boolean,
    resolveDrag?: HeaderDrag["resolveDrag"],
    grouped = false,
    keys = ["a", "b", "c"]
) {
    vi.useFakeTimers();
    const canvas = document.createElement("canvas");
    const header = document.createElement("canvas");
    const scroller = document.createElement("div");
    document.body.append(canvas, header, scroller);
    canvas.getBoundingClientRect = () => new DOMRect(0, 0, 300, 240);
    header.getBoundingClientRect = () => new DOMRect(0, 0, 300, 41);
    const hit = (_canvas: HTMLCanvasElement, x: number) => {
        const col = Math.min(2, Math.floor(x / 100));
        const common = {
            group: grouped ? "G" : "",
            bounds: bounds(canvas, col),
            localEventX: x % 100,
            localEventY: 10,
            button: 0,
            buttons: 1,
            ctrlKey: false,
            metaKey: false,
            shiftKey: false,
            isTouch: false,
            isEdge: false,
            scrollEdge: [0, 0],
        } as const;
        return grouped
            ? ({ ...common, kind: "group-header", location: [col, -2] } as const)
            : ({ ...common, kind: "header", location: [col, -1] } as const);
    };
    const click = vi.fn();
    const onDrop = vi.fn();
    const unlock = vi.fn();
    const onPress = vi.fn(() => unlock);
    const resetPointer = vi.fn();
    const unsubscribe = vi.fn();
    let invalidate: (() => void) | undefined;
    const config: HeaderDrag = {
        onPreviewInvalidate: (listener: () => void) => {
            invalidate = listener;
            return unsubscribe;
        },
        isHandle,
        resolveDrag:
            resolveDrag ??
            (source => ({
                leafKeys: grouped ? keys : [source.leafKey],
                resolve: (_hover, target) => {
                    if (!target) return null;
                    const side = target.xRatio < 0.5 ? "before" : "after";
                    return { side, drop: () => onDrop(source.key, target.key, side, source.leafKey, target.leafKey) };
                },
            })),
        canDrag: () => true,
        onPress,
    };
    const measured = vi.fn((_el: HTMLCanvasElement, col: number, _row: number) => bounds(canvas, col));
    const columns = keys.map(id => ({ id, sticky: false, spanGroupHeader: false, group: grouped ? "G" : undefined }));
    const layoutOptions: {
        headerHeight?: number;
        frame?: DrawGridArg;
        config?: HeaderDrag;
        visibleColumns?: { sourceIndex: number }[];
    } = {};
    const { result, rerender } = renderHook(() =>
        useHeaderDrag(() => ({
            canvas,
            header,
            scroller,
            config,
            width: 300,
            resetPointer,
            // Рендерер в тесте перехвачен, от кадра нужна только ширина колонок.
            frame: grouped
                ? ({
                      mappedColumns: keys.map(() => ({ width: 100 })),
                      theme: {},
                  } as unknown as DrawGridArg)
                : undefined,
            headerHeight: grouped ? 80 : 40,
            pinnedWidth: 0,
            hit,
            bounds: measured,
            background: "white",
            accent: "blue",
            columns,
            ...layoutOptions,
        }))
    );
    const drag = result.current;
    const start = (x = 40) => drag.down(event(x) as PointerEvent, hit(canvas, x), click);
    const end = () => drag.up(event(278) as PointerEvent);
    return {
        start,
        end,
        drag,
        click,
        measured,
        rerender,
        scroller,
        columns,
        layoutOptions,
        config,
        onDrop,
        onPress,
        unlock,
        resetPointer,
        unsubscribe,
        header,
        canvas,
        invalidate: () => invalidate?.(),
    };
}

test("удержание создаёт одно превью, отпускание передаёт место вставки и очищает слои", () => {
    const { start, end, click, onDrop } = setup();
    expect(start()).toBe(true);
    vi.advanceTimersByTime(199);
    expect(document.querySelector(dragSelector)).toBeNull();
    vi.advanceTimersByTime(20);
    expect(document.querySelectorAll(previewSelector)).toHaveLength(1);
    expect(onDrop).not.toHaveBeenCalled();
    expect(end()).toBe(true);
    expect(onDrop).toHaveBeenCalledWith("a", "c", "after", "a", "c");
    expect(click).not.toHaveBeenCalled();
    expect(document.querySelector(dragSelector)).toBeNull();
});

test("Esc отменяет перенос без клика и без перестановки", () => {
    const { start, end, click, onDrop } = setup();
    start();
    vi.advanceTimersByTime(220);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(end()).toBe(true);
    expect(onDrop).not.toHaveBeenCalled();
    expect(click).not.toHaveBeenCalled();
    expect(document.querySelector(dragSelector)).toBeNull();
});

test("короткое нажатие оставляет обычное поведение", () => {
    const { start, end, click, onDrop } = setup();
    start();
    expect(end()).toBe(false);
    expect(click).toHaveBeenCalledTimes(1);
    expect(onDrop).not.toHaveBeenCalled();
});

test("текст не запускает жест, а после захвата за иконку доступна вся цель", () => {
    const handle = vi.fn((_key: string, _col: number, _row: number, x: number) => x < 24);
    const { start, end, onDrop } = setup(handle);
    expect(start(145)).toBe(false);
    expect(handle).toHaveBeenCalledWith("b", 1, -1, 45, 10);
    vi.advanceTimersByTime(220);
    expect(document.querySelector(dragSelector)).toBeNull();
    expect(start(112)).toBe(true);
    vi.advanceTimersByTime(220);
    expect(end()).toBe(true);
    expect(onDrop).toHaveBeenCalledWith("b", "c", "after", "b", "c");
});

test("быстрое движение сразу включает перенос из точки нажатия, не дожидаясь таймера", () => {
    const { start, end, drag, onDrop, click, onPress, unlock } = setup(() => true);
    start();
    expect(onPress).toHaveBeenCalledTimes(1);
    drag.move(event(250));
    expect(document.querySelectorAll(previewSelector)).toHaveLength(1);
    expect(end()).toBe(true);
    expect(onDrop).toHaveBeenCalledWith("a", "c", "after", "a", "c");
    expect(click).not.toHaveBeenCalled();
    expect(unlock).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(250);
    expect(document.querySelector(dragSelector)).toBeNull();
});

test("индикатор не сдвигается при переходе границы соседних колонок", () => {
    const { start, end, drag } = setup();
    start();
    drag.move(event(190));
    vi.advanceTimersByTime(20);
    const indicator = document.querySelector<HTMLElement>(indicatorSelector);
    expect(indicator?.style.transform).toBe("translate(199px,0px)");
    drag.move(event(210));
    vi.advanceTimersByTime(20);
    expect(indicator?.style.transform).toBe("translate(199px,0px)");
    end();
});

test("небольшое дрожание мыши оставляет клик, отмена снимает блокировку ровно один раз", () => {
    const { start, end, drag, unlock, click } = setup();
    start();
    drag.move(event(42));
    expect(end()).toBe(false);
    expect(click).toHaveBeenCalledTimes(1);
    start();
    drag.move(event(220));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    end();
    expect(unlock).toHaveBeenCalledTimes(2);
});

test("подсветка строки не расширяет снимок, верхняя граница не требует новой ячейки", () => {
    const drop = vi.fn();
    const { start, drag, end } = setup(undefined, () => ({
        leafKeys: ["a"],
        dimmed: [{ first: "a", last: "c", row: -1, scope: "level" }],
        resolve: (_hit, _candidate, area) =>
            area?.edges.includes("top") === true ? { line: { edge: "top", span: "table" }, drop } : null,
    }));
    start();
    drag.move(event(220));
    vi.advanceTimersByTime(20);
    const shade = document.querySelector<HTMLElement>(sourceSelector);
    const line = document.querySelector<HTMLElement>(indicatorSelector);
    expect(shade?.style.backgroundClip).toBe("content-box");
    expect(shade?.style.paddingLeft).toBe("0px");
    expect(shade?.style.paddingTop).toBe("0px");
    expect(shade?.style.opacity).toBe("0.6");
    expect(shade?.style.width).toBe("300px");
    expect(shade?.style.height).toBe("40px");
    expect(document.querySelector<HTMLElement>(previewSelector)?.style.width).toBe("85px");
    expect(line?.style.width).toBe("300px");
    expect(line?.style.height).toBe("2px");
    expect(drop).not.toHaveBeenCalled();
    end();
    expect(drop).toHaveBeenCalledTimes(1);
});

test("перенос за вторую ручку расширяет снимок влево и закрывает сброс над данными", () => {
    const drop = vi.fn();
    const { start, drag } = setup(undefined, () => ({
        leafKeys: ["a", "b"],
        resolve: () => ({ line: { edge: "bottom", anchor: { first: "c", last: "c", row: -1 } }, drop }),
    }));
    start(120);
    drag.move(event(250));
    vi.advanceTimersByTime(20);
    const line = document.querySelector<HTMLElement>(indicatorSelector);
    expect(line?.style.transform).toBe("translate(200px,38px)");
    expect(line?.style.width).toBe("100px");
    expect(document.querySelector<HTMLElement>(previewSelector)?.style.width).toBe("170px");
    drag.up(
        Object.assign(new MouseEvent("pointerup", { clientX: 240, clientY: 120 }), { pointerId: 1 }) as PointerEvent
    );
    expect(drop).not.toHaveBeenCalled();
});

test("долгое нажатие у верхнего края без перемещения показывает только превью", () => {
    const drop = vi.fn();
    const { start, drag } = setup(undefined, () => ({
        leafKeys: ["a"],
        resolve: () => ({ line: { edge: "top", span: "table" }, drop }),
    }));
    start();
    vi.advanceTimersByTime(260);
    expect(document.querySelector(previewSelector)).not.toBeNull();
    expect(document.querySelector<HTMLElement>(indicatorSelector)?.style.display).toBe("none");
    drag.up(event(42) as PointerEvent);
    expect(drop).not.toHaveBeenCalled();
});

test("отмена чужого касания не завершает перенос мышью", () => {
    const { start, drag, end, onDrop } = setup();
    start();
    drag.move(event(220));
    window.dispatchEvent(Object.assign(new Event("pointercancel"), { pointerId: 45 }));
    expect(document.querySelector(previewSelector)).not.toBeNull();
    end();
    expect(onDrop).toHaveBeenCalledTimes(1);
});

test("ошибка обработчика цели снимает слои и блокировку", () => {
    const { start, drag, end, unlock } = setup(undefined, () => ({
        leafKeys: ["a"],
        resolve: () => {
            throw new Error("Ошибка цели");
        },
    }));
    start();
    drag.move(event(240));
    expect(end).toThrow("Ошибка цели");
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(document.querySelector(dragSelector)).toBeNull();
});

test("отказ не рисует линию и уведомляет только при отпускании", () => {
    const reject = vi.fn();
    const { start, drag, end } = setup(undefined, () => ({
        leafKeys: ["a"],
        resolve: () => ({ rejected: true, drop: reject }),
    }));
    start();
    drag.move(event(220));
    vi.advanceTimersByTime(20);
    expect(document.querySelector<HTMLElement>(indicatorSelector)?.style.display).toBe("none");
    expect(reject).not.toHaveBeenCalled();
    end();
    expect(reject).toHaveBeenCalledTimes(1);
});

test("внешнее действие видно у курсора и снимается при возврате над таблицей", () => {
    const drop = vi.fn();
    const { start, drag, end } = setup(undefined, () => ({
        leafKeys: ["a"],
        resolve: (_hit, _candidate, area) =>
            area?.kind === "outside" ? { outside: true, label: "Скрыть", drop } : null,
    }));
    start();
    drag.move(event(320));
    vi.advanceTimersByTime(20);
    expect(document.querySelector("[data-header-drag=action]")?.textContent).toBe("Скрыть");
    drag.move(event(220));
    vi.advanceTimersByTime(20);
    expect(document.querySelector("[data-header-drag=action]")).toBeNull();
    end();
    expect(drop).not.toHaveBeenCalled();
});

test("после Esc без pointerup сетка снова принимает перемещения и касания", () => {
    const { start, drag, resetPointer } = setup();
    start();
    drag.move(event(220));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    window.dispatchEvent(new Event("blur"));
    expect(resetPointer).toHaveBeenCalledTimes(1);
    expect(drag.move(event(200))).toBe(false);
    expect(drag.foreign(Object.assign(event(30), { pointerId: 45 }) as PointerEvent)).toBe(false);
});
const lastLeaf = () => ({ leafKeys: ["c"], resolve: () => null });
test("при захвате последнего листа восстанавливает родителя даже в видимой группе", () => {
    const paint = vi.spyOn(previewRenderer, "drawHeaderPreview").mockImplementation(() => undefined);
    const { start, drag, end } = setup(undefined, lastLeaf, true);
    start();
    drag.move(event(220));
    expect(paint.mock.calls[0]?.slice(2, 7)).toEqual([2, 2, 100, 0, 80]);
    end();
});
test("при ошибке первого рисования отписывается от обновлений превью", () => {
    vi.spyOn(previewRenderer, "drawHeaderPreview").mockImplementation(() => {
        throw new Error("Сбой рисования");
    });
    const { start, drag, unsubscribe, header } = setup(undefined, lastLeaf, true);
    header.getBoundingClientRect = () => new DOMRect(-100, 0, 300, 41);
    start();
    expect(() => drag.move(event(220))).toThrow("Сбой рисования");
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(drag.move(event(250))).toBe(false);
});
test("при исключении из unlock удаляет все слои и завершает жест", () => {
    const { start, end, drag, unlock } = setup();
    unlock.mockImplementation(() => {
        throw new Error("Сбой разблокировки");
    });
    start();
    drag.move(event(220));
    expect(end).toThrow("Сбой разблокировки");
    expect(document.querySelector(dragSelector)).toBeNull();
    expect(drag.move(event(250))).toBe(false);
});

test("ошибка отложенной отрисовки отменяет перенос и позволяет начать следующий", () => {
    vi.spyOn(previewRenderer, "drawHeaderPreview")
        .mockImplementationOnce(() => undefined)
        .mockImplementationOnce(() => {
            throw new Error("Сбой обновления");
        })
        .mockImplementation(() => undefined);
    const { start, drag, end, resetPointer, unsubscribe, invalidate, unlock, onDrop, click } = setup(
        undefined,
        lastLeaf,
        true
    );
    start();
    drag.move(event(220));
    expect(document.querySelector(previewSelector)).not.toBeNull();
    invalidate();
    expect(() => vi.advanceTimersByTime(20)).toThrow("Сбой обновления");
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(resetPointer).toHaveBeenCalledTimes(1);
    expect(document.querySelector(dragSelector)).toBeNull();
    expect(drag.move(event(250))).toBe(false);
    expect(end()).toBe(true);
    expect(click).not.toHaveBeenCalled();
    expect(onDrop).not.toHaveBeenCalled();
    expect(start()).toBe(true);
    drag.move(event(220));
    expect(document.querySelector(previewSelector)).not.toBeNull();
    end();
});

test.each([false, true])("превью широкой ветви с разреженной выборкой %s", sparse => {
    const keys = Array.from({ length: 10_000 }, (_, i) => String(i));
    const leafKeys = sparse ? keys.filter((_, i) => i % 2 === 0) : keys;
    const paint = vi.spyOn(previewRenderer, "drawHeaderPreview").mockImplementation(() => undefined);
    const drop = vi.fn();
    const { start, drag, end, invalidate, measured } = setup(
        undefined,
        () => ({ leafKeys, resolve: () => ({ outside: true, drop }) }),
        true,
        keys
    );
    start();
    drag.move(event(220));
    const preview = document.querySelector<HTMLElement>(previewSelector);
    expect(Number.parseFloat(preview?.style.height ?? "")).toBeGreaterThan(30);
    expect(Number.parseFloat(preview?.style.width ?? "")).toBeLessThanOrEqual(480);
    expect(preview?.textContent).toBe(sparse ? "5000" : "10000");
    invalidate();
    vi.advanceTimersByTime(20);
    expect(paint).toHaveBeenCalledTimes(2);
    // Вне окна не запрашиваем границы родителя, обходящие всю группу.
    expect(measured.mock.calls.filter(call => call[2] === -2).length).toBeLessThan(12);
    for (const call of paint.mock.calls) {
        expect(call[6]).toBe(40);
        expect(call[7]).toEqual([0]);
    }
    end();
    expect(drop).toHaveBeenCalledTimes(1);
    expect(document.querySelector(dragSelector)).toBeNull();
});

test.each([
    [19, ""],
    [20, "N=20"],
    [21, "N=21"],
] as const)("сохраняет полное превью до порога и использует форматтер для %i", (count, label) => {
    const keys = Array.from({ length: count }, (_, i) => String(i));
    const paint = vi.spyOn(previewRenderer, "drawHeaderPreview").mockImplementation(() => undefined);
    const { start, drag, end, config, layoutOptions } = setup(undefined, undefined, true, keys);
    layoutOptions.config = { ...config, formatCount: n => "N=" + n };
    start();
    drag.move(event(220));
    expect(document.querySelector(previewSelector)?.textContent).toBe(label);
    expect(paint.mock.calls[0]?.[6]).toBe(label ? 40 : 80);
    end();
});

test("перенос одного заголовка широкой группы не обещает перенести её листья", () => {
    const keys = Array.from({ length: 100 }, (_, i) => String(i));
    const paint = vi.spyOn(previewRenderer, "drawHeaderPreview").mockImplementation(() => undefined);
    const { start, drag, end } = setup(
        undefined,
        () => ({ headerOnly: true, leafKeys: [], resolve: () => null }),
        true,
        keys
    );
    start();
    drag.move(event(220));
    expect(document.querySelector(previewSelector)?.textContent).toBe("");
    expect(paint.mock.calls[0]?.[7]).toEqual([0]);
    end();
});

test.each([
    [0, 1, 0],
    [0, 1.25, 0],
    [203.25, 1, 1],
    [736, 1.25, 1.125],
])("отступ от края %s при толщине штриха %s", (edge, strokeWidth, expected) => {
    expect(maskInset(edge, strokeWidth)).toBeCloseTo(expected);
});

test("внутренний разделитель сохранён без дополнительной полосы при дробном DPR", () => {
    const { start, drag, end } = setup();
    const previous = window.devicePixelRatio;
    try {
        window.devicePixelRatio = 1.25;
        start(135);
        drag.move(event(220));
        vi.advanceTimersByTime(20);
        const shade = document.querySelector<HTMLElement>(sourceSelector);
        expect(shade?.style.paddingLeft).toBe("1px");
        expect(shade?.style.paddingTop).toBe("0px");
    } finally {
        window.devicePixelRatio = previous;
        end();
    }
});

test("смежные области одного уровня не открывают внутренний разделитель", () => {
    const { start, drag, end } = setup(undefined, () => ({
        leafKeys: ["a"],
        dimmed: [
            { first: "b", last: "c", row: -1, scope: "level" },
            { first: "a", last: "a", row: -1, scope: "level" },
        ],
        resolve: () => null,
    }));
    start();
    drag.move(event(220));
    vi.advanceTimersByTime(20);
    const masks = document.querySelectorAll<HTMLElement>(sourceSelector);
    expect(masks).toHaveLength(1);
    expect(masks[0].style.clipPath).toContain("M0 0H300V40H0Z");
    end();
});

test("раздельные фрагменты сохраняют свои границы, отсечение слева не добавляет полоску", () => {
    const boxes = [
        { x: -40, y: 0, right: 100, bottom: 40 },
        { x: 200, y: 0, right: 300, bottom: 40 },
    ];
    expect(maskPath(boxes, 20, 1)).toBe("M20 0H100V40H20ZM201 0H300V40H201Z");
});

test("у ступенчатой маски остаётся заливка на стыке уровней и нет двойной непрозрачности", () => {
    const boxes = [
        { x: 0, y: 0, right: 200, bottom: 40 },
        { x: 100, y: 0, right: 200, bottom: 80 },
        { x: 200, y: 40, right: 300, bottom: 80 },
    ];
    const path = maskPath(boxes, 0, 1);
    expect(path).toContain("M0 0H200V40H0Z");
    expect(path).toContain("M101 41H300V80H101Z");
    expect(path).toContain("M101 40H200V41H101Z");
});

test.each(["blur", "lostpointercapture", "pointercancel"])(
    "после %s поздний pointerup не превращается в клик",
    type => {
        const { start, drag, end, onDrop, click, unlock } = setup();
        start();
        drag.move(event(220));
        window.dispatchEvent(Object.assign(new Event(type), { pointerId: 1 }));
        expect(drag.active()).toBe(false);
        expect(end()).toBe(true);
        expect(unlock).toHaveBeenCalledTimes(1);
        expect(onDrop).not.toHaveBeenCalled();
        expect(click).not.toHaveBeenCalled();
    }
);

test("при ошибке блокировки сбрасывает указатель и допускает следующий жест", () => {
    const { start, end, onPress, resetPointer, drag } = setup();
    onPress.mockImplementationOnce(() => {
        throw new Error("Сбой нажатия");
    });
    expect(() => start()).toThrow("Сбой нажатия");
    expect(resetPointer).toHaveBeenCalledTimes(1);
    expect(drag.active()).toBe(false);
    expect(end()).toBe(true);
    expect(start()).toBe(true);
    expect(end()).toBe(false);
});

test("при ошибке открытия превью очищает уже созданные слои, подписку и блокировку", () => {
    vi.spyOn(previewRenderer, "drawHeaderPreview").mockImplementation(() => undefined);
    const { start, drag, unlock, unsubscribe, end } = setup(undefined, lastLeaf, true);
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "showPopover");
    Object.defineProperty(HTMLElement.prototype, "showPopover", {
        configurable: true,
        value() {
            throw new Error("Сбой открытия");
        },
    });
    try {
        start();
        expect(() => drag.move(event(220))).toThrow("Сбой открытия");
        expect(document.querySelector(dragSelector)).toBeNull();
        expect(unsubscribe).toHaveBeenCalledTimes(1);
        expect(unlock).toHaveBeenCalledTimes(1);
        expect(end()).toBe(true);
    } finally {
        if (original) Object.defineProperty(HTMLElement.prototype, "showPopover", original);
        else Reflect.deleteProperty(HTMLElement.prototype, "showPopover");
    }
});

test("завершает перенос, даже если снаружи таблицы остановили всплытие pointerup", () => {
    const { start, drag, onDrop, unlock } = setup();
    const outside = document.createElement("div");
    document.body.append(outside);
    outside.addEventListener("pointerup", e => e.stopPropagation());
    start();
    drag.move(event(222));
    outside.dispatchEvent(
        Object.assign(new MouseEvent("pointerup", { bubbles: true, clientX: 310 }), { pointerId: 1 })
    );
    expect(drag.active()).toBe(false);
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(onDrop).not.toHaveBeenCalled();
    expect(document.querySelector(dragSelector)).toBeNull();
});

test("после короткого нажатия с остановленным pointerup превью не появляется", () => {
    const { start, scroller, drag, unlock, click } = setup();
    start();
    scroller.addEventListener("pointerup", e => e.stopPropagation());
    scroller.dispatchEvent(Object.assign(new MouseEvent("pointerup", { bubbles: true }), { pointerId: 1 }));
    // Движение мыши до страховочной отмены больше не является частью жеста.
    drag.move(event(220));
    vi.advanceTimersByTime(250);
    expect(drag.active()).toBe(false);
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(click).not.toHaveBeenCalled();
    expect(document.querySelector(dragSelector)).toBeNull();
});

test("обычный короткий клик обрабатывается один раз и не отменяет следующий жест", () => {
    const { start, scroller, drag, click, unlock, end } = setup();
    start();
    scroller.addEventListener("pointerup", e => drag.up(e), { once: true });
    scroller.dispatchEvent(Object.assign(new MouseEvent("pointerup", { bubbles: true }), { pointerId: 1 }));
    expect(click).toHaveBeenCalledTimes(1);
    start();
    vi.advanceTimersByTime(210);
    expect(drag.active()).toBe(true);
    expect(unlock).toHaveBeenCalledTimes(1);
    end();
});

test("синхронная отмена из правила захвата не оставляет слоёв без сессии", () => {
    const { start, drag, unlock } = setup(undefined, () => {
        window.dispatchEvent(new Event("blur"));
        return { leafKeys: ["a"], resolve: () => null };
    });
    start();
    drag.move(event(220));
    expect(drag.active()).toBe(false);
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(document.querySelector(dragSelector)).toBeNull();
});

test("при закреплённой первой колонке не измеряет скрытые прокруткой участки маски", () => {
    const keys = Array.from({ length: 10_000 }, (_, i) => String(i));
    const { start, drag, columns, layoutOptions, measured, end } = setup(
        undefined,
        () => ({
            leafKeys: keys.filter((_, i) => i % 2 !== 0),
            resolve: () => null,
        }),
        true,
        keys
    );
    vi.spyOn(previewRenderer, "drawHeaderPreview").mockImplementation(() => undefined);
    columns[0].sticky = true;
    columns[0].group = undefined;
    layoutOptions.visibleColumns = [0, 9997, 9998, 9999].map(sourceIndex => ({ sourceIndex }));
    start(120);
    drag.move(event(220));
    vi.advanceTimersByTime(20);
    expect(measured.mock.calls.length).toBeLessThan(20);
    end();
});

test("отмена при финальной проверке цели не применяет устаревшее решение", () => {
    const drop = vi.fn();
    const { start, drag, end, resetPointer } = setup(undefined, () => ({
        leafKeys: ["a"],
        resolve: () => {
            window.dispatchEvent(new Event("blur"));
            return { side: "after", drop };
        },
    }));
    start();
    drag.move(event(220));
    end();
    expect(drop).not.toHaveBeenCalled();
    expect(resetPointer).toHaveBeenCalledTimes(1);
});

test("при сужении окна превью помещается в доступную ширину без повторной отрисовки", () => {
    const { start, drag, end } = setup();
    start();
    drag.move(event(220));
    const previous = window.innerWidth;
    try {
        window.innerWidth = 94;
        window.dispatchEvent(new Event("resize"));
        vi.advanceTimersByTime(20);
        const node = document.querySelector<HTMLElement>(previewSelector);
        // Указатель остался на x=220, уже за правым краем нового окна.
        expect(node?.style.transform).toBe(`translate(24px,22px) scale(${70 / 85})`);
    } finally {
        window.innerWidth = previous;
        end();
    }
});

test("отмена из обработчика внешней цели не создаёт подпись после очистки", () => {
    const drop = vi.fn();
    const { start, drag, unlock, end } = setup(undefined, () => ({
        leafKeys: ["a"],
        resolve: (_hit, _candidate, area) => {
            if (area?.kind !== "outside") return null;
            window.dispatchEvent(new Event("blur"));
            return { outside: true, label: "Скрыть", drop };
        },
    }));
    start();
    drag.move(event(320));
    vi.advanceTimersByTime(20);
    expect(document.querySelector(dragSelector)).toBeNull();
    expect(drag.active()).toBe(false);
    expect(end()).toBe(true);
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(drop).not.toHaveBeenCalled();
});

test("перевод фокуса из сетки в поле отменяет жест до отпускания", () => {
    const { canvas, start, drag, end, onDrop, unlock } = setup();
    const input = document.createElement("input");
    document.body.append(input);
    canvas.tabIndex = 0;
    canvas.focus();
    start();
    drag.move(event(220));
    input.focus();
    expect(drag.active()).toBe(false);
    expect(document.querySelector(dragSelector)).toBeNull();
    expect(end()).toBe(true);
    expect(unlock).toHaveBeenCalledOnce();
    expect(onDrop).not.toHaveBeenCalled();
});

test.each(["move", "down"])("после пропуска pointerup событие %s не применяет старое действие", kind => {
    const drop = vi.fn();
    const { start, drag, scroller, unlock } = setup(undefined, () => ({
        leafKeys: ["a"],
        resolve: () => ({ outside: true, label: "Скрыть", drop }),
    }));
    scroller.setPointerCapture = vi.fn();
    scroller.hasPointerCapture = vi.fn(() => true);
    scroller.releasePointerCapture = vi.fn();
    start();
    drag.move(event(220));
    if (kind === "move") drag.move(event(340, 0));
    const input = document.createElement("input");
    document.body.append(input);
    for (const type of ["pointerdown", "pointerup"]) {
        input.dispatchEvent(Object.assign(new MouseEvent(type, { clientX: 340, bubbles: true }), { pointerId: 1 }));
    }
    expect(drop).not.toHaveBeenCalled();
    expect(drag.active()).toBe(false);
    expect(unlock).toHaveBeenCalledOnce();
    expect(scroller.setPointerCapture).toHaveBeenCalledWith(1);
    expect(scroller.releasePointerCapture).toHaveBeenCalledWith(1);
});

test("над обрезанной частью прокрученной шапки нет цели вставки или автопрокрутки", () => {
    const drop = vi.fn();
    const resolve = vi.fn((_hit, _candidate, area) =>
        area?.kind === "header" ? { side: "after" as const, drop } : null
    );
    const { drag, scroller, start, canvas } = setup(undefined, () => ({ leafKeys: ["a"], resolve }));
    start();
    drag.move(event(296));
    canvas.getBoundingClientRect = () => new DOMRect(0, 60, 300, 240);
    scroller.getBoundingClientRect = () => new DOMRect(0, 100, 300, 200);
    Object.defineProperties(scroller, { scrollWidth: { value: 600 }, clientWidth: { value: 300 } });
    drag.move(event(296, 1, 90));
    vi.advanceTimersByTime(35);
    drag.up(event(296, 0, 90) as PointerEvent);
    expect(resolve).toHaveBeenLastCalledWith(undefined, undefined, { kind: "outside", edges: [] });
    expect(scroller.scrollLeft).toBe(0);
    expect(drop).not.toHaveBeenCalled();
});

test.each([0, 1])("слитый лист %i в связке не обрезается и не захватывает чужую группу", full => {
    const { columns, header, measured, layoutOptions, start, drag, end } = setup(undefined, () => ({
        leafKeys: ["a", "b"],
        resolve: () => null,
    }));
    columns[full].spanGroupHeader = true;
    header.width = 300;
    header.height = 81;
    header.getBoundingClientRect = () => new DOMRect(0, 0, 300, 81);
    layoutOptions.headerHeight = 80;
    measured.mockImplementation((canvas, col) => ({
        ...bounds(canvas, col),
        y: col === full ? 0 : 40,
        height: col === full ? 80 : 40,
    }));
    start();
    drag.move(event(220));
    vi.advanceTimersByTime(20);
    const preview = document.querySelector<HTMLCanvasElement>(previewSelector);
    expect(preview?.height).toBe(68);
    const ctx = preview?.getContext("2d");
    expect(ctx?.rect).toHaveBeenCalledWith(full * 85, 0, 85, 68);
    expect(ctx?.rect).toHaveBeenCalledWith((1 - full) * 85, 34, 85, 34);
    const mask = document.querySelector<HTMLElement>(sourceSelector);
    expect(mask?.style.clipPath).toContain(`M${full * 101} 0H${full * 100 + 100}V40`);
    end();
});

test("для высоты исходной группы кадр не измеряет ширину всех её листьев", () => {
    const { start, measured, layoutOptions, drag, end } = setup(undefined, undefined, true);
    // В этой проверке кадр задаёт только высоты и регионы групп.
    layoutOptions.frame = {
        theme: {},
        headerGroups: { levels: 1, regions: [] },
        groupHeaderHeight: 40,
        headerHeight: 40,
    } as unknown as DrawGridArg;
    start();
    drag.move(event(250));
    measured.mockClear();
    vi.advanceTimersByTime(20);
    expect(measured.mock.calls.filter(call => call[2] === -2)).toHaveLength(0);
    end();
});

test("перенос сохраняется при переходе из canvas в доступную ячейку, но отменяется при выходе из сетки", () => {
    const { canvas, start, drag, end, onDrop, unlock } = setup();
    const cell = document.createElement("td");
    const input = document.createElement("input");
    canvas.append(cell);
    document.body.append(input);
    canvas.tabIndex = 0;
    cell.tabIndex = 0;
    canvas.focus();
    start();
    drag.move(event(220));
    cell.focus();
    expect(drag.active()).toBe(true);
    expect(document.querySelector(previewSelector)).not.toBeNull();
    input.focus();
    expect(drag.active()).toBe(false);
    expect(document.querySelector(dragSelector)).toBeNull();
    expect(end()).toBe(true);
    expect(unlock).toHaveBeenCalledOnce();
    expect(onDrop).not.toHaveBeenCalled();
});

test("следующее нажатие по меню сбрасывает пропущенное отпускание после Esc", () => {
    const { start, drag, end } = setup();
    start();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    drag.resetIgnoredUp();
    expect(end()).toBe(false);
});

test.each([1, 2, 3, 100])("действие скрытия для %i листьев и возврат над шапкой", count => {
    const keys = Array.from({ length: count }, (_, i) => String(i));
    const drop = vi.fn();
    const { start, drag, end, config, layoutOptions } = setup(
        undefined,
        () => ({
            leafKeys: keys,
            previewKeys: count === 100 ? undefined : [keys[0]],
            resolve: (_hit, _candidate, area) =>
                area?.kind === "outside" ? { outside: true, action: "hide", label: "Скрыть", drop } : null,
        }),
        count === 100,
        keys
    );
    vi.spyOn(previewRenderer, "drawHeaderPreview").mockImplementation(() => undefined);
    const icon = document.createElement("i");
    layoutOptions.config = {
        ...config,
        outsidePreview: { action: "hide", color: "red", icon: () => icon },
        formatCount: n => "N=" + n,
    };
    start();
    drag.move(event(220));
    vi.advanceTimersByTime(20);
    const preview = document.querySelector<HTMLElement>(previewSelector);
    if (!preview) throw new Error("Нет снимка");
    const width = preview.style.width;
    const image = preview.querySelector("canvas");
    drag.move(event(320));
    vi.advanceTimersByTime(20);
    expect(preview.style.outline).toContain("red");
    expect(preview.querySelectorAll("i")).toHaveLength(1);
    expect(preview.textContent).toBe(count > 1 ? "N=" + count : "");
    drag.move(event(210));
    vi.advanceTimersByTime(20);
    expect(preview.querySelector("i")).toBeNull();
    expect(preview.style.outline).toBe("");
    expect(preview.style.width).toBe(width);
    expect(preview.textContent).toBe(count === 100 ? "N=100" : "");
    expect(preview.querySelector("canvas")).toBe(image);
    end();
    expect(drop).not.toHaveBeenCalled();
});
