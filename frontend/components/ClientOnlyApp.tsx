"use client";

import dynamic from "next/dynamic";

// The app reads the clock, localStorage and the desktop bridge on first render,
// and all of its data comes from the local backend at runtime. Rendering it on
// the client only keeps those values out of the prerender (cacheComponents).
const CollegeOSApp = dynamic(
  () => import("@/components/CollegeOSApp").then((m) => m.CollegeOSApp),
  {
    ssr: false,
    loading: () => <div className="min-h-screen bg-cos-bg" aria-busy="true" />,
  }
);

export function ClientOnlyApp() {
  return <CollegeOSApp />;
}
