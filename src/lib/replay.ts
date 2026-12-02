/**
 * 읽기 전용 데모의 "운영 기록 재생".
 * 정적 데모는 현재 상태만 보여 주므로, Tracking 논문이 Verified로 오르거나 새 논문이 지도에 추가되는 장면이 보이지 않는다.
 * 그래서 실제 운영 기록(events 표, 한국 시간 2026-11-30 ~ 12-01)을 단계로 나눠, 단계마다 그 시점의 논문 상태를 지도에 덮어씌운다.
 * 마지막 단계는 덮어쓰기가 없어 현재 상태와 같다.
 */
import type { GraphNode } from "./graph";

const U_OPSD = "2608.06296";
const DEFRAG = "2604.16656";
const TACA = "2611.11330";
const TOOLSEARCHER = "2609.30906";
const VIDEOEDIT = "2610.35497";

const OPSD = "opsd";
const TOKENIZER = "tokenizer-2bq5";
const TOOL_RL = "tool-calling-rl-8a4i";

/** 논문별 덮어쓰기. null이면 아직 지도에 없음 */
export type Patch = Record<string, Partial<GraphNode> | null>;

export type ReplayStep = {
  /** 그 일이 있었던 때 (실제 기록 기준) */
  at: string;
  title: string;
  body: string;
  /** 무엇이 바뀌었나: 지도에서 보이는 변화 한 줄 */
  change?: string;
  /** 보여 줄 노선 (null이면 전체) */
  topic: string | null;
  /** 열차가 갈 역 */
  focus: string | null;
  patch: Patch;
  /** 그 시점 Review 대기 수 (null이면 현재 값) */
  review: number | null;
  /** 바뀌는 순간 띄울 알림 */
  toast?: string;
};

const tracking = { verdict: "watching" } as const;
const preprint = { verdict: "watching", venueStatus: "preprint", venue: null } as const;
const notYet = { [TACA]: null, [TOOLSEARCHER]: null, [VIDEOEDIT]: null };
const agentPassed = {
  [TACA]: { verdict: "approved" },
  [TOOLSEARCHER]: { verdict: "approved" },
  [VIDEOEDIT]: { verdict: "approved" },
};
const held = {
  [TACA]: tracking,
  [TOOLSEARCHER]: tracking,
  [VIDEOEDIT]: tracking,
};

