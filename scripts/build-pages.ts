/**
 * GitHub Pages용 읽기 전용 데모를 만든다.
 *   npm run pages:build          → dist-pages/  (정적 사이트)
 *   NEXT_PUBLIC_BASE_PATH=/repo  저장소 이름 아래에 올릴 때 (워크플로가 넣어 줌)
 *
 * 1) seed/demo.json으로 임시 DB를 만들고
 * 2) 화면이 부르는 GET API를 실제 라우트 코드로 불러 JSON 파일로 떠 두고
 * 3) NEXT_PUBLIC_STATIC_DEMO=1로 next build (API 없이 화면만 내보냄)
 * 4) 떠 둔 JSON·BibTeX를 결과물에 넣는다
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "dist-pages");

async function main() {
  // 1) 데모 DB (data/demo.db, 앱 DB와 따로)
  run("npx", ["tsx", "scripts/demo-data.ts", "build"], {});
  process.env.DB_PATH = path.join(ROOT, "data", "demo.db");
  process.env.DEMO_MODE = "1";

  const { staticFile, DATA_DIR } = await import("../src/lib/static-demo");
  const { all } = await import("../src/lib/db");
  const { buildGraph } = await import("../src/lib/graph");
  const { eventsView, insightView, paperView, topicsView } = await import("../src/lib/views");
  const { toBibtex } = await import("../src/lib/bibtex");
  const { reviewHistory, reviewQueue } = await import("../src/lib/review");
  const { evalMetrics, evalReportMarkdown, labelTasks } = await import("../src/lib/eval");
  const { getCriteria } = await import("../src/lib/criteria");
  const { buildCorpus, kindLabel } = await import("../src/lib/ask");

  // 2) 화면이 부르는 GET 주소마다 라우트와 같은 조회 결과를 파일로 (MapApp · InsightPanel · PaperDetail · NewsFeed)
  const files = new Map<string, string>();
  const take = (apiPath: string, data: unknown) => files.set(staticFile(apiPath), JSON.stringify(data));

  const topicIds = all<{ id: string }>("SELECT id FROM topics ORDER BY created_at").map((t) => t.id);
  for (const t of ["", ...topicIds]) {
    take(`/api/graph?${new URLSearchParams({ topic: t, rejected: "1", similar: "1" })}`, buildGraph({ topic: t || null, rejected: true, similar: true, neighbors: false }));
  }
  take("/api/graph?rejected=1", buildGraph({ topic: null, rejected: true, similar: false, neighbors: false }));
  take("/api/events?scope=public&limit=60", eventsView({ pub: true, limit: 60 }));
  take("/api/topics", topicsView());
  for (const t of topicIds) take(`/api/insights?topic=${encodeURIComponent(t)}`, insightView(t));
  const paperIds = all<{ id: string }>("SELECT id FROM papers").map((r) => r.id);
  // 데모에는 로컬 Paperclip 주소를 남기지 않음
  for (const id of paperIds) take(`/api/papers/${encodeURIComponent(id)}`, { ...paperView(id), issueUrl: null, reviews: paperView(id)?.reviews.map((r) => ({ ...r, issueUrl: null })) });

  // 사람 검토·평가 (데모에서는 읽기만)
  take("/api/review", { items: reviewQueue(), history: reviewHistory() });
  const metrics = evalMetrics();
  take("/api/eval", metrics);
  take("/api/eval/labels", { tasks: labelTasks(), criteria: getCriteria() });
  files.set(`${DATA_DIR}/eval-report.md`, evalReportMarkdown(metrics));

  // Ask: 데모에서는 질문을 못 보내므로, 평가 때 기록한 실제 질문·답변·출처를 그대로 다시 보여 준다
  const corpus = new Map(buildCorpus().map((c) => [c.id, c]));
  const samples = all<{ question: string; answer: string; sources: string }>("SELECT question, answer, sources FROM eval_ask ORDER BY created_at, question").map((r) => ({
    question: r.question,
    answer: r.answer,
    sources: (JSON.parse(r.sources) as string[]).flatMap((id, i) => {
      const c = corpus.get(id);
      return c ? [{ n: i + 1, id, paperId: c.paperId, topicId: c.topicId, name: c.name, kind: kindLabel(c.kind), status: c.status, text: c.text.slice(0, 600) }] : [];
    }),
  }));
  take("/api/ask/samples", { samples });

  // 주제 추가: 주제 도우미와 실제로 나눈 대화 기록 (seed/topic-chat.json)을 데모에서 재생
  const chat = path.join(ROOT, "seed", "topic-chat.json");
  if (fs.existsSync(chat)) take("/api/topic-assistant/demo", JSON.parse(fs.readFileSync(chat, "utf8")));

  // BibTeX: static-demo.ts의 bibtexHref와 같은 이름
  const bib = new Map<string, string>();
  const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, "_");
  for (const t of [null, ...topicIds]) {
    for (const watching of [false, true]) {
      bib.set(`${DATA_DIR}/bibtex/${safe(t ?? "all")}${watching ? "-watching" : ""}.bib`, toBibtex({ topic: t, watching }) + "\n");
    }
  }

  // 3) 정적 사이트 빌드
  fs.rmSync(OUT, { recursive: true, force: true });
  run("npx", ["next", "build"], { NEXT_PUBLIC_STATIC_DEMO: "1" });

  // 4) 데이터 넣기
  for (const [rel, body] of [...files, ...bib]) {
    const dst = path.join(OUT, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, body);
  }
  // Jekyll이 _next 폴더를 숨기지 않게
  fs.writeFileSync(path.join(OUT, ".nojekyll"), "");
  console.log(`\n데모 사이트: ${path.relative(ROOT, OUT)}/ (논문 ${paperIds.length}편, 주제 ${topicIds.length}개, 파일 ${files.size + bib.size}개)`);
  console.log(`미리 보기: npx serve ${path.relative(ROOT, OUT)}${process.env.NEXT_PUBLIC_BASE_PATH ? " (basePath가 있으면 하위 폴더로 옮겨서)" : ""}`);
}

function run(cmd: string, args: string[], env: Record<string, string>) {
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: "inherit", env: { ...process.env, ...env } });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(" ")} 실패 (${r.status})`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
