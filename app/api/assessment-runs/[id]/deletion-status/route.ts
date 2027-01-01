import { forwardRun, runPath } from "@/lib/assessment-photos/proxy";

export async function GET(request: Request, context: RouteContext<"/api/assessment-runs/[id]/deletion-status">) {
  const { id } = await context.params;
  return forwardRun(request, `${runPath(id)}/deletion-status`);
}
