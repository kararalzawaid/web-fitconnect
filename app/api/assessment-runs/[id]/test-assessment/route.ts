import { forwardRun, runPath } from "@/lib/assessment-photos/proxy";

export async function POST(request: Request, context: RouteContext<"/api/assessment-runs/[id]/test-assessment">) {
  const { id } = await context.params;
  return forwardRun(request, `${runPath(id)}/test-assessment`, "test-assessment");
}
