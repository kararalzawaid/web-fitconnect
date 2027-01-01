import { forwardRun, runPath } from "@/lib/assessment-photos/proxy";

export async function GET(request: Request, context: RouteContext<"/api/assessment-runs/[id]">) {
  const { id } = await context.params;
  return forwardRun(request, runPath(id));
}

export async function DELETE(request: Request, context: RouteContext<"/api/assessment-runs/[id]">) {
  const { id } = await context.params;
  return forwardRun(request, runPath(id));
}
