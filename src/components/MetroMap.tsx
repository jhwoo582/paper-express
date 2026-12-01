"use client";

/**
 * 논문 노선도. 21st.dev "Metro Map Gallery"(dhxwhy)의 노선·열차·라벨 배치·카드 방식을 논문 지도에 맞게 옮김.
 *  - 주제 보기: 가장 많이 이어받은 승인 논문이 출발역. 갈래(방법 묶음 또는 분야)마다 노선 하나가 출발역에서 다발로 나와 갈라짐
 *  - 전체 보기: 주제마다 노선 하나 (원본의 교차 노선 배치)
 *  - 역 = 논문 (공개일 순). 승인은 큰 역과 굵은 이름, 관찰 중은 작은 역
 *  - 열차는 논문을 누를 때만 나타나, 그 노선을 달려와 역 앞에 서고 다른 논문을 누를 때까지 머묾 (도착하면 고리가 퍼짐)
 *  - 역에 올리거나 고르면 다른 노선이 흐려지고 그 논문의 인용 관계가 곡선으로 그려짐. 정보는 지도 아래 정보 줄에 (지도를 가리지 않음)
 *  - 표기는 실제 노선도 규칙: 작은 역은 노선 옆 눈금, 승인 논문은 환승역 원, 노선 끝은 막대와 번호 동그라미
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { DARK_TEXT, fieldColor, LINE_COLORS, type GraphCluster, type GraphEdge, type GraphNode } from "@/lib/client";
import { LineBullet } from "./ui/line-bullet";

type Pt = { x: number; y: number };
type Box = { l: number; t: number; r: number; b: number };
type Arc = { c: Pt; r: number; a0: number; da: number };
type Piece = { a: Pt; b: Pt; len: number; arc: Arc | null };
type Route = { points: Pt[]; pieces: Piece[]; length: number; d: string };
type Side = 1 | -1;
type StationGeo = { paper: GraphNode; id: string; line: number; index: number; count: number; distance: number; x: number; y: number; nx: number; ny: number; side: Side; terminus: boolean };
type LineGeo = { index: number; color: string; name: string; route: Route; stations: StationGeo[] };
type Origin = { paper: GraphNode; x: number; y: number; top: number; bottom: number };
type Geometry = { w: number; h: number; lines: LineGeo[]; origin: Origin | null; byId: Record<string, StationGeo> };
type Train = { line: number; from: number; to: number; pos: number; clock: number; moving: boolean; target: string | null; dir: 1 | -1 };
type LabelSpot = { dx: number; dy: number; offset: number };
type LabelLayout = Record<string, { spot: number; sx: number; sy: number }>;
type Group = { key: string; name: string; color: string; papers: GraphNode[] };

const W = 1200;
const H = 560;
const CORNER = 42;
const CLEAR_OF_CROSSING = 48;
const CLEAR_OF_STATION = 56;
const MIN_STATION_GAP = 64;
const BUNDLE = 17;
const TRAIN_SPEED = 300;
const PARK = 44;
const PALETTE = LINE_COLORS;
const FIELD_LINE: Record<string, { name: string; color: string }> = {
  LLM: { name: "LLM", color: "#0052a4" },
  "Vision·MLLM": { name: "Vision·MLLM", color: "#ef7c1c" },
  VLA: { name: "VLA", color: "#00a84d" },
};

// 원본의 교차 노선 템플릿 (전체 보기에서 주제 노선끼리)
const CROSSING: number[][][] = [
  [[90, 380, 470, 380, 670, 180, 1110, 180]],
  [
    [90, 170, 480, 170, 740, 410, 1110, 410],
    [90, 410, 420, 410, 680, 170, 1110, 170],
  ],
  [
    [90, 330, 400, 330, 530, 200, 1110, 200],
    [90, 110, 590, 110, 860, 380, 1110, 380],
    [90, 450, 560, 450, 890, 120, 1110, 120],
  ],
  [
    [90, 330, 400, 330, 530, 200, 1110, 200],
    [90, 110, 590, 110, 860, 380, 1110, 380],
    [90, 450, 560, 450, 890, 120, 1110, 120],
    [330, 60, 330, 160, 230, 260, 230, 500],
  ],
  [
    [90, 330, 400, 330, 530, 200, 1110, 200],
    [90, 110, 590, 110, 860, 380, 1110, 380],
    [90, 450, 560, 450, 890, 120, 1110, 120],
    [330, 60, 330, 160, 230, 260, 230, 500],
    [700, 500, 960, 500, 1040, 420, 1040, 60],
  ],
];

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const round = (v: number) => Math.round(v * 10) / 10;
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const toPoints = (flat: number[]) => {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push({ x: flat[i], y: flat[i + 1] });
  return out;
};
const shortName = (n: GraphNode) => {
  if (n.shortName) return n.shortName;
  const head = n.title.split(":")[0];
  return head.length <= 30 ? head : `${head.slice(0, 28)}…`;
};
const venueShort = (v: string | null) => {
  const m = v?.match(/^([A-Za-z]+)\s*(20)?(\d\d)/);
  return m ? `${m[1]} '${m[3]}` : v;
};

/** 모서리를 원호로 바꾼 꺾은선. 역 배치와 열차 위치를 같은 함수로 계산 (원본 그대로) */
function buildRoute(points: Pt[], radius: number): Route {
  const pieces: Piece[] = [];
  const first = points[0] ?? { x: 0, y: 0 };
  let cursor = first;
  let d = `M${round(first.x)} ${round(first.y)}`;
  const line = (to: Pt) => {
    const len = dist(cursor, to);
    if (len > 0.01) {
      pieces.push({ a: cursor, b: to, len, arc: null });
      d += ` L${round(to.x)} ${round(to.y)}`;
    }
    cursor = to;
  };
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    const next = points[i + 1];
    const prev = points[i - 1];
    if (!next) {
      line(p);
      break;
    }
    const lenIn = dist(prev, p);
    const lenOut = dist(p, next);
    const u = { x: (p.x - prev.x) / lenIn, y: (p.y - prev.y) / lenIn };
    const v = { x: (next.x - p.x) / lenOut, y: (next.y - p.y) / lenOut };
    const turn = Math.acos(clamp(u.x * v.x + u.y * v.y, -1, 1));
    if (turn < 0.001) {
      line(p);
      continue;
    }
    const tanHalf = Math.tan(turn / 2);
    const cut = Math.min(radius * tanHalf, lenIn / 2, lenOut / 2);
    const r = cut / tanHalf;
    const s = { x: p.x - u.x * cut, y: p.y - u.y * cut };
    const e = { x: p.x + v.x * cut, y: p.y + v.y * cut };
    line(s);
    const side = u.x * v.y - u.y * v.x > 0 ? 1 : -1;
    const c = { x: s.x - u.y * side * r, y: s.y + u.x * side * r };
    pieces.push({ a: s, b: e, len: r * turn, arc: { c, r, a0: Math.atan2(s.y - c.y, s.x - c.x), da: side * turn } });
    d += ` A${round(r)} ${round(r)} 0 0 ${side > 0 ? 1 : 0} ${round(e.x)} ${round(e.y)}`;
    cursor = e;
  }
  return { points, pieces, length: pieces.reduce((s, p) => s + p.len, 0), d };
}

