import { forwardRun, runPath } from "@/lib/assessment-photos/proxy";

export async function POST(request: Request, context: RouteContext<"/api/assessment-runs/[id]/physique-assessment">) {
  const { id } = await context.params;
  const query = new URL(request.url).search;
  return forwardRun(request, `${runPath(id)}/physique-assessment${query}`, "physique-assessment");
}
