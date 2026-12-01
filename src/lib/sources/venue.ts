/** 검수 규칙 A의 탑티어 학회 목록. 패턴 순서가 중요 (CVPR을 ICCV보다 먼저) */
const TOP: { key: string; patterns: RegExp[] }[] = [
  { key: "NeurIPS", patterns: [/\bneurips\b/i, /\bnips\b/i, /neural information processing systems/i] },
  { key: "ICML", patterns: [/\bicml\b/i, /international conference on machine learning/i] },
  { key: "ICLR", patterns: [/\biclr\b/i, /international conference on learning representations/i] },
  { key: "CVPR", patterns: [/\bcvpr\b/i, /computer vision and pattern recognition/i] },
  { key: "ICCV", patterns: [/\biccv\b/i, /international conference on computer vision/i] },
  { key: "ECCV", patterns: [/\beccv\b/i, /european conference on computer vision/i] },
  { key: "EMNLP", patterns: [/\bemnlp\b/i, /empirical methods in natural language processing/i] },
  { key: "NAACL", patterns: [/\bnaacl\b/i, /north american chapter of the association for computational linguistics/i] },
  { key: "ACL", patterns: [/\bacl\b/i, /annual meeting of the association for computational linguistics/i] },
  { key: "COLM", patterns: [/\bcolm\b/i, /conference on language modeling/i] },
  { key: "CoRL", patterns: [/\bcorl\b/i, /conference on robot learning/i] },
  { key: "RSS", patterns: [/robotics:\s*science and systems/i, /\brss\b/i] },
  { key: "ICRA", patterns: [/\bicra\b/i, /international conference on robotics and automation/i] },
];

export type VenueClass = {
  conf: string | null;
  /** 워크숍·Findings는 본 트랙 억셉으로 보지 않는다 (검수 규칙 2단계) */
  mainTrack: boolean;
  year: number | null;
};

/**
 * 기준 A로 인정하는 학회 (설정 화면의 학회 목록). null이면 기본 목록 전부.
 * 목록에 있는데 기본 패턴이 없는 학회는 이름 그대로 찾는다.
 */
let active: { key: string; patterns: RegExp[] }[] | null = null;
export function setActiveVenues(names: string[] | null) {
  if (!names) {
    active = null;
    return;
  }
  const want = names.map((n) => n.trim()).filter(Boolean);
  active = want.map((n) => TOP.find((t) => t.key.toLowerCase() === n.toLowerCase()) ?? { key: n, patterns: [new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i")] });
}

export function classifyVenue(text: string | null | undefined): VenueClass {
  if (!text) return { conf: null, mainTrack: false, year: null };
  const conf = (active ?? TOP).find((t) => t.patterns.some((p) => p.test(text)))?.key ?? null;
  const notMain = /workshop|findings|tiny paper|blog ?post|doctoral|student abstract|demo track/i.test(text);
  const y = text.match(/\b(20\d\d)\b/);
  return { conf, mainTrack: !!conf && !notMain, year: y ? Number(y[1]) : null };
}

/**
 * arXiv comment / journal_ref 에서 억셉 단서를 찾는다.
 * "Accepted to ICML 2026", "ICLR 2027 (Oral)", "To appear in CVPR 2026" 같은 형태.
 * "Under review at ICLR" 같은 문구는 제외.
 */
export function acceptanceFromArxivText(text: string | null | undefined): VenueClass & { matched: string | null } {
  if (!text) return { conf: null, mainTrack: false, year: null, matched: null };
  if (/under review|submitted to|in submission|preprint/i.test(text)) {
    return { conf: null, mainTrack: false, year: null, matched: null };
  }
  const v = classifyVenue(text);
  if (!v.conf) return { ...v, matched: null };
  const explicit = /accept|to appear|camera[- ]ready|proceedings|\boral\b|spotlight|poster|published/i.test(text);
  const confWithYear = new RegExp(`${v.conf}\\s*'?(20)?\\d\\d`, "i").test(text);
  if (!explicit && !confWithYear) return { conf: null, mainTrack: false, year: null, matched: null };
  return { ...v, matched: text.slice(0, 200) };
}

export function normalizeTitle(t: string): string {
  return t
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
