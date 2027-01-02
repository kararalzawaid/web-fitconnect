import { forwardRun, runPath } from "@/lib/assessment-photos/proxy";

export async function POST(request: Request, context: RouteContext<"/api/assessment-runs/[id]/exercise-candidates/[exerciseId]/detail">) {
  const { id, exerciseId } = await context.params;

  return forwardRun(request, `${runPath(id)}/exercise-candidates/${encodeURIComponent(exerciseId)}/detail`);
}
