import { renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { type HeaderDrag, useHeaderDrag } from "../src/internal/data-grid/use-header-drag.js";

afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
});

const bounds = (_canvas: HTMLCanvasElement, col: number) => ({ x: col * 100, y: 0, width: 101, height: 40 });
const event = (clientX: number) =>
    Object.assign(new MouseEvent("pointermove", { clientX, clientY: 10 }), { pointerType: "mouse", pointerId: 1 });
const indicatorSelector = "[data-header-drag=indicator]";
const previewSelector = "[data-header-drag=preview]";
const dragSelector = "[data-header-drag]";

function setup(
    isHandle?: (key: string, col: number, row: number, x: number, y: number) => boolean,
    resolveDrag?: HeaderDrag["resolveDrag"]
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
        return {
            kind: "header",
            location: [col, -1],
            group: "",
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
    };
    const click = vi.fn();
    const onDrop = vi.fn();
    const unlock = vi.fn();
    const onPress = vi.fn(() => unlock);
    const config = { isHandle, resolveDrag, canDrag: () => true, canDrop: () => true, onDrop, onPress };
    const { result } = renderHook(() =>
        useHeaderDrag(() => ({
            canvas,
            header,
            scroller,
            config,
            width: 300,
            headerHeight: 40,
            pinnedWidth: 0,
            hit,
            bounds,
            background: "white",
            accent: "blue",
            columns: ["a", "b", "c"].map(id => ({ id, sticky: false })),
        }))
    );
    const drag = result.current;
    const start = (x = 40) => drag.down(event(x) as PointerEvent, hit(canvas, x), click);
    const end = () => drag.up(event(278) as PointerEvent);
    return { start, end, drag, click, onDrop, onPress, unlock };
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
    const shade = document.querySelector<HTMLElement>("[data-header-drag=source]");
    const line = document.querySelector<HTMLElement>(indicatorSelector);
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
