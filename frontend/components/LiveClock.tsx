"use client";

import React, { useEffect, useState } from "react";
import { useSettings } from "@/lib/settings";

/** Ticking clock for the overview header. It re-renders only itself once a second, not the app. */
export function LiveClock({ className = "" }: { className?: string }) {
  const format = useSettings().get<string>("overview.clockFormat");
  const [now, setNow] = useState<string>("");

  useEffect(() => {
    const update = () =>
      setNow(
        new Date().toLocaleTimeString("en-US", {
          hour12: format === "12h",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })
      );
    const init = window.setTimeout(update, 0);
    const t = window.setInterval(update, 1000);
    return () => {
      window.clearTimeout(init);
      window.clearInterval(t);
    };
  }, [format]);

  return (
    <span className={`font-mono-tech tabular-nums ${className}`} data-testid="live-clock" suppressHydrationWarning>
      {now || "--:--:--"}
    </span>
  );
}
