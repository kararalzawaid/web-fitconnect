import { forwardRun, runPath } from "@/lib/assessment-photos/proxy";

export async function GET(request: Request, context: RouteContext<"/api/assessment-runs/[id]/photos/[slot]/preview">) {
  const { id, slot } = await context.params;
  const attempt = new URL(request.url).searchParams.get("attemptId") ?? "";
  return forwardRun(request, `${runPath(id)}/photos/${encodeURIComponent(slot)}/preview?attemptId=${encodeURIComponent(attempt)}`, "preview");
}
