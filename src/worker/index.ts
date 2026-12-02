/**
 * 웹과 별도로 도는 worker. 로그인하면 LaunchAgent가 켠다 (scripts/autostart.sh).
 *  - 1분마다: 새 논문 보강(S2·arXiv·OpenReview), 승인 논문 GitHub 저장소 정보(④, 7일마다), Paperclip 진행 상태
 *  - 하루 한 번: Watcher(억셉·인용 변화) + 주제마다 새 논문 찾기 (DAILY_SEARCH=1)
 *  - 일주일 한 번: 새 승인 논문이 생긴 주제의 지도 해설 (AUTO_DISPATCH=1일 때만)
 *  - 1분마다: 가드레일(인젝션 흔적·근거 대조) → 확인된 기준이 없는 Verified는 보류하고 사람 검토로
 *  - 바뀐 것이 있으면: Markdown 지식베이스(KB_DIR) 다시 쓰기
 *
 * 정해진 시각(cron) 대신 "오늘 아직 안 했으면 지금" 방식이라, 노트북이 꺼져 있거나 잠들어 있다가
 * 켜지면 그때 바로 한 번 돈다. 같은 날 다시 켜도 다시 돌지 않는다.
 */
import "../../scripts/env";
import { refreshRepoFacts } from "../lib/audits";
import { isoWeek, runDaily, today } from "../lib/daily";
import { all, getSetting, isDemoMode, setSetting } from "../lib/db";
import { runGuards } from "../lib/guard";
import { syncKb } from "../lib/kb";
import { flushNotifications } from "../lib/notify";
import { dispatchInsight, insightStale } from "../lib/insights";
import { paperclipHealth } from "../lib/paperclip";
import { dispatchRereviews, pollRuns } from "../lib/runs";
import { refreshPapers } from "../lib/watch";

const log = (...a: unknown[]) => console.log(new Date().toLocaleString("ko-KR"), ...a);
let busy = false;
/** 1이면 Watcher가 찾은 재검수·주간 지도 해설을 바로 Paperclip 티켓으로 보냄 */
const autoDispatch = () => process.env.AUTO_DISPATCH === "1" && !isDemoMode();
/** 1이면 하루 한 번 주제마다 새 논문 찾기 */
const dailySearch = () => process.env.DAILY_SEARCH === "1" && !isDemoMode();

const errMsg = (e: unknown) => String(e instanceof Error ? e.message : e);

/** 하루 한 번: Watcher + 새 논문 찾기. Paperclip이 아직 안 떴으면 다음 tick에 다시 */
async function daily() {
  if (isDemoMode()) return;
  await runDaily({ dispatch: autoDispatch(), search: dailySearch(), log });
}

/** 일주일 한 번: 지도 해설 (AUTO_DISPATCH=1) */
async function weekly() {
  if (!autoDispatch() || getSetting("weekly:last_week") === isoWeek()) return;
  if (!(await paperclipHealth()).ok) return;
  setSetting("weekly:last_week", isoWeek());
  for (const t of all<{ id: string }>("SELECT id FROM topics")) {
    if (!insightStale(t.id)) continue;
    try {
      const r = await dispatchInsight(t.id);
      log(`지도 해설 ${t.id}: ${r.issue}`);
    } catch (e) {
      log(`지도 해설 ${t.id} 건너뜀:`, errMsg(e));
    }
  }
}

async function tick() {
  if (busy) return;
  busy = true;
  try {
    const rep = await refreshPapers({ onlyNew: true });
    if (rep.checked > 0) log(`새 논문 보강 ${rep.checked}편, 변화 ${rep.changes.length}, 새 엣지 ${rep.newEdges.length}`, rep.errors);
    if (autoDispatch() && rep.changes.some((c) => c.change.type !== "new_version")) await dispatchRereviews();
    const rf = await refreshRepoFacts(2).catch((e) => {
      log("저장소 정보 갱신 실패:", errMsg(e));
      return null;
    });
    if (rf?.refreshed) log(`저장소 정보 ${rf.refreshed}개 갱신`);
    await daily();
    await weekly();
    try {
      const g = runGuards();
      if (g.flagged || g.held.length || g.released.length) log(`가드레일: 새 표시 ${g.flagged}건, 보류 ${g.held.join(", ") || "없음"}, 해제 ${g.released.join(", ") || "없음"}`);
    } catch (e) {
      log("가드레일 점검 실패:", errMsg(e));
    }
    try {
      const kb = syncKb();
      if (kb?.written || kb?.removed) log(`지식베이스 ${kb.written}개 갱신, ${kb.removed}개 지움 (${kb.dir})`);
    } catch (e) {
      log("지식베이스 내보내기 실패:", errMsg(e));
    }
    const sent = await flushNotifications().catch(() => 0);
    if (sent) log(`알림 ${sent}건`);
    if (!isDemoMode()) {
      const p = await pollRuns().catch((e) => {
        log("진행 상태 갱신 실패:", errMsg(e));
        return null;
      });
      if (p?.polled) log(`실행 ${p.polled}건 상태 갱신`);
    }
  } catch (e) {
    log("tick 오류:", e);
  } finally {
    busy = false;
  }
}

log(
  `worker 시작 — 하루 한 번 Watcher${dailySearch() ? " + 새 논문 찾기" : ""} (오늘 실행: ${getSetting("daily:last_date") === today() ? "완료" : "대기"}), 자동 전송 ${autoDispatch() ? "켜짐" : "꺼짐"}${isDemoMode() ? " (데모 모드)" : ""}`,
);
setInterval(tick, 60_000);
void tick();
