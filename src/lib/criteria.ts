/**
 * 검수 기준 (설정 화면에서 바꿈). A 학회 목록, B 인용 기준, C 주요 기관.
 * 코드(Watcher·조회 API)와 에이전트 티켓 본문이 같은 값을 쓴다.
 */
import { getSetting, setSetting } from "./db";

export type Criteria = { venues: string[]; citationMin: number; institutions: string };

export const DEFAULT_CRITERIA: Criteria = {
  venues: ["NeurIPS", "ICML", "ICLR", "CVPR", "ICCV", "ECCV", "ACL", "EMNLP", "NAACL", "COLM", "CoRL", "RSS", "ICRA"],
  citationMin: 15,
  institutions:
    "QS 컴퓨터과학 순위 상위 50위 대학, KAIST·서울대·Tsinghua·PKU, Google/DeepMind, Meta, OpenAI, Anthropic, Microsoft, NVIDIA, Apple, Amazon, Alibaba(Qwen), ByteDance, Tencent, DeepSeek, Shanghai AI Lab",
};

export function getCriteria(): Criteria {
  try {
    const raw = JSON.parse(getSetting("criteria") ?? "null") as Partial<Criteria> | null;
    if (!raw) return DEFAULT_CRITERIA;
    return {
      venues: Array.isArray(raw.venues) && raw.venues.length ? raw.venues.map(String) : DEFAULT_CRITERIA.venues,
      citationMin: Number.isFinite(raw.citationMin) && (raw.citationMin as number) > 0 ? Number(raw.citationMin) : DEFAULT_CRITERIA.citationMin,
      institutions: typeof raw.institutions === "string" && raw.institutions.trim() ? raw.institutions : DEFAULT_CRITERIA.institutions,
    };
  } catch {
    return DEFAULT_CRITERIA;
  }
}

export function saveCriteria(c: Criteria) {
  setSetting("criteria", JSON.stringify(c));
}

/** 티켓 본문에 넣는 "검수 기준" 절 (에이전트 지시문의 기본값보다 우선) */
export function criteriaSection(c = getCriteria()): string[] {
  return [
    "### 검수 기준 (이번 실행, 지시문 기본값보다 우선)",
    `- A. 탑티어 학회 본 트랙 억셉: ${c.venues.join(", ")}`,
    `- B. 인용 ${c.citationMin}회 이상 (Semantic Scholar 기준)`,
    `- C. 공식 코드 공개 + 주요 기관 소속 저자. 주요 기관 = ${c.institutions}`,
    "",
  ];
}
