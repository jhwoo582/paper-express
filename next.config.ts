import type { NextConfig } from "next";

// `npm run pages:build`: GitHub Pages용 읽기 전용 정적 사이트. API 라우트(route.ts)는 빼고 화면(.tsx)만 내보낸다
const pages = process.env.NEXT_PUBLIC_STATIC_DEMO === "1";

const nextConfig: NextConfig = {
  // 화면 녹화·스크린샷에 Next.js 개발 표시가 끼지 않게
  devIndicators: false,
  // 정적 내보내기에서는 부분 사전 렌더링을 못 씀
  cacheComponents: !pages,
  partialPrefetching: !pages,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  ...(pages && {
    output: "export",
    distDir: "dist-pages",
    basePath: process.env.NEXT_PUBLIC_BASE_PATH || undefined,
    pageExtensions: ["tsx"],
    images: { unoptimized: true },
  }),
};

export default nextConfig;