function pointAt(route: Route, at: number) {
  let left = clamp(at, 0, route.length);
  const last = route.pieces[route.pieces.length - 1];
  for (const piece of route.pieces) {
    if (left <= piece.len || piece === last) {
      const k = piece.len ? clamp(left / piece.len, 0, 1) : 0;
      if (piece.arc) {
        const { c, r, a0, da } = piece.arc;
        const angle = a0 + da * k;
        return { x: c.x + r * Math.cos(angle), y: c.y + r * Math.sin(angle), angle: angle + (Math.sign(da) * Math.PI) / 2 };
      }
      return { x: piece.a.x + (piece.b.x - piece.a.x) * k, y: piece.a.y + (piece.b.y - piece.a.y) * k, angle: Math.atan2(piece.b.y - piece.a.y, piece.b.x - piece.a.x) };
    }
    left -= piece.len;
  }
  return { x: 0, y: 0, angle: 0 };
}

function along(route: Route, target: Pt) {
  let best = 0;
  let bestDist = Infinity;
  for (let at = 0; at <= route.length; at += 3) {
    const d = dist(pointAt(route, at), target);
    if (d < bestDist) {
      bestDist = d;
      best = at;
    }
  }
  return best;
}

function intersect(a: Pt, b: Pt, c: Pt, d: Pt) {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den;
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: a.x + rx * t, y: a.y + ry * t };
}

function segmentDistance(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len, 0, 1) : 0;
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

function snap(x: number, y: number) {
  const angle = Math.round(Math.atan2(y, x) / (Math.PI / 4)) * (Math.PI / 4);
  return { x: Math.round(Math.cos(angle) * 1000) / 1000, y: Math.round(Math.sin(angle) * 1000) / 1000 };
}

/** 출발역 모드: 노선이 출발역에서 다발로 나와 바깥 노선부터 45도로 갈라짐 */
function originTemplates(n: number, oy: number): { flat: number[]; startAt: number }[] {
  const top = 92;
  const bottom = H - 92;
  const levels = n === 1 ? [oy] : Array.from({ length: n }, (_, k) => top + ((bottom - top) * k) / (n - 1));
  const mid = (n - 1) / 2;
  return levels.map((level, k) => {
    const sy = oy + (k - mid) * BUNDLE;
    const rank = Math.abs(k - mid);
    const bx = 250 + (Math.ceil(mid) - Math.ceil(rank)) * 44;
    const dy = level - sy;
    const flat = Math.abs(dy) < 1 ? [118, sy, 1110, sy] : [118, sy, bx, sy, bx + Math.abs(dy), level, 1110, level];
    const startAt = Math.abs(dy) < 1 ? 230 : bx - 118 + Math.abs(dy) * Math.SQRT2 + 40;
    return { flat, startAt };
  });
}

