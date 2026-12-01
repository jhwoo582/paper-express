/** tsx로 도는 worker·스크립트에서 .env.local을 읽는다 (Next.js는 자동으로 읽음) */
for (const f of [".env.local", ".env"]) {
  try {
    process.loadEnvFile(f);
  } catch {
    // 파일 없음
  }
}
