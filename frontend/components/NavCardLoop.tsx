"use client";

import React, { useEffect, useRef, useState } from "react";

/**
 * The four section cards as an endless loop that works exactly like the LIVE ticker on the left
 * (TickerCarousel), as its own separate loop: a native horizontal scroller holding three copies of
 * the cards, auto-rotating at 42px/s, paused while hovered, and scrollable by hand with a touchpad
 * or mouse wheel. There is no grab-to-move, so a click always opens the card under the pointer.
 * The scroll position wraps by one copy's width, so it never reaches an end.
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

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    const step = (ts: number) => {
      const dt = Math.min(50, ts - lastTs);
      lastTs = ts;
      const el = scrollerRef.current;
      if (el && !isPaused) {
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

  return (
    <div
      ref={scrollerRef}
      data-testid={testId}
      data-paused={isPaused ? "true" : "false"}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onWheel={handleWheel}
      onScroll={handleScroll}
      className="cos-loop flex items-stretch overflow-x-auto no-scrollbar py-1"
    >
      {[0, 1, 2].map((copyIdx) => (
        <div
          key={copyIdx}
          className="flex shrink-0"
          // The copies stay clickable (most of the time a copy is what's on screen) but are hidden
          // from screen readers, and their cards are left out of the Tab order.
          aria-hidden={copyIdx === 0 ? undefined : true}
        >
          {renderCards(copyIdx !== 0)}
        </div>
      ))}
    </div>
  );
}
