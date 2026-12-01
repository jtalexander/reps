import type { NextConfig } from "next";

// Cache Components stays off: every page is per-team and per-user, so pages
// render on each request rather than risk serving a cached view across teams.
const nextConfig: NextConfig = {
  serverExternalPackages: ["@napi-rs/canvas", "pdfjs-dist"],
  // pdfjs loads its worker with a runtime import("./pdf.worker.mjs") that file
  // tracing can't see; ship it with every server function that renders PDFs.
  outputFileTracingIncludes: {
    "/t/**": ["./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs"],
  },
  // A team's public player pages are made to be embedded in the program's own
  // website, and are kept out of search engines: players are found through the
  // program's link, not by searching a minor's name.
  async headers() {
    return [
      { source: "/p/:path*", headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }, { key: "X-Robots-Tag", value: "noindex, nofollow" }] },
      { source: "/consent/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Referrer-Policy", value: "no-referrer" }] },
      { source: "/trainer/join/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
    ];
  },
  experimental: { serverActions: { bodySizeLimit: "60mb" } },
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
