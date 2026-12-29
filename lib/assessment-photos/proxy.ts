const responseHeaders = { "cache-control": "private, no-store" };

export async function forwardRun(request: Request, path: string, mode?: "preview" | "test-assessment") {
  const upstream = process.env.FITCONNECT_API_URL;
  const method = request.method;
  const forwardBody = method === "POST" && mode !== "test-assessment";
  if (method === "POST") {
    const expected = process.env.FITCONNECT_WEB_ORIGIN ?? "http://127.0.0.1:3000";
    if (request.headers.get("origin") !== expected) {
      return Response.json({ error: "Unexpected request origin" }, { status: 403 });
    }
    if (forwardBody) {
      const mediaType = request.headers.get("content-type")?.split(";")[0].trim();
      if (mediaType !== "application/json") {
        return Response.json({ error: "Expected JSON" }, { status: 415 });
      }
    }
  }

  if (upstream) {
    try {
      // Allow for two FastAPI attempts and two batches of freshly signed download links.
      const timeout = mode === "test-assessment" ? 120_000 : mode === "preview" ? 15_000 : 12_000;
      const result = await fetch(new URL(path, upstream), {
        method, cache: "no-store",
        ...(forwardBody ? { headers: { "content-type": "application/json" }, body: await request.text() } : {}),
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(timeout)]),
      });
      const type = result.headers.get("content-type");
      return new Response(result.body, {
        status: result.status,
        headers: {
          ...responseHeaders,
          ...(type ? { "content-type": type } : {}),
          ...(mode === "preview" ? { "x-content-type-options": "nosniff" } : {}),
        },
      });
    } catch {
      // The upstream transport details stay on the server.
    }
  }
  return Response.json({ error: "Assessments unavailable" }, { status: 503, headers: responseHeaders });
}

export function runPath(id: string) {
  return `/assessment-runs/${encodeURIComponent(id)}`;
}