function buildGeometry(groups: Group[], originPaper: GraphNode | null): Geometry {
  const oy = H / 2;
  const templ = originPaper ? originTemplates(groups.length, oy) : (CROSSING[Math.max(0, groups.length - 1)] ?? []).map((flat) => ({ flat, startAt: 0 }));
  const routes = groups.map((_, n) => buildRoute(toPoints(templ[n]?.flat ?? []), CORNER));
  const crossings: number[][] = routes.map(() => []);
  if (!originPaper) {
    for (let i = 0; i < routes.length; i++)
      for (let j = i + 1; j < routes.length; j++) {
        const pa = routes[i].points;
        const pb = routes[j].points;
        for (let a = 0; a + 1 < pa.length; a++)
          for (let b = 0; b + 1 < pb.length; b++) {
            const hit = intersect(pa[a], pa[a + 1], pb[b], pb[b + 1]);
            if (!hit) continue;
            crossings[i].push(along(routes[i], hit));
            crossings[j].push(along(routes[j], hit));
          }
      }
  }
  const placed: Pt[] = [];
  const byId: Record<string, StationGeo> = {};
  const lines = groups.map((g, n) => {
    const route = routes[n];
    const count = g.papers.length;
    const a0 = Math.min(templ[n]?.startAt ?? 0, route.length * 0.5);
    const a1 = route.length - (originPaper ? 8 : 0);
    const span = a1 - a0;
    const spacing = count > 1 ? span / (count - 1) : span;
    const ok = (at: number, previous: number | undefined) => {
      const p = pointAt(route, at);
      return (
        crossings[n].every((c) => Math.abs(c - at) >= CLEAR_OF_CROSSING) &&
        placed.every((o) => dist(o, p) >= CLEAR_OF_STATION) &&
        (previous === undefined || at - previous >= Math.min(MIN_STATION_GAP, spacing * 0.6))
      );
    };
    const distances: number[] = [];
    for (let k = 0; k < count; k++) {
      const base = count === 1 ? a0 + span / 2 : a0 + (span * k) / (count - 1);
      let at = base;
      const previous = distances[k - 1];
      if (k > 0 && k < count - 1 && !ok(base, previous)) {
        for (let step = 6; step <= spacing * 0.42; step += 6) {
          if (ok(base + step, previous)) {
            at = base + step;
            break;
          }
          if (ok(base - step, previous)) {
            at = base - step;
            break;
          }
        }
      }
      distances.push(at);
    }
    const stations = g.papers.map((paper, k) => {
      const at = distances[k] ?? 0;
      const p = pointAt(route, at);
      placed.push(p);
      const normal = snap(-Math.sin(p.angle), Math.cos(p.angle));
      return { paper, id: paper.id, line: n, index: k, count, distance: at, x: p.x, y: p.y, nx: normal.x, ny: normal.y, side: (k % 2 === 0 ? -1 : 1) as Side, terminus: k === count - 1 };
    });
    return { index: n, color: g.color, name: g.name, route, stations };
  });
  // 이름이 다른 노선 위에 놓이면 반대쪽으로 (원본 규칙)
  for (const line of lines)
    for (const st of line.stations) {
      const clearance = (side: Side) => {
        const probe = { x: st.x + st.nx * side * 30, y: st.y + st.ny * side * 30 };
        let min = Infinity;
        for (const other of lines) {
          if (other === line) continue;
          const pts = other.route.points;
          for (let i = 0; i + 1 < pts.length; i++) min = Math.min(min, segmentDistance(probe, pts[i], pts[i + 1]));
        }
        return Math.min(min, Math.min(probe.x, W - probe.x, probe.y, H - probe.y) + 20);
      };
      const mine = clearance(st.side);
      if (mine < 30 && clearance((-st.side) as Side) > mine) st.side = (-st.side) as Side;
      byId[st.id] = st;
    }
  const origin = originPaper ? { paper: originPaper, x: 118, y: oy, top: oy - ((groups.length - 1) / 2) * BUNDLE - 13, bottom: oy + ((groups.length - 1) / 2) * BUNDLE + 13 } : null;
  return { w: W, h: H, lines, origin, byId };
}

/* 열차: 가속·등속·감속 (원본 그대로) */
function profile(length: number, speed: number, accel: number) {
  const tAcc = speed / accel;
  const dAcc = 0.5 * accel * tAcc * tAcc;
  if (length >= 2 * dAcc) return { total: 2 * tAcc + (length - 2 * dAcc) / speed, tAcc, dAcc, peak: speed };
  const peak = Math.sqrt(accel * length);
  return { total: (2 * peak) / accel, tAcc: peak / accel, dAcc: length / 2, peak };
}
function travelled(length: number, speed: number, accel: number, time: number) {
  const p = profile(length, speed, accel);
  if (time <= 0) return 0;
  if (time >= p.total) return length;
  if (time < p.tAcc) return 0.5 * accel * time * time;
  if (time > p.total - p.tAcc) {
    const r = p.total - time;
    return length - 0.5 * accel * r * r;
  }
  return p.dAcc + p.peak * (time - p.tAcc);
}
const accelFor = (speed: number) => Math.max(40, speed * 1.4);
/* 겹침 계산 (원본 그대로) */
function segmentCover(a: Pt, b: Pt, box: Box) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let t0 = 0;
  let t1 = 1;
  const edge = (p: number, q: number) => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  if (!edge(-dx, a.x - box.l) || !edge(dx, box.r - a.x) || !edge(-dy, a.y - box.t) || !edge(dy, box.b - a.y)) return 0;
  return Math.max(0, t1 - t0) * Math.hypot(dx, dy);
}
const polylineCover = (pts: Pt[], box: Box) => pts.slice(1).reduce((s, p, i) => s + segmentCover(pts[i], p, box), 0);
const overlaps = (a: Box, b: Box) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
function alignFor(dx: number, dy: number) {
  return { ax: Math.abs(dx) < 0.3 ? -0.5 : dx > 0 ? 0 : -1, ay: Math.abs(dy) < 0.3 ? -0.5 : dy > 0 ? 0 : -1 };
}
function labelSpots(st: StationGeo, big: boolean): LabelSpot[] {
  const offset = big ? 20 : 14;
  return [
    { dx: st.nx * st.side, dy: st.ny * st.side, offset },
    { dx: -st.nx * st.side, dy: -st.ny * st.side, offset },
  ];
}

/** 줄 나누기: 지도 해설의 방법 묶음이 논문 대부분을 덮으면 묶음, 아니면 분야. 전체 보기는 주제 */
function groupPapers(papers: GraphNode[], clusters: GraphCluster[], topics: { id: string; name: string }[], byTopic: boolean): Group[] {
  const byDate = (a: GraphNode, b: GraphNode) => (a.date ?? "9").localeCompare(b.date ?? "9");
  let groups: Group[];
  if (byTopic) {
    groups = topics.map((t, i) => ({ key: t.id, name: t.name, color: PALETTE[i % PALETTE.length], papers: papers.filter((p) => p.topics[0] === t.id) }));
  } else {
    const covered = papers.filter((p) => p.cluster && clusters.some((c) => c.id === p.cluster)).length;
    if (clusters.length >= 2 && covered >= papers.length * 0.7) {
      groups = clusters.map((c, i) => ({ key: c.id, name: c.name, color: PALETTE[i % PALETTE.length], papers: papers.filter((p) => p.cluster === c.id) }));
      const rest = papers.filter((p) => !groups.some((g) => g.papers.includes(p)));
      if (rest.length) groups.push({ key: "_rest", name: "Other", color: "#a3a3a3", papers: rest });
    } else {
      // 분야(갈래)는 자유 입력: 논문이 많은 분야부터 노선으로. 흔한 세 분야는 정해진 이름·색
      const count = new Map<string, number>();
      for (const p of papers) count.set(p.field ?? "Other", (count.get(p.field ?? "Other") ?? 0) + 1);
      const fields = [...count.keys()].sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0));
      groups = fields.map((f) => ({ key: f, name: FIELD_LINE[f]?.name ?? f, color: FIELD_LINE[f]?.color ?? fieldColor(f), papers: papers.filter((p) => (p.field ?? "Other") === f) }));
    }
  }
  groups = groups.filter((g) => g.papers.length > 0).map((g) => ({ ...g, papers: [...g.papers].sort(byDate) }));
  if (groups.length > 5) {
    const extra = groups.slice(4).flatMap((g) => g.papers).sort(byDate);
    groups = [...groups.slice(0, 4), { key: "_more", name: "Other", color: "#a3a3a3", papers: extra }];
  }
  return groups;
}

