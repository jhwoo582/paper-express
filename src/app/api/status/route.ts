import { connection } from "next/server";
import { handle, ok } from "@/lib/api";
import { get, getSetting, isDemoMode } from "@/lib/db";
import { openRouterReady } from "@/lib/openrouter";
import { agentId, paperclipHealth } from "@/lib/paperclip";
import { capStatus } from "@/lib/runs-store";

export async function GET() {
  await connection();
  return handle(async () => {
    const counts = get<{ papers: number; approved: number; edges: number; queued: number }>(
      `SELECT (SELECT COUNT(*) FROM papers) AS papers,
              (SELECT COUNT(*) FROM papers WHERE verdict = 'approved') AS approved,
              (SELECT COUNT(*) FROM edges WHERE type = 'cites') AS edges,
              (SELECT COUNT(*) FROM rereview_queue WHERE run_id IS NULL) AS queued`,
    );
    const paperclip = isDemoMode() ? { ok: false, demo: true } : await paperclipHealth();
    // 에이전트 세 역할을 Paperclip에서 찾을 수 있는지 (처음 설정 안내용)
    const agents: Record<string, boolean> = {};
    for (const who of ["ceo", "digger", "summarizer"] as const) agents[who] = paperclip.ok ? await agentId(who).then(() => true, () => false) : false;
    const topics = get<{ n: number }>("SELECT COUNT(*) AS n FROM topics")?.n ?? 0;
    return ok({
      demo: isDemoMode(),
      paperclip,
      agents,
      openRouter: openRouterReady(),
      node: process.versions.node,
      topics,
      s2Key: !!process.env.S2_API_KEY,
      autoDispatch: process.env.AUTO_DISPATCH === "1",
      watcherLastRun: getSetting("watcher:last_run") ?? null,
      cap: capStatus(),
      counts,
    });
  });
}
