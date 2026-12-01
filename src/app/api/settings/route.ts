import { connection } from "next/server";
import { z } from "zod";
import { fail, handle, ok, readJson } from "@/lib/api";
import { DEFAULT_CRITERIA, getCriteria, saveCriteria } from "@/lib/criteria";
import { getSetting, setSetting } from "@/lib/db";
import { formatZodError } from "@/lib/ingest-schema";
import { notifyEnabled, notifySupported } from "@/lib/notify";

export async function GET() {
  await connection();
  return handle(() =>
    ok({
      criteria: getCriteria(),
      defaults: DEFAULT_CRITERIA,
      notify: { supported: notifySupported(), enabled: notifyEnabled() },
      auto: {
        dailySearch: process.env.DAILY_SEARCH === "1",
        autoDispatch: process.env.AUTO_DISPATCH === "1",
        lastDaily: getSetting("daily:last_date") ?? null,
        lastWatcher: getSetting("watcher:last_run") ?? null,
      },
    }),
  );
}

const Body = z.object({
  criteria: z
    .object({
      venues: z.array(z.string().trim().min(1).max(40)).min(1, "학회를 하나 이상").max(40),
      citationMin: z.number().int().min(1).max(10000),
      institutions: z.string().trim().min(2).max(2000),
    })
    .optional(),
  notify: z.object({ enabled: z.boolean() }).optional(),
});

export async function PUT(req: Request) {
  return handle(async () => {
    const parsed = Body.safeParse(await readJson(req));
    if (!parsed.success) return fail("입력 확인", 400, { errors: formatZodError(parsed.error) });
    if (parsed.data.criteria) saveCriteria(parsed.data.criteria);
    if (parsed.data.notify) setSetting("notify:enabled", parsed.data.notify.enabled ? "1" : "0");
    return ok({ ok: true, criteria: getCriteria(), notify: { supported: notifySupported(), enabled: notifyEnabled() } });
  });
}
