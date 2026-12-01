/**
 * agents/<version>/*.md 를 Paperclip 에이전트 지시문(AGENTS.md)에 반영한다.
 *   npm run agents:apply -- v2        # 반영
 *   npm run agents:apply -- v1        # 원래 지시문으로 되돌리기
 *   npm run agents:apply -- v2 --dry  # 바뀌는지 확인만
 * Paperclip이 리비전 기록을 남기므로 Paperclip UI에서도 되돌릴 수 있다.
 */
import "./env";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { agentId, paperclipUrl } from "../src/lib/paperclip";

const version = process.argv[2];
const dry = process.argv.includes("--dry");
if (!version || !/^v\d+$/.test(version)) {
  console.error("사용법: npm run agents:apply -- v2 [--dry]");
  process.exit(1);
}

const FILES = { ceo: "ceo.md", digger: "digger.md", summarizer: "summarizer.md" } as const;

async function main() {
  for (const [who, file] of Object.entries(FILES) as [keyof typeof FILES, string][]) {
    const content = fs.readFileSync(path.join("agents", version, file), "utf8");
    const id = await agentId(who);
    const bundle = (await (await fetch(`${paperclipUrl()}/api/agents/${id}/instructions-bundle`)).json()) as {
      entryFile: string;
      files: { path: string; contentHash: string }[];
    };
    const entry = bundle.files.find((f) => f.path === bundle.entryFile);
    const newHash = crypto.createHash("sha256").update(content, "utf8").digest("hex");
    if (entry?.contentHash === newHash) {
      console.log(`${who}: 이미 ${version}과 같음`);
      continue;
    }
    if (dry) {
      console.log(`${who}: 바뀜 (${bundle.entryFile}, ${content.split("\n").length}줄)`);
      continue;
    }
    const res = await fetch(`${paperclipUrl()}/api/agents/${id}/instructions-bundle/file`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: bundle.entryFile, content, baseHash: entry?.contentHash ?? null }),
    });
    if (!res.ok) throw new Error(`${who} 반영 실패 ${res.status}: ${(await res.text()).slice(0, 300)}`);
    console.log(`${who}: ${version} 반영 완료`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
