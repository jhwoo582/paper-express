/**
 * 바탕화면 알림 (macOS). 억셉 확인·재검수 승인·새 논문·지도 해설이 생기면 worker가 보낸다.
 * 앱을 열지 않아도 "읽어 둔 프리프린트가 억셉됐다"를 바로 알 수 있게.
 */
import { execFile } from "node:child_process";
import { all, get, getSetting, json, setSetting } from "./db";

export const notifySupported = () => process.platform === "darwin";
export const notifyEnabled = () => notifySupported() && (getSetting("notify:enabled") ?? "1") === "1";

const asString = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

export function macNotify(title: string, body: string, subtitle?: string): Promise<void> {
  if (!notifySupported()) return Promise.resolve();
  const script = `display notification ${asString(body)} with title ${asString(title)}${subtitle ? ` subtitle ${asString(subtitle)}` : ""}`;
  return new Promise((resolve) => execFile("osascript", ["-e", script], () => resolve()));
}

type Row = { id: number; type: string; detail: string | null; name: string | null; topic_name: string | null };

/** 마지막으로 알린 소식 뒤에 생긴 것만. 처음 켰을 때는 지난 소식을 한꺼번에 보내지 않는다 */
export async function flushNotifications() {
  if (!notifyEnabled()) return 0;
  const maxId = get<{ m: number }>("SELECT COALESCE(MAX(id), 0) AS m FROM events")?.m ?? 0;
  const last = Number(getSetting("notify:last_event"));
  if (!Number.isFinite(last) || getSetting("notify:last_event") === undefined) {
    setSetting("notify:last_event", String(maxId));
    return 0;
  }
  if (maxId <= last) return 0;
  const rows = all<Row>(
    `SELECT e.id, e.type, e.detail, COALESCE(p.short_name, p.title) AS name,
            (SELECT t.name FROM topics t WHERE t.id = json_extract(e.detail, '$.topic')) AS topic_name
       FROM events e LEFT JOIN papers p ON p.id = e.paper_id
      WHERE e.id > ? AND (e.type IN ('accept_confirmed', 'new_paper', 'insight', 'guard_hold') OR (e.type = 'rereview_result' AND json_extract(e.detail, '$.to') = 'approved'))
      ORDER BY e.id`,
    last,
  );
  setSetting("notify:last_event", String(maxId));
  const messages: { body: string; subtitle?: string }[] = [];
  const accepted = new Set<string>();
  for (const r of rows.filter((x) => x.type === "accept_confirmed")) {
    const d = json<{ venue?: string }>(r.detail, {});
    accepted.add(r.name ?? "");
    messages.push({ subtitle: `${d.venue ?? "Venue"} Accepted`, body: `${r.name} → Verified` });
  }
  for (const r of rows.filter((x) => x.type === "rereview_result" && !accepted.has(x.name ?? ""))) {
    messages.push({ subtitle: "Re-review passed", body: `${r.name} → Verified` });
  }
  const added = new Map<string, string[]>();
  for (const r of rows.filter((x) => x.type === "new_paper")) {
    const k = r.topic_name ?? "주제";
    added.set(k, [...(added.get(k) ?? []), r.name ?? ""]);
  }
  for (const [topic, names] of added) messages.push({ subtitle: `${topic} +${names.length} verified`, body: names.slice(0, 3).join(", ") + (names.length > 3 ? " 외" : "") });
  const held = rows.filter((x) => x.type === "guard_hold").map((x) => x.name ?? "");
  if (held.length) messages.push({ subtitle: `Held for review (${held.length})`, body: held.slice(0, 3).join(", ") + (held.length > 3 ? " 외" : "") });
  for (const r of rows.filter((x) => x.type === "insight")) messages.push({ subtitle: "Brief", body: `${r.topic_name ?? "Topic"} brief updated` });
  for (const m of messages.slice(0, 4)) await macNotify("Paper Express", m.body, m.subtitle);
  return Math.min(messages.length, 4);
}