/** 출발역: 지도 안에서 가장 많이 이어받은 승인 논문 (동점이면 인용수, 공개일) */
function pickOrigin(papers: GraphNode[], edges: GraphEdge[]) {
  const indeg = new Map<string, number>();
  for (const e of edges) if (e.type === "cites") indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1);
  const best = papers
    .filter((p) => p.verdict === "approved" && (indeg.get(p.id) ?? 0) >= 2)
    .sort((a, b) => (indeg.get(b.id) ?? 0) - (indeg.get(a.id) ?? 0) || (b.citations ?? 0) - (a.citations ?? 0) || (a.date ?? "").localeCompare(b.date ?? ""))[0];
  return best ?? null;
}

const EMPTY_TRAIN: Train = { line: -1, from: 0, to: 0, pos: 0, clock: 0, moving: false, target: null, dir: 1 };

export default function MetroMap({
  nodes,
  edges,
  clusters,
  topics,
  byTopic,
  selectedId,
  onSelect,
}: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  clusters: GraphCluster[];
  topics: { id: string; name: string }[];
  byTopic: boolean;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const trainRef = useRef<SVGGElement>(null);
  const pulseRefs = useRef<Record<string, SVGCircleElement | null>>({});
  const labelRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const train = useRef<Train>({ ...EMPTY_TRAIN });
  const [trainLine, setTrainLine] = useState(-1);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [reduced, setReduced] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const [labelLayout, setLabelLayout] = useState<LabelLayout>({});

  // 관심 없음으로 표시한 논문은 지도에서 뺀다 (고른 상태면 남김)
  const papers = useMemo(
    () => nodes.filter((n) => !n.external && (n.verdict === "approved" || n.verdict === "watching") && (n.feedback !== "dislike" || n.id === selectedId)),
    [nodes, selectedId],
  );
  const originPaper = useMemo(() => (byTopic ? null : pickOrigin(papers, edges)), [byTopic, papers, edges]);
  const groups = useMemo(() => groupPapers(originPaper ? papers.filter((p) => p.id !== originPaper.id) : papers, clusters, topics, byTopic), [papers, originPaper, clusters, topics, byTopic]);
  const geometry = useMemo(() => buildGeometry(groups, originPaper), [groups, originPaper]);
  const live = useRef({ geometry, reduced, ink: 1 });

  const scale = size.w ? size.w / W : 0.8;
  const ink = clamp(0.7 / scale, 1, 1.6);
  const kx = size.w ? size.w / W : 0;
  const ky = size.h ? size.h / H : 0;
  useEffect(() => {
    live.current = { geometry, reduced, ink };
  });

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () => setSize((o) => (o.w === stage.clientWidth && o.h === stage.clientHeight ? o : { w: stage.clientWidth, h: stage.clientHeight }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(stage);
    return () => ro.disconnect();
  }, []);

  const paintTrain = useCallback(() => {
    const node = trainRef.current;
    const t = train.current;
    const line = live.current.geometry.lines[t.line];
    if (!node || !line) return;
    const p = pointAt(line.route, t.pos);
    // 진행 방향으로 차체를 돌림 (위아래가 대칭이라 뒤집혀도 같은 모양)
    const deg = (p.angle * 180) / Math.PI + (t.dir < 0 ? 180 : 0);
    node.setAttribute("transform", `translate(${p.x.toFixed(2)} ${p.y.toFixed(2)}) rotate(${deg.toFixed(1)}) scale(${live.current.ink.toFixed(3)})`);
  }, []);

  const arrive = useCallback((id: string) => {
    if (live.current.reduced) return;
    pulseRefs.current[id]?.animate([{ transform: "scale(1)", opacity: 0.6 }, { transform: "scale(3)", opacity: 0 }], { duration: 900, easing: "cubic-bezier(.2,.7,.3,1)" });
  }, []);

  // 주제가 바뀌면 열차를 거둠
  useLayoutEffect(() => {
    train.current = { ...EMPTY_TRAIN };
    // 지도 모양이 바뀌었을 때 화면 상태를 맞추는 동기화
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTrainLine(-1);
  }, [geometry]);

  useLayoutEffect(() => {
    paintTrain();
  }, [trainLine, size.w, ink, paintTrain]);

  // 논문을 누르면 그 노선으로 열차가 와서 역 앞에 섬. 고른 것을 풀어도 그 자리에 머묾
  useEffect(() => {
    const st = selectedId ? geometry.byId[selectedId] : null;
    if (!st) return;
    const t = train.current;
    if (t.target === st.id && t.line === st.line) return;
    if (t.line !== st.line) {
      t.line = st.line;
      t.pos = geometry.origin ? 30 : 0;
      setTrainLine(st.line);
    }
    const length = geometry.lines[st.line].route.length;
    t.dir = st.distance >= t.pos ? 1 : -1;
    t.from = t.pos;
    t.to = clamp(st.distance - t.dir * PARK, 0, length);
    t.clock = 0;
    t.target = st.id;
    if (reduced || Math.abs(t.to - t.from) < 1) {
      t.pos = t.to;
      t.moving = false;
      paintTrain();
      arrive(st.id);
      return;
    }
    t.moving = true;
    const accel = accelFor(TRAIN_SPEED);
    let raf = 0;
    let last = 0;
    const frame = (now: number) => {
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
      last = now;
      t.clock += dt;
      const len = Math.abs(t.to - t.from);
      if (t.clock >= profile(len, TRAIN_SPEED, accel).total) {
        t.pos = t.to;
        t.moving = false;
        paintTrain();
        arrive(st.id);
        return;
      }
      t.pos = t.from + Math.sign(t.to - t.from) * travelled(len, TRAIN_SPEED, accel, t.clock);
      paintTrain();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [selectedId, geometry, reduced, paintTrain, arrive]);

  // 역 이름 자리: 노선 한쪽 → 반대쪽 → 살짝 밀기. 다른 이름·역·노선을 가리면 건너뛰고, 자리가 없으면 올렸을 때만 보임 (원본 규칙)
  useLayoutEffect(() => {
    if (!size.w || !size.h) return;
    let cancelled = false;
    const resolve = () => {
      if (cancelled) return;
      const stations = geometry.lines.flatMap((l) => l.stations);
      const dotR = 9 * ink * kx + 2;
      const dots = stations.map((st) => ({ id: st.id, box: { l: st.x * kx - dotR, t: st.y * ky - dotR, r: st.x * kx + dotR, b: st.y * ky + dotR } }));
      const paths = geometry.lines.map((l) => l.route.points.map((p) => ({ x: p.x * kx, y: p.y * ky })));
      const half = (12 * ink * kx) / 2 + 1;
      const order = [...stations].sort((a, b) => Number(b.paper.verdict === "approved") - Number(a.paper.verdict === "approved") || Number(b.terminus) - Number(a.terminus) || a.line - b.line || a.index - b.index);
      const placedBoxes: Box[] = [];
      if (geometry.origin) {
        const o = geometry.origin;
        placedBoxes.push({ l: 0, t: (o.top - 64) * ky, r: (o.x + 140) * kx, b: o.top * ky }, { l: 0, t: o.bottom * ky, r: (o.x + 140) * kx, b: (o.bottom + 40) * ky });
      }
      const next: LabelLayout = {};
      for (const st of order) {
        const node = labelRefs.current[st.id];
        if (!node) continue;
        const w = node.offsetWidth;
        const h = node.offsetHeight;
        const spots = labelSpots(st, st.paper.verdict === "approved");
        const boxFor = (spot: LabelSpot, slide: number) => {
          const { ax, ay } = alignFor(spot.dx, spot.dy);
          const shift = slide * w * 0.38;
          const x0 = (st.x + spot.dx * spot.offset) * kx + ax * w - spot.dy * shift;
          const y = (st.y + spot.dy * spot.offset) * ky + ay * h + spot.dx * shift;
          const sx = ax === -0.5 ? clamp(0, 4 - x0, size.w - 4 - (x0 + w)) - spot.dy * shift : -spot.dy * shift;
          const x = x0 + (sx + spot.dy * shift);
          return { box: { l: x - 2, t: y - 1, r: x + w + 2, b: y + h + 1 }, sx, sy: spot.dx * shift };
        };
        const tries = spots.flatMap((_, i) => [0, 1, -1].map((slide) => ({ i, slide }))).sort((a, b) => Math.abs(a.slide) - Math.abs(b.slide) || a.i - b.i);
        const free = (box: Box) =>
          box.l >= -8 && box.r <= size.w + 8 && box.t >= -20 && box.b <= size.h + 20 &&
          !placedBoxes.some((o) => overlaps(box, o)) &&
          !dots.some((d) => d.id !== st.id && overlaps(box, d.box)) &&
          paths.every((path) => polylineCover(path, { l: box.l - half, t: box.t - half, r: box.r + half, b: box.b + half }) === 0);
        let pick: { i: number; box: Box; sx: number; sy: number } | null = null;
        for (const a of tries) {
          const s = boxFor(spots[a.i], a.slide);
          if (free(s.box)) {
            pick = { i: a.i, ...s };
            break;
          }
        }
        if (!pick && st.paper.verdict === "approved") pick = { i: 0, ...boxFor(spots[0], 0) };
        if (pick) placedBoxes.push(pick.box);
        next[st.id] = pick ? { spot: pick.i, sx: Math.round(pick.sx), sy: Math.round(pick.sy) } : { spot: -1, sx: 0, sy: 0 };
      }
      setLabelLayout((old) => {
        const keys = Object.keys(next);
        const same = keys.length === Object.keys(old).length && keys.every((k) => old[k]?.spot === next[k].spot && old[k]?.sx === next[k].sx && old[k]?.sy === next[k].sy);
        return same ? old : next;
      });
    };
    resolve();
    document.fonts?.ready.then(resolve).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [geometry, size.w, size.h, ink, kx, ky]);

  const focusId = shown ?? selectedId;
  const focusGeo = focusId ? geometry.byId[focusId] ?? null : null;
  const isOrigin = (id: string | null) => !!id && geometry.origin?.paper.id === id;
  const focusLine = focusGeo?.line ?? (isOrigin(focusId) ? -1 : null);
  const order = geometry.lines.map((l) => l.index).sort((a, b) => Number(a === focusLine) - Number(b === focusLine));

  // 인용 관계: 올리거나 고른 논문에 닿는 것만 곡선으로
  const posOf = (id: string): Pt | null => geometry.byId[id] ?? (isOrigin(id) ? { x: geometry.origin!.x + 15, y: geometry.origin!.y } : null);
  const rel = focusId ? edges.filter((e) => e.type === "cites" && (e.source === focusId || e.target === focusId) && posOf(e.source) && posOf(e.target)) : [];
  const connected = new Set(rel.flatMap((e) => [e.source, e.target]));
  const citesN = rel.filter((e) => e.source === focusId).length;
  const citedByN = rel.filter((e) => e.target === focusId).length;

  const hover = (id: string | null) => flushSync(() => setShown(id));

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    const from = (e.target as HTMLElement).closest("[data-station]")?.getAttribute("data-station");
    const st = from ? geometry.byId[from] : null;
    let next: string | null = null;
    if (!st) next = geometry.lines[0]?.stations[0]?.id ?? null;
    else if (e.key === "ArrowRight") next = geometry.lines[st.line].stations[Math.min(st.count - 1, st.index + 1)]?.id ?? null;
    else if (e.key === "ArrowLeft") next = st.index === 0 && geometry.origin ? geometry.origin.paper.id : geometry.lines[st.line].stations[Math.max(0, st.index - 1)]?.id ?? null;
    else {
      const other = geometry.lines[st.line + (e.key === "ArrowDown" ? 1 : -1)]?.stations ?? [];
      next = [...other].sort((a, b) => dist(a, st) - dist(b, st))[0]?.id ?? null;
    }
    e.preventDefault();
    if (!next) return;
    setShown(next);
    buttonRefs.current[next]?.focus({ preventScroll: true });
  };

  // 아래 정보 줄: 올린 논문, 없으면 고른 논문
  const infoId = shown ?? selectedId;
  const infoPaper = infoId ? geometry.byId[infoId]?.paper ?? (isOrigin(infoId) ? geometry.origin!.paper : null) : null;
  const infoLine = infoId && geometry.byId[infoId] ? geometry.lines[geometry.byId[infoId].line] : null;
  const tLine = geometry.lines[trainLine];

  return (
    <section className="relative flex h-full w-full flex-col bg-background" aria-label="논문 노선도">
      <div className="flex min-h-0 flex-1 items-center overflow-y-auto px-4 sm:px-10">
        <div
          ref={stageRef}
          role="group"
          aria-roledescription="노선도"
          aria-label="논문 노선도"
          className="relative mx-auto w-full max-w-[1180px] touch-pan-y select-none"
          style={{ aspectRatio: `${W} / ${H}` }}
          onKeyDown={onKeyDown}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") hover(null);
          }}
          onClick={(e) => {
            if (!(e.target as HTMLElement).closest("[data-station]")) onSelect(null);
          }}
        >
          <svg aria-hidden="true" viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 size-full overflow-visible text-foreground">
            <defs>
              <filter id="pm-train-shadow" x="-30%" y="-60%" width="160%" height="220%">
                <feDropShadow dx="0" dy="1.2" stdDeviation="1.3" floodColor="#000" floodOpacity="0.28" />
              </filter>
            </defs>

            {order.map((n) => {
              const line = geometry.lines[n];
              const dim = focusLine !== null && focusLine !== -1 && focusLine !== n;
              const end = pointAt(line.route, line.route.length);
              const start = pointAt(line.route, 0);
              const ends = geometry.origin ? [{ p: end, dir: 1 }] : [{ p: start, dir: -1 }, { p: end, dir: 1 }];
              return (
                <g key={n} style={{ color: line.color, opacity: dim ? 0.22 : 1, transition: reduced ? undefined : "opacity .2s" }}>
                  {/* 노선: 배경색 테두리 위에 둥근 끝의 색 선 */}
                  <path d={line.route.d} fill="none" className="stroke-background" strokeWidth={14 * ink} strokeLinecap="round" strokeLinejoin="round" />
                  <path d={line.route.d} fill="none" stroke="currentColor" strokeWidth={8 * ink} strokeLinecap="round" strokeLinejoin="round" />
                  {/* 노선 번호: 끝에서 조금 떨어진 자리 */}
                  {line.route.points.length > 1 &&
                    ends.map(({ p, dir }) => {
                      const bx = p.x + Math.cos(p.angle) * dir * 25;
                      const by = p.y + Math.sin(p.angle) * dir * 25;
                      return (
                        <g key={dir} transform={`translate(${round(bx)} ${round(by)})`}>
                          <circle r={10.5 * ink} fill="currentColor" className="stroke-background" strokeWidth={2 * ink} />
                          <text textAnchor="middle" dominantBaseline="central" fontSize={11.5 * ink} fontWeight={800} fill={DARK_TEXT.has(line.color) ? "#171717" : "#ffffff"}>
                            {n + 1}
                          </text>
                        </g>
                      );
                    })}
                  {line.stations.map((st) => {
                    const big = st.paper.verdict === "approved";
                    const on = focusId === st.id;
                    const sel = selectedId === st.id;
                    return (
                      <g key={st.id} transform={`translate(${round(st.x)} ${round(st.y)})`}>
                        <circle
                          ref={(node) => {
                            pulseRefs.current[st.id] = node;
                          }}
                          r={8 * ink}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={2.4 * ink}
                          opacity={0}
                          style={{ transformBox: "fill-box", transformOrigin: "center" }}
                        />
                        {big ? (
                          // Verified: 진한 테두리의 큰 역
                          <>
                            <circle r={(on || sel ? 9.5 : 7.8) * ink} className="fill-background stroke-foreground" strokeWidth={(on || sel ? 3.2 : 2.6) * ink} />
                            {st.paper.read && <circle r={2.2 * ink} className="fill-foreground" />}
                          </>
                        ) : on || sel ? (
                          <circle r={6 * ink} className="fill-background" stroke="currentColor" strokeWidth={3 * ink} />
                        ) : (
                          // Tracking: 선 안의 흰 점
                          <circle r={2.6 * ink} className="fill-background" />
                        )}
                        {big && st.paper.venueStatus === "accepted" && (
                          <g transform={`translate(${7 * ink} ${-7 * ink})`}>
                            <circle r={4.6 * ink} className="fill-foreground stroke-background" strokeWidth={1.4 * ink} />
                            <path d={`M${-1.9 * ink} 0 ${-0.5 * ink} ${1.3 * ink} ${1.9 * ink} ${-1.3 * ink}`} fill="none" className="stroke-background" strokeWidth={1.2 * ink} strokeLinecap="round" strokeLinejoin="round" />
                          </g>
                        )}
                      </g>
                    );
                  })}
                </g>
              );
            })}

            {/* 인용 곡선: 오래된 논문 → 새 논문. 그려지며 나타남 */}
            {rel.map((e) => {
              const a = posOf(e.target)!;
              const b = posOf(e.source)!;
              const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
              const bend = Math.min(90, len * 0.22);
              const cx = (a.x + b.x) / 2 + ((b.y - a.y) / len) * bend;
              const cy = (a.y + b.y) / 2 - ((b.x - a.x) / len) * bend;
              const d = `M${a.x} ${a.y} Q${cx} ${cy} ${b.x} ${b.y}`;
              return (
                <g key={e.id}>
                  <path d={d} fill="none" className="stroke-background" strokeWidth={6 * ink} strokeLinecap="round" />
                  <path d={d} fill="none" className={`stroke-foreground ${reduced ? "" : "pm-draw"}`} strokeWidth={1.8 * ink} strokeLinecap="round" pathLength={1} />
                </g>
              );
            })}
            {[...connected].map((id) => {
              const st = geometry.byId[id];
              if (!st || st.id === focusId) return null;
              return st.paper.verdict === "approved" ? (
                <circle key={id} cx={st.x} cy={st.y} r={7.8 * ink} className="fill-background stroke-foreground" strokeWidth={2.6 * ink} />
              ) : (
                <circle key={id} cx={st.x} cy={st.y} r={5.5 * ink} className="fill-background" stroke={geometry.lines[st.line]?.color} strokeWidth={2.8 * ink} />
              );
            })}

            {geometry.origin && (
              <g>
                <rect
                  x={geometry.origin.x - 12}
                  y={geometry.origin.top + 2}
                  width={24}
                  height={geometry.origin.bottom - geometry.origin.top - 4}
                  rx={12}
                  className="fill-background stroke-foreground"
                  strokeWidth={(isOrigin(focusId) ? 3.4 : 2.8) * ink}
                />
                {geometry.origin.paper.venueStatus === "accepted" && (
                  <g transform={`translate(${geometry.origin.x + 12} ${geometry.origin.top + 3})`}>
                    <circle r={6 * ink} className="fill-foreground stroke-background" strokeWidth={1.7 * ink} />
                    <path d={`M${-2.4 * ink} 0 ${-0.7 * ink} ${1.7 * ink} ${2.4 * ink} ${-1.6 * ink}`} fill="none" className="stroke-background" strokeWidth={1.4 * ink} strokeLinecap="round" strokeLinejoin="round" />
                  </g>
                )}
              </g>
            )}

            {/* 열차: 진한 2량 편성이 노선 위에 얹혀 진행 방향으로 돈다. 고른 역 바로 앞에 섬 */}
            {tLine && (
              <g ref={trainRef} filter="url(#pm-train-shadow)">
                <rect x={-31} y={-7.5} width={27} height={15} rx={4.5} className="fill-foreground stroke-background" strokeWidth={2} />
                <path d="M-1 -7.5 H18 Q29 -7.5 29 0 Q29 7.5 18 7.5 H-1 Z" className="fill-foreground stroke-background" strokeWidth={2} strokeLinejoin="round" />
                <rect x={-26} y={-2.2} width={17} height={4.4} rx={2.2} className="fill-background" opacity={0.92} />
                <rect x={4} y={-2.2} width={15} height={4.4} rx={2.2} className="fill-background" opacity={0.92} />
                <circle cx={25} cy={0} r={1.8} fill="#ffd34d" />
              </g>
            )}
          </svg>

          {/* 출발역 이름 */}
          {geometry.origin && size.w > 0 && (
            <>
              <span className="pointer-events-none absolute -translate-x-[36%] -translate-y-full pb-2.5 text-left" style={{ left: `${(geometry.origin.x / W) * 100}%`, top: `${(geometry.origin.top / H) * 100}%` }}>
                <span className="block max-w-[12rem] text-[15px] font-bold leading-tight tracking-[-0.015em] text-foreground">{shortName(geometry.origin.paper)}</span>
              </span>
              <span className="pointer-events-none absolute -translate-x-[36%] whitespace-nowrap pt-2 text-xs text-muted-foreground" style={{ left: `${(geometry.origin.x / W) * 100}%`, top: `${(geometry.origin.bottom / H) * 100}%` }}>
                Origin{geometry.origin.paper.venueStatus === "accepted" ? `, ${venueShort(geometry.origin.paper.venue)}` : ""}, {geometry.origin.paper.citations ?? 0} citations
              </span>
              <button
                type="button"
                data-station={geometry.origin.paper.id}
                aria-label={`${shortName(geometry.origin.paper)}, origin`}
                aria-current={selectedId === geometry.origin.paper.id ? "location" : undefined}
                className="absolute -translate-x-1/2 cursor-pointer rounded-full outline-none ring-offset-2 ring-offset-background focus-visible:ring-2 focus-visible:ring-blue"
                style={{
                  left: `${(geometry.origin.x / W) * 100}%`,
                  top: `${((geometry.origin.top - 6) / H) * 100}%`,
                  width: 40,
                  height: `${((geometry.origin.bottom - geometry.origin.top + 12) / H) * 100}%`,
                }}
                ref={(node) => {
                  if (geometry.origin) buttonRefs.current[geometry.origin.paper.id] = node;
                }}
                onPointerEnter={(e) => e.pointerType === "mouse" && hover(geometry.origin!.paper.id)}
                onFocus={() => setShown(geometry.origin!.paper.id)}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(geometry.origin!.paper.id);
                }}
              />
            </>
          )}

          {/* 역 이름과 버튼 */}
          {geometry.lines.map((line) => {
            const dim = focusLine !== null && focusLine !== -1 && focusLine !== line.index;
            return (
              <div key={line.index} role="group" aria-label={`Line ${line.index + 1} ${line.name}`} className="pointer-events-none absolute inset-0">
                {line.stations.map((st) => {
                  const big = st.paper.verdict === "approved";
                  const layout = labelLayout[st.id];
                  const spots = labelSpots(st, big);
                  const spot = spots[layout && layout.spot >= 0 ? layout.spot : 0] ?? spots[0];
                  const on = focusId === st.id;
                  const linked = connected.has(st.id);
                  const hidden = layout?.spot === -1 && !on && !linked;
                  const fade = dim && !linked;
                  const { ax, ay } = alignFor(spot.dx, spot.dy);
                  return (
                    <div key={st.id}>
                      <span
                        ref={(node) => {
                          labelRefs.current[st.id] = node;
                        }}
                        aria-hidden="true"
                        className={`absolute block w-max max-w-[9.5rem] leading-[1.25] ${ax === -0.5 ? "text-center" : ax === 0 ? "text-left" : "text-right"} ${
                          big ? "text-[13px] font-bold tracking-[-0.012em] text-foreground" : on ? "text-[12px] font-semibold text-foreground" : "text-[11.5px] font-medium text-neutral-600"
                        } ${hidden ? "invisible" : ""}`}
                        style={{
                          left: `${((st.x + spot.dx * spot.offset) / W) * 100}%`,
                          top: `${((st.y + spot.dy * spot.offset) / H) * 100}%`,
                          transform: `translate(calc(${ax * 100}% + ${layout?.sx ?? 0}px), calc(${ay * 100}% + ${layout?.sy ?? 0}px))`,
                          opacity: fade ? 0.25 : 1,
                          transition: reduced ? undefined : "opacity .2s",
                          zIndex: linked || on ? 2 : undefined,
                        }}
                      >
                        {shortName(st.paper)}
                      </span>
                      <button
                        ref={(node) => {
                          buttonRefs.current[st.id] = node;
                        }}
                        type="button"
                        data-station={st.id}
                        tabIndex={st.index === 0 && line.index === 0 ? 0 : -1}
                        aria-label={`${shortName(st.paper)}, line ${line.index + 1} ${line.name}, stop ${st.index + 1}, ${big ? "verified" : "tracking"}`}
                        aria-current={selectedId === st.id ? "location" : undefined}
                        className="group pointer-events-auto absolute size-9 -translate-x-1/2 -translate-y-1/2 cursor-pointer rounded-full outline-none"
                        style={{ left: `${(st.x / W) * 100}%`, top: `${(st.y / H) * 100}%`, zIndex: on ? 3 : 1 }}
                        onPointerEnter={(e) => e.pointerType === "mouse" && hover(st.id)}
                        onFocus={() => setShown(st.id)}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelect(selectedId === st.id ? null : st.id);
                        }}
                      >
                        <span aria-hidden="true" className="absolute inset-[6px] rounded-full ring-blue ring-offset-2 ring-offset-background group-focus-visible:ring-2" />
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>

      {/* 아래 정보 줄: 올린 논문 정보(지도를 가리지 않음). 아무것도 없으면 노선 안내 */}
      <div className="flex h-[72px] shrink-0 items-center border-t border-border px-5" aria-live="polite">
        {infoPaper ? (
          <div key={infoPaper.id} className={`flex w-full min-w-0 items-center gap-4 ${reduced ? "" : "pm-strip"}`}>
            {infoLine ? <LineBullet n={infoLine.index + 1} color={infoLine.color} size="lg" /> : <span className="flex h-6 w-3.5 shrink-0 rounded-full border-[3px] border-foreground" aria-hidden="true" />}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold tracking-[-0.01em]">{infoPaper.title}</p>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">{infoPaper.blurb ?? (infoLine ? `Line ${infoLine.index + 1} ${infoLine.name}` : "Origin")}</p>
            </div>
            <div className="hidden shrink-0 flex-col items-end gap-1 text-xs text-muted-foreground sm:flex">
              <span className={`rounded px-1.5 py-0.5 font-medium ${infoPaper.verdict === "watching" ? "bg-muted text-secondary-foreground" : infoPaper.venueStatus === "accepted" ? "bg-ink text-white" : "bg-muted text-secondary-foreground"}`}>
                {infoPaper.verdict === "watching" ? "Tracking" : infoPaper.venueStatus === "accepted" ? `${venueShort(infoPaper.venue)} Accepted` : "Verified"}
              </span>
              <span className="tabular-nums">
                {infoPaper.date?.slice(0, 7).replace("-", ".")}, {infoPaper.citations ?? 0} citations
                {infoId === focusId && (citesN || citedByN) ? `, ${citesN} refs, ${citedByN} cited by` : ""}
              </span>
            </div>
          </div>
        ) : (
          <div className="flex w-full flex-wrap items-center gap-x-5 gap-y-2 text-xs">
            {geometry.lines.map((line) => (
              <span key={line.index} className="flex items-center gap-2">
                <LineBullet n={line.index + 1} color={line.color} size="sm" />
                <span className="font-medium text-foreground">{line.name}</span>
                <span className="tabular-nums text-muted-foreground">{line.stations.length}</span>
              </span>
            ))}
            <span className="ml-auto flex items-center gap-4 text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true" className="size-3 rounded-full border-[2.5px] border-foreground bg-background" />
                Verified
              </span>
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true" className="relative h-2 w-5 rounded-full bg-neutral-500">
                  <span className="absolute left-1/2 top-1/2 size-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" />
                </span>
                Tracking
              </span>
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
