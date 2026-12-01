import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { BASE_PATH } from "@/lib/static-demo";

// 한글·라틴 글자 높이와 굵기가 맞는 Pretendard 하나만 쓴다
const pretendard = localFont({
  src: "../../node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2",
  variable: "--font-pretendard",
  weight: "45 920",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Paper Express",
  description: "근거를 확인한 논문만 인용 관계 지도로 보여 주고, 읽어 둔 Preprint의 Accept 소식을 알려 줍니다.",
  icons: { icon: `${BASE_PATH}/icon.svg` },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className={`${pretendard.variable} h-full`}>
      <body className="h-full" style={{ fontFamily: "var(--font-pretendard), Pretendard, system-ui, sans-serif" }}>
        {children}
      </body>
    </html>
  );
}
