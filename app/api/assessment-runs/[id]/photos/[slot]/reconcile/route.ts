import { forwardRun, runPath } from "@/lib/assessment-photos/proxy";

export async function POST(request: Request, context: RouteContext<"/api/assessment-runs/[id]/photos/[slot]/reconcile">) {
  const { id, slot } = await context.params;
  return forwardRun(request, `${runPath(id)}/photos/${encodeURIComponent(slot)}/reconcile`);
}
