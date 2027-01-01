import { forwardRun, runPath } from "@/lib/assessment-photos/proxy";

export async function POST(request: Request, context: RouteContext<"/api/assessment-runs/[id]/physique-assessment/recheck">) {
  const { id } = await context.params;
  return forwardRun(request, `${runPath(id)}/physique-assessment/recheck`, "physique-assessment");
}
