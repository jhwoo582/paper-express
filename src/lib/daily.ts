/**
 * 하루 한 번: Watcher(억셉·인용 변화) + 주제마다 새 논문 찾기(DAILY_SEARCH=1).
 * worker가 1분마다 부르고(오늘 이미 했으면 건너뜀), `npm run daily`로 손으로도 돌릴 수 있다(force).
 */
import { addEvent, all, getSetting, isDemoMode, setSetting } from "./db";
import { paperclipHealth } from "./paperclip";
import { startTopicRun } from "./runs";
import { runWatcher } from "./watcher-job";

export const today = () => new Date().toLocaleDateString("sv-SE");
/** ISO 주 (월요일 시작) */
export function isoWeek(d = new Date()) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const w = Math.ceil(((t.getTime() - Date.UTC(y, 0, 1)) / 86400000 + 1) / 7);
  return `${y}-W${String(w).padStart(2, "0")}`;
}
const errMsg = (e: unknown) => String(e instanceof Error ? e.message : e);

export async function runDaily(opts: { force?: boolean; dispatch?: boolean; search?: boolean; log?: (...a: unknown[]) => void } = {}) {
  const log = opts.log ?? console.log;
  if (isDemoMode()) return { ran: false, reason: "데모 모드" };
  if (!opts.force && getSetting("daily:last_date") === today()) return { ran: false, reason: "오늘 이미 실행" };
  const pc = await paperclipHealth();
  if (!pc.ok) {
    log("오늘 실행 대기: Paperclip 응답 없음");
    return { ran: false, reason: "Paperclip 응답 없음" };
  }
  setSetting("daily:last_date", today());
  log(`오늘(${today()}) 실행 시작`);

  try {
    const r = await runWatcher({ dispatch: opts.dispatch ?? false });
    log(`Watcher: ${r.checked}편 확인, 변화 ${r.changes}건, 재검수 ${r.dispatched ? r.dispatched.issue : "없음"}`);
  } catch (e) {
    log("Watcher 오류:", errMsg(e));
  }

  const started: string[] = [];
  if (opts.search ?? process.env.DAILY_SEARCH === "1") {
    // 그 주의 첫 실행은 넓은 검색(sweep), 나머지 날은 새 프리프린트만(daily)
    const mode = getSetting("sweep:last_week") === isoWeek() ? "daily" : "sweep";
    if (mode === "sweep") setSetting("sweep:last_week", isoWeek());
    log(`검색 방식: ${mode === "sweep" ? "주간 넓은 검색" : "새 프리프린트"}`);
    for (const t of all<{ id: string; name: string }>("SELECT id, name FROM topics ORDER BY created_at")) {
      try {
        const r = await startTopicRun(t.id, { mode });
        started.push(`${t.name} ${r.issue}`);
        log(`새 논문 찾기 ${t.id}: ${r.issue}`);
      } catch (e) {
        log(`새 논문 찾기 ${t.id} 건너뜀:`, errMsg(e));
        addEvent(null, "daily_skipped", `${t.name} 오늘 찾기 건너뜀 — ${errMsg(e)}`, { topic: t.id });
      }
    }
    setSetting("daily:last_runs", JSON.stringify({ date: today(), started }));
  }
  return { ran: true, started };
}
