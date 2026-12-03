"use client";

import React, { useEffect, useRef, useState } from "react";

/**
 * The four section cards as an endless loop that works exactly like the LIVE ticker on the left
 * (TickerCarousel), as its own separate loop: a native horizontal scroller holding three copies of
 * the cards, auto-rotating at 42px/s, paused while hovered, and scrollable by hand with a touchpad,
 * mouse wheel or drag. The scroll position wraps by one copy's width, so it never reaches an end.
 */
export function NavCardLoop({
  renderCards,
  speed = 42,
  testId,
}: {
  /** Renders one copy of the cards. `clone` is true for the two extra copies. */
  renderCards: (clone: boolean) => React.ReactNode;
  speed?: number;
  testId?: string;
}) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const floatScrollRef = useRef<number>(0);
  const [isPaused, setIsPaused] = useState(false);
  const dragState = useRef({ active: false, startX: 0, scrollLeft: 0, moved: 0 });

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    const step = (ts: number) => {
      const dt = Math.min(50, ts - lastTs);
      lastTs = ts;
      const el = scrollerRef.current;
      if (el && !isPaused && !dragState.current.active) {
        const cycleWidth = el.scrollWidth / 3;
        if (cycleWidth > 10) {
          if (floatScrollRef.current === 0) floatScrollRef.current = cycleWidth;
          floatScrollRef.current += (dt / 1000) * speed;
          if (floatScrollRef.current >= cycleWidth * 2) floatScrollRef.current -= cycleWidth;
          else if (floatScrollRef.current < cycleWidth) floatScrollRef.current += cycleWidth;
          el.scrollLeft = floatScrollRef.current;
        }
      } else if (el) {
        floatScrollRef.current = el.scrollLeft;
      }
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPaused, speed]);

  const wrapManualScroll = (el: HTMLDivElement) => {
    const cycleWidth = el.scrollWidth / 3;
    if (cycleWidth <= 10) return;
    if (el.scrollLeft >= cycleWidth * 2) el.scrollLeft -= cycleWidth;
    else if (el.scrollLeft <= 2) el.scrollLeft += cycleWidth;
    floatScrollRef.current = el.scrollLeft;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = scrollerRef.current;
    if (!el) return;
    // A touchpad's sideways swipe already scrolls this native scroller; a mouse wheel's vertical
    // turn doesn't, so translate that one into sideways movement.
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.scrollLeft += e.deltaY;
    wrapManualScroll(el);
  };
  const handleScroll = () => {
    const el = scrollerRef.current;
    if (!el) return;
    const cycleWidth = el.scrollWidth / 3;
    if (el.scrollLeft >= cycleWidth * 2 || el.scrollLeft <= 2) wrapManualScroll(el);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = scrollerRef.current;
    if (!el) return;
    dragState.current = { active: true, startX: e.clientX, scrollLeft: el.scrollLeft, moved: 0 };
  };
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = scrollerRef.current;
    if (!el || !dragState.current.active) return;
    const dx = e.clientX - dragState.current.startX;
    dragState.current.moved = Math.max(dragState.current.moved, Math.abs(dx));
    el.scrollLeft = dragState.current.scrollLeft - dx;
    wrapManualScroll(el);
  };
  const handlePointerUp = () => {
    dragState.current.active = false;
  };
  // A drag is not a click: swallow the click that ends a drag so it doesn't open a section.
  const handleClickCapture = (e: React.MouseEvent) => {
    if (dragState.current.moved >= 6) {
      e.stopPropagation();
      e.preventDefault();
    }
    dragState.current.moved = 0;
  };

  return (
    <div
      ref={scrollerRef}
      data-testid={testId}
      data-paused={isPaused ? "true" : "false"}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => {
        setIsPaused(false);
        dragState.current.active = false;
      }}
      onWheel={handleWheel}
      onScroll={handleScroll}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onClickCapture={handleClickCapture}
      className="cos-loop flex items-stretch overflow-x-auto no-scrollbar cursor-grab active:cursor-grabbing select-none py-1"
    >
      {[0, 1, 2].map((copyIdx) => (
        <div
          key={copyIdx}
          className="flex shrink-0"
          aria-hidden={copyIdx === 0 ? undefined : true}
          inert={copyIdx === 0 ? undefined : true}
        >
          {renderCards(copyIdx !== 0)}
        </div>
      ))}
    </div>
  );
}
