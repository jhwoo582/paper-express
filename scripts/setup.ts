/**
 * 처음 설치: npm run setup
 *  1. Node 버전 확인 (내장 SQLite 때문에 22.13 이상)
 *  2. .env.local 만들기 (없을 때만, INGEST_TOKEN은 무작위)
 *  3. DB 만들기
 *  4. 다음 할 일 안내
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error(`Node ${process.versions.node}: 22.13 이상이 필요합니다 (node:sqlite).`);
  process.exit(1);
}
console.log(`✓ Node ${process.versions.node}`);

const env = path.resolve(".env.local");
if (fs.existsSync(env)) {
  console.log("✓ .env.local 있음 (그대로 둠)");
} else {
  const example = fs.readFileSync(path.resolve(".env.example"), "utf8");
  fs.writeFileSync(env, example.replace(/^INGEST_TOKEN=.*$/m, `INGEST_TOKEN=${crypto.randomBytes(18).toString("base64url")}`));
  console.log("✓ .env.local 만듦 (INGEST_TOKEN 자동 생성)");
}

async function main() {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // 없으면 기본값
  }
  const { db, dbPath } = await import("../src/lib/db");
  db();
  console.log(`✓ DB 준비: ${path.relative(process.cwd(), dbPath())}`);
  console.log(`
  다음 할 일
    · 먼저 둘러보기:        npm run demo            (에이전트 없이 데모 데이터로 노선도)
    · 실제로 쓰기:
        1. Paperclip을 실행하고 회사 하나에 CEO / Digger / Summarizer 에이전트를 만든다
        2. .env.local에 PAPERCLIP_COMPANY_ID를 넣는다 (주제 도우미를 쓰려면 OPENROUTER_API_KEY도)
        3. npm run agents:apply -- v2   (에이전트 지시문 넣기)
        4. npm run dev                  (웹 localhost:3000 + worker)
        5. 화면의 설정에서 연결 상태를 확인하고, + 로 첫 주제를 만든다
    · macOS에서 로그인할 때 자동으로 켜기: npm run autostart:install
  `);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
