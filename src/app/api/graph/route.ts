import { connection } from "next/server";
import { handle, ok } from "@/lib/api";
import { buildGraph } from "@/lib/graph";

export async function GET(req: Request) {
  await connection();
  return handle(() => {
    const q = new URL(req.url).searchParams;
    const flag = (k: string) => q.get(k) === "1";
    return ok(
      buildGraph({
        topic: q.get("topic") || null,
        rejected: flag("rejected"),
        similar: flag("similar"),
        neighbors: flag("neighbors"),
      }),
    );
  });
}
