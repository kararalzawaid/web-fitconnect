import { forwardRun, runPath } from "@/lib/assessment-photos/proxy";

export async function POST(request: Request, context: RouteContext<"/api/assessment-runs/[id]/training-setup/confirm">) {
  const { id } = await context.params;
  return forwardRun(request, `${runPath(id)}/training-setup/confirm`);
}
