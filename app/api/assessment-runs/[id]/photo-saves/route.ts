import { forwardRun, runPath } from "@/lib/assessment-photos/proxy";

export async function POST(request: Request, context: RouteContext<"/api/assessment-runs/[id]/photo-saves">) {
  const { id } = await context.params;
  return forwardRun(request, `${runPath(id)}/photo-saves`);
}
