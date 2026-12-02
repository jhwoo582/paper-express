/** 지식베이스를 지금 내보낸다: npm run kb:export (경로는 KB_DIR, 기본 data/kb) */
import "./env";
import { exportKb } from "../src/lib/kb";

const r = exportKb();
console.log(`지식베이스: ${r.dir}\n논문 ${r.papers}편, 주제 ${r.topics}개 / 새로 쓴 파일 ${r.written}개, 지운 파일 ${r.removed}개`);
