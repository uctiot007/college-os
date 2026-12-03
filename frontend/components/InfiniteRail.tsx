"use client";

import React, { useEffect, useRef } from "react";

/**
 * Endless horizontal rail. It drifts left on its own and can be scrolled by hand with a touchpad
 * (two-finger swipe), a mouse wheel or by dragging, in either direction, forever: the content is
 * rendered twice and the offset wraps around at the width of one copy, so there is no seam.
 * Hovering pauses the drift; reduced motion turns the drift off but keeps manual scrolling.
 */
export function InfiniteRail({
  children,
  clone,
  speed = 18, // px per second
  motion = "full",
  testId,
}: {
  children: React.ReactNode;
  clone: React.ReactNode;
  speed?: number;
  motion?: "full" | "reduced" | "off";
  testId?: string;
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const firstRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const track = trackRef.current;
    const first = firstRef.current;
    if (!wrap || !track || !first) return;

    let offset = 0; // px scrolled to the left
    let velocity = 0; // momentum from wheel/drag, px per frame
    let hovering = false;
    let dragging: { x: number; last: number } | null = null;
    let lastT = performance.now();
    let raf = 0;
    const reduce =
      motion !== "full" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const wrapAround = () => {
      const w = first.offsetWidth;
      if (w <= 0) return;
      offset = ((offset % w) + w) % w;
    };

    const frame = (t: number) => {
      const dt = Math.min(0.05, (t - lastT) / 1000);
      lastT = t;
      if (!dragging) {
        if (!reduce && !hovering) offset += speed * dt;
        offset += velocity;
        velocity *= 0.9;
        if (Math.abs(velocity) < 0.05) velocity = 0;
      }
      wrapAround();
      track.style.transform = `translate3d(${-offset}px, 0, 0)`;
      track.dataset.offset = offset.toFixed(1);
      raf = window.requestAnimationFrame(frame);
    };
    raf = window.requestAnimationFrame(frame);

    const onWheel = (e: WheelEvent) => {
      // Touchpads send horizontal deltas; a plain mouse wheel sends vertical ones. Use whichever is
      // larger so both scroll the rail, and keep the page itself from scrolling.
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (d === 0) return;
      e.preventDefault();
      const px = e.deltaMode === 1 ? d * 16 : e.deltaMode === 2 ? d * wrap.clientWidth : d;
      offset += px;
      velocity = 0;
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      dragging = { x: e.clientX, last: e.clientX };
      velocity = 0;
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - dragging.last;
      dragging.last = e.clientX;
      if (Math.abs(e.clientX - dragging.x) > 4 && !wrap.hasPointerCapture(e.pointerId)) {
        wrap.setPointerCapture(e.pointerId);
      }
      offset -= dx;
      velocity = -dx;
    };
    const onUp = (e: PointerEvent) => {
      if (!dragging) return;
      const moved = Math.abs(e.clientX - dragging.x) > 4;
      dragging = null;
      if (wrap.hasPointerCapture(e.pointerId)) wrap.releasePointerCapture(e.pointerId);
      if (moved) {
        // A drag is not a click: swallow the click that follows on the card.
        const stop = (ev: Event) => {
          ev.stopPropagation();
          ev.preventDefault();
        };
        wrap.addEventListener("click", stop, { capture: true, once: true });
        window.setTimeout(() => wrap.removeEventListener("click", stop, { capture: true }), 50);
      }
    };
    const onEnter = () => (hovering = true);
    const onLeave = () => (hovering = false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") velocity = 12;
      else if (e.key === "ArrowLeft") velocity = -12;
    };

    wrap.addEventListener("wheel", onWheel, { passive: false });
    wrap.addEventListener("pointerdown", onDown);
    wrap.addEventListener("pointermove", onMove);
    wrap.addEventListener("pointerup", onUp);
    wrap.addEventListener("pointercancel", onUp);
    wrap.addEventListener("pointerenter", onEnter);
    wrap.addEventListener("pointerleave", onLeave);
    wrap.addEventListener("focusin", onEnter);
    wrap.addEventListener("focusout", onLeave);
    wrap.addEventListener("keydown", onKey);
    return () => {
      window.cancelAnimationFrame(raf);
      wrap.removeEventListener("wheel", onWheel);
      wrap.removeEventListener("pointerdown", onDown);
      wrap.removeEventListener("pointermove", onMove);
      wrap.removeEventListener("pointerup", onUp);
      wrap.removeEventListener("pointercancel", onUp);
      wrap.removeEventListener("pointerenter", onEnter);
      wrap.removeEventListener("pointerleave", onLeave);
      wrap.removeEventListener("focusin", onEnter);
      wrap.removeEventListener("focusout", onLeave);
      wrap.removeEventListener("keydown", onKey);
    };
  }, [speed, motion]);

  return (
    <div ref={wrapRef} className="cos-marquee" data-testid={testId} style={{ touchAction: "pan-y" }}>
      <div ref={trackRef} className="cos-marquee-track">
        <div ref={firstRef} className="flex">
          {children}
        </div>
        <div className="flex" aria-hidden="true" inert>
          {clone}
        </div>
      </div>
    </div>
  );
}