export const REPLAY: ReplayStep[] = [
  {
    at: "11월 30일",
    title: "출발: 재생 전 상태",
    body: "11월 30일부터 12월 1일까지의 실제 운영 기록을 순서대로 다시 봅니다. 단계를 넘길 때마다 지도가 그 시점 상태로 바뀌고, 열차가 바뀐 역으로 갑니다.",
    topic: null,
    focus: null,
    patch: { [U_OPSD]: tracking, [DEFRAG]: preprint, ...notYet },
    review: 0,
  },
  {
    at: "11월 30일 23:48",
    title: "인용 기준 도달",
    body: "Worker가 Semantic Scholar에서 U-OPSD의 인용 35회를 확인했습니다. 기준 B(15회 이상)를 넘었으니 CEO에게 재검수 티켓이 갑니다. 아직은 선 위의 흰 점, Tracking입니다.",
    change: "U-OPSD 인용 35회, 재검수 대기",
    topic: OPSD,
    focus: U_OPSD,
    patch: { [U_OPSD]: tracking, [DEFRAG]: preprint, ...notYet },
    review: 0,
  },
  {
    at: "12월 1일 11:16",
    title: "accept 후보 발견",
    body: "Watcher가 OpenReview에서 Defragmenting 논문의 COLM 2026 accept 기록을 찾았습니다. 이 논문도 재검수 티켓으로 CEO에게 갑니다.",
    change: "Defragmenting COLM 2026 accept 후보",
    topic: TOKENIZER,
    focus: DEFRAG,
    patch: { [U_OPSD]: tracking, [DEFRAG]: preprint, ...notYet },
    review: 0,
  },
  {
    at: "12월 1일 11:21",
    title: "새 논문 세 편 추가",
    body: "매일 도는 새 논문 찾기입니다. Digger가 후보를 모으고, CEO가 TACA, ToolSearcher, VideoEdit-Credit을 통과시켜 노선도에 새 역이 생겼습니다.",
    change: "새 역 3개",
    topic: TOOL_RL,
    focus: TACA,
    patch: { [U_OPSD]: tracking, [DEFRAG]: preprint, ...agentPassed },
    review: 0,
    toast: "새 논문 3편이 노선도에 추가됨",
  },
  {
    at: "12월 1일 11:26",
    title: "재검수: Tracking에서 Verified로",
    body: "CEO가 U-OPSD의 인용 근거를 확인하고 Verified로 올렸습니다. 선 위의 흰 점이 큰 역으로 바뀝니다. 같은 재검수에서 Defragmenting은 Tracking으로 남겼는데, 이건 에이전트가 놓친 경우입니다.",
    change: "U-OPSD Tracking → Verified",
    topic: OPSD,
    focus: U_OPSD,
    patch: { [DEFRAG]: preprint, ...agentPassed },
    review: 0,
    toast: "U-OPSD가 Verified로 올라감",
  },
  {
    at: "12월 1일 19:51",
    title: "가드레일 보류",
    body: "코드가 에이전트 판정을 공식 자료와 대조했습니다. TACA, ToolSearcher는 accept 근거가 OpenReview forum 링크뿐이고, VideoEdit-Credit도 근거가 확인되지 않아 셋 다 Verified에서 내려 Review로 보냈습니다. 반대로 Defragmenting은 공식 accept 기록이 있어 승격 후보로 Review에 올랐습니다.",
    change: "3편 보류, 1편 승격 후보",
    topic: TOOL_RL,
    focus: TOOLSEARCHER,
    patch: { [DEFRAG]: preprint, ...held },
    review: 4,
    toast: "가드레일 보류 3편, Review 대기 4건",
  },
  {
    at: "12월 1일 20:36",
    title: "사람이 Review에서 결정",
    body: "사람이 NeurIPS 2026 공식 포스터 목록에서 TACA와 ToolSearcher를 확인하고 승인해 다시 Verified가 됐습니다. VideoEdit-Credit은 근거가 부족해 Tracking으로 남겼습니다.",
    change: "TACA, ToolSearcher 다시 Verified",
    topic: TOOL_RL,
    focus: TACA,
    patch: { [DEFRAG]: preprint },
    review: 1,
    toast: "사람 검토: TACA, ToolSearcher 승인",
  },
  {
    at: "12월 1일 20:54",
    title: "accept 확인, 노선도에 추가",
    body: "사람이 Review에서 Defragmenting의 COLM 2026 accept 기록을 확인하고 승격했습니다. Tracking이던 preprint가 accept 표시가 달린 Verified 역이 됐습니다. 실제 사용에서는 이 순간 바탕화면 알림이 갑니다.",
    change: "Defragmenting COLM 2026 Accepted",
    topic: TOKENIZER,
    focus: DEFRAG,
    patch: {},
    review: null,
    toast: "Defragmenting, COLM 2026 Accepted",
  },
  {
    at: "현재",
    title: "재생 끝",
    body: "지금 지도가 현재 상태입니다. 역을 누르면 기준별 출처 링크, 요약, 코드 감사 같은 판정 근거를 볼 수 있습니다.",
    topic: null,
    focus: null,
    patch: {},
    review: null,
  },
];

/** 그래프 노드에 단계 덮어쓰기 적용 (null인 논문은 뺌) */
export function applyPatch(nodes: GraphNode[], patch: Patch): GraphNode[] {
  return nodes.flatMap((n) => {
    if (!(n.id in patch)) return [n];
    const p = patch[n.id];
    return p === null ? [] : [{ ...n, ...p }];
  });
}
