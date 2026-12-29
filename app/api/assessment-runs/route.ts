import { forwardRun } from "@/lib/assessment-photos/proxy";

export function GET(request: Request) {
  return forwardRun(request, "/assessment-runs");
}

export function POST(request: Request) {
  return forwardRun(request, "/assessment-runs");
}
