import * as React from "react";
import type { GridMouseEventArgs } from "./event-args.js";
import { insideViewport } from "./header-drag-geometry.js";
import type { Layout } from "./header-drag-types.js";
import { point, readHeader, span, startVisuals } from "./header-drag-visuals.js";
import { isGroupEqual } from "./render/data-grid-lib.js";

export type { HeaderDrag } from "./header-drag-types.js";

function prepare(layout: Layout, ev: PointerEvent, args: GridMouseEventArgs) {
    const { config, canvas, scroller } = layout;
    if (!config || !canvas || !scroller || args.isEdge || ev.button !== 0 || ev.pointerType !== "mouse") return;
    const source = readHeader(layout, args);
    if (!source || !config.canDrag(source.key)) return;
    if (config.isHandle !== undefined) {
        const scale = canvas.getBoundingClientRect().width / layout.width;
        const x = (ev.clientX - source.bounds.x) / scale;
        const y = (ev.clientY - source.bounds.y) / scale;
        if (!config.isHandle(source.key, source.col, source.row, x, y)) return;
    }
    const range = span(layout, source);
    if (!range) return;
    return { source, range, config, canvas, scroller, unlock: config.onPress?.() };
}

export function useHeaderDrag(getLayout: () => Layout) {
    const latest = React.useRef(getLayout);
    // Esc завершает жест сразу. Последующий up той же мыши не должен стать кликом.
    const ignoredUp = React.useRef<number | undefined>(undefined);
    const session = React.useRef<
        | {
              pointerId: number;
              cancel: () => void;
              move: (ev: MouseEvent) => void;
              up: (ev: PointerEvent) => boolean;
              refresh: () => void;
          }
        | undefined
    >(undefined);
    React.useLayoutEffect(() => {
        latest.current = getLayout;
        session.current?.refresh();
    });
    React.useEffect(() => () => session.current?.cancel(), []);

    return React.useMemo(
        () => ({
            active() {
                return session.current !== undefined;
            },
            // Меню и действия групп могут завершить pointerdown до вызова down.
            resetIgnoredUp() {
                ignoredUp.current = undefined;
            },
            foreign(ev: PointerEvent) {
                return session.current !== undefined && session.current.pointerId !== ev.pointerId;
            },
            down(ev: PointerEvent, args: GridMouseEventArgs, click: (args: GridMouseEventArgs) => void) {
                if (session.current && session.current.pointerId !== ev.pointerId) return false;
                session.current?.cancel();
                const layout = latest.current();
                let press;
                try {
                    press = prepare(layout, ev, args);
                } catch (error) {
                    ignoredUp.current = ev.pointerId;
                    layout.resetPointer?.();
                    throw error;
                }
                if (!press) return false;
                const { source, range, config, canvas, scroller, unlock } = press;
                let x = ev.clientX;
                let y = ev.clientY;
                let moved = false;
                const displaced = (event: MouseEvent) =>
                    Math.hypot(event.clientX - ev.clientX, event.clientY - ev.clientY) >= 4;
                let frame = 0;
                let last = 0;
                let visual: ReturnType<typeof startVisuals>;
                let cancelled = false;
                let pointerReleased = false;
                const release = () => {
                    if (cancelled) return;
                    cancelled = true;
                    window.clearTimeout(timer);
                    window.cancelAnimationFrame(frame);
                    window.removeEventListener("keydown", keydown, true);
                    window.removeEventListener("blur", abort);
                    canvas.removeEventListener("focusout", focusOut);
                    window.removeEventListener("pointerdown", cancelPointer, true);
                    window.removeEventListener("pointerup", captureUp, true);
                    window.removeEventListener("contextmenu", blockMenu, true);
                    window.removeEventListener("pointercancel", cancelPointer, true);
                    window.removeEventListener("lostpointercapture", cancelPointer, true);
                    window.removeEventListener("scroll", schedule, true);
                    window.removeEventListener("resize", schedule);
                    if (scroller.hasPointerCapture?.(ev.pointerId)) scroller.releasePointerCapture(ev.pointerId);
                    const active = visual;
                    visual = undefined;
                    try {
                        active?.dispose();
                    } finally {
                        unlock?.();
                    }
                };
                function blockMenu(event: MouseEvent) {
                    const path = event.composedPath();
                    if (!path.includes(canvas) && !path.includes(scroller)) return;
                    event.preventDefault();
                    event.stopPropagation();
                }
                function captureUp(event: PointerEvent) {
                    if (event.pointerId !== ev.pointerId) return;
                    pointerReleased = true;
                    // Вне грида родитель может остановить всплытие pointerup. Не ждём
                    // обычного обработчика, но даём ему поглотить этот же up без клика.
                    if (visual) {
                        ignoredUp.current = ev.pointerId;
                        session.current?.up(event);
                    } else if (event.target !== canvas && event.target !== scroller) {
                        abort();
                    } else {
                        // Нормальный клик завершится при всплытии и снимет таймер в release.
                        // Если всплытие остановили, вместо отложенного старта отменяем захват.
                        window.clearTimeout(timer);
                        timer = window.setTimeout(abort, 0);
                    }
                }
                function focusOut(event: FocusEvent) {
                    // Glide переводит фокус в ячейку доступной таблицы внутри canvas.
                    // focusout всплывает и от этой ячейки, когда фокус уходит из грида.
                    const next = event.relatedTarget;
                    if (!(next instanceof Node && canvas.contains(next))) abort();
                }
                function cancelPointer(event: PointerEvent) {
                    if (event.pointerId === ev.pointerId) abort();
                }
                function cancel() {
                    if (cancelled) return;
                    session.current = undefined;
                    try {
                        layout.resetPointer?.();
                    } finally {
                        release();
                    }
                }
                function abort() {
                    ignoredUp.current = ev.pointerId;
                    cancel();
                }
                function keydown(e: KeyboardEvent) {
                    if (e.key === "Escape" && !cancelled) {
                        e.stopPropagation();
                        e.preventDefault();
                        abort();
                    }
                }
                function draw(time: number) {
                    frame = 0;
                    if (!visual) return;
                    const current = latest.current();
                    const rect = canvas.getBoundingClientRect();
                    const viewport = scroller.getBoundingClientRect();
                    const maxScroll = scroller.scrollWidth - scroller.clientWidth;
                    const scrollable = moved && current.config?.autoScroll !== false && maxScroll > 0;
                    const previous = scroller.scrollLeft;
                    try {
                        visual.update(current, x, y, moved, rect, viewport);
                    } catch (error) {
                        abort();
                        throw error;
                    }
                    if (cancelled || !scrollable) return;
                    const left = rect.left + (current.pinnedWidth * rect.width) / current.width;
                    if (x < left || !insideViewport(rect, x, y, viewport)) return;
                    const edge = Math.min(32, (rect.right - left) / 3);
                    const depth = 1 - Math.min(x - left, rect.right - x) / edge;
                    if (depth <= 0) return;
                    const direction = x - left < edge ? -1 : 1;
                    const step = Math.max(1, Math.min(time - last, 32) * 0.72 * depth * depth);
                    last = time;
                    const next = Math.max(0, Math.min(maxScroll, previous + direction * step));
                    if (next !== previous) {
                        scroller.scrollLeft = next;
                        schedule();
                    }
                }
                function schedule() {
                    if (visual && !frame) frame = window.requestAnimationFrame(draw);
                }
                const begin = () => {
                    if (cancelled || visual) return;
                    window.clearTimeout(timer);
                    const current = latest.current();
                    // Даже если первый pointermove пришёл над соседней колонкой,
                    // снимаем шапку в исходной точке нажатия.
                    const hit = readHeader(current, current.hit(canvas, ev.clientX, ev.clientY));
                    if (
                        !hit ||
                        hit.key !== source.key ||
                        hit.col !== source.col ||
                        hit.row !== source.row ||
                        current.config?.canDrag(source.key) !== true
                    )
                        return abort();
                    const plan = current.config.resolveDrag(point(current, hit, ev.clientX, ev.clientY));
                    if (cancelled) return;
                    if (plan === null) return abort();
                    const layers = startVisuals(current, hit, range, abort, plan);
                    // Пользовательский рендерер может закрыть таблицу синхронно.
                    if (cancelled) return layers?.dispose();
                    if (!layers) return abort();
                    visual = layers;
                    // Захватываем указатель только при старте переноса. Короткий клик
                    // должен дойти до исходной цели обычным путём.
                    try {
                        scroller.setPointerCapture?.(ev.pointerId);
                    } catch (error) {
                        // Между нажатием и отложенным стартом указатель мог исчезнуть.
                        if (error instanceof DOMException && error.name === "NotFoundError") return abort();
                        throw error;
                    }
                    schedule();
                };
                const start = () => {
                    try {
                        begin();
                    } catch (error) {
                        abort();
                        throw error;
                    }
                };
                let timer = window.setTimeout(start, config.startDelayMs ?? 200);
                window.addEventListener("keydown", keydown, true);
                window.addEventListener("blur", abort);
                canvas.addEventListener("focusout", focusOut);
                window.addEventListener("pointerdown", cancelPointer, true);
                window.addEventListener("pointerup", captureUp, true);
                window.addEventListener("contextmenu", blockMenu, true);
                window.addEventListener("pointercancel", cancelPointer, true);
                window.addEventListener("lostpointercapture", cancelPointer, true);
                window.addEventListener("scroll", schedule, true);
                window.addEventListener("resize", schedule);
                session.current = {
                    pointerId: ev.pointerId,
                    cancel,
                    refresh() {
                        const current = latest.current();
                        if (
                            !current.config ||
                            (current.columns !== layout.columns &&
                                (current.columns.length !== layout.columns.length ||
                                    current.columns.some(
                                        (column, i) =>
                                            column.id !== layout.columns[i].id ||
                                            column.sticky !== layout.columns[i].sticky ||
                                            column.spanGroupHeader !== layout.columns[i].spanGroupHeader ||
                                            !isGroupEqual(column.group, layout.columns[i].group)
                                    )))
                        )
                            abort();
                        else schedule();
                    },
                    move(event) {
                        if (pointerReleased) return;
                        if ("pointerId" in event && event.pointerId !== ev.pointerId) return;
                        // Браузер мог отправить pointerup за пределами окна.
                        if ((event.buttons & 1) === 0) return abort();
                        x = event.clientX;
                        y = event.clientY;
                        moved ||= displaced(event);
                        if (!visual && moved) start();
                        schedule();
                    },
                    up(event) {
                        if (event.pointerId !== ev.pointerId) return false;
                        const consume = cancelled || visual !== undefined;
                        let apply;
                        try {
                            // Удержание лишь показывает снимок. Край ручки может совпадать с зоной вставки.
                            apply = visual?.update(
                                latest.current(),
                                event.clientX,
                                event.clientY,
                                moved || displaced(event)
                            );
                            if (cancelled) return true;
                        } finally {
                            if (consume) cancel();
                            else {
                                session.current = undefined;
                                release();
                            }
                        }
                        if (!consume) click(args);
                        apply?.();
                        return consume;
                    },
                };
                return true;
            },
            move(ev: MouseEvent) {
                session.current?.move(ev);
                return session.current !== undefined;
            },
            up(ev: PointerEvent) {
                if (ignoredUp.current !== undefined && ignoredUp.current === ev.pointerId) {
                    ignoredUp.current = undefined;
                    return true;
                }
                return session.current?.up(ev) === true;
            },
        }),
        []
    );
}
