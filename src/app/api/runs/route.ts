import { connection } from "next/server";
import { handle, ok } from "@/lib/api";
import { isDemoMode } from "@/lib/db";
import { issueWebUrl } from "@/lib/paperclip";
import { pollRuns } from "@/lib/runs";
import { capStatus, recentRuns } from "@/lib/runs-store";

export async function GET() {
  await connection();
  return handle(() =>
    ok({
      cap: capStatus(),
      runs: recentRuns().map((r) => ({ ...r, issueUrl: issueWebUrl(r.issue_identifier) })),
    }),
  );
}

/** 진행 상태를 지금 Paperclip에서 다시 읽기 */
export async function POST() {
  return handle(async () => {
    if (isDemoMode()) return ok({ polled: 0, demo: true });
    return ok(await pollRuns());
  });
}
