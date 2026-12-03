import type { NextConfig } from "next";

const isDesktopExport = process.env.DESKTOP_EXPORT === "1";

const nextConfig: NextConfig = {
  ...(isDesktopExport
    ? {
        output: "export",
        images: { unoptimized: true },
      }
    : {
        cacheComponents: true,
        partialPrefetching: true,
      }),
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
