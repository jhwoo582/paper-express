import type { Metadata } from "next";
import Link from "next/link";
import SettingsApp from "@/components/SettingsApp";
import { STATIC_DEMO } from "@/lib/static-demo";

export const metadata: Metadata = { title: "설정 · Paper Express" };

export default function SettingsPage() {
  if (STATIC_DEMO) {
    return (
      <main className="mx-auto max-w-xl px-6 py-20">
        <h1 className="text-2xl font-extrabold tracking-[-0.02em]">읽기 전용 데모입니다</h1>
        <p className="mt-3 text-muted-foreground">설정, 에이전트 실행, 알림은 로컬에 설치했을 때 쓸 수 있습니다.</p>
        <Link href="/" className="mt-6 inline-block font-semibold underline underline-offset-4">
          노선도로 돌아가기
        </Link>
      </main>
    );
  }
  return <SettingsApp />;
}
