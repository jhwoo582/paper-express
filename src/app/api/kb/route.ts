import { connection } from "next/server";
import { handle, ok, readJson } from "@/lib/api";
import { getSetting, setSetting } from "@/lib/db";
import { exportKb, kbDir, kbSignature } from "@/lib/kb";

/** 지식베이스 상태 */
export async function GET() {
  await connection();
  return handle(() => ok({ dir: kbDir(), enabled: getSetting("kb:enabled") !== "0", lastExport: getSetting("kb:last_export") }));
}

/** { enabled?: boolean } 켜기·끄기, 그리고 지금 내보내기 */
export async function POST(req: Request) {
  return handle(async () => {
    const b = ((await readJson(req)) ?? {}) as { enabled?: boolean };
    if (typeof b.enabled === "boolean") setSetting("kb:enabled", b.enabled ? "1" : "0");
    if (b.enabled === false) return ok({ dir: kbDir(), enabled: false });
    const r = exportKb();
    setSetting("kb:signature", kbSignature());
    setSetting("kb:last_export", new Date().toISOString());
    return ok({ ...r, enabled: true });
  });
}
