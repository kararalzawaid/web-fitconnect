const responseHeaders = { "cache-control": "private, no-store" };

export async function forwardRun(request: Request, path: string, mode?: "preview" | "physique-assessment" | "exercise-lookup") {
  const upstream = process.env.FITCONNECT_API_URL;
  const method = request.method;
  const photoRevision = mode === "physique-assessment" ? request.headers.get("x-photo-revision") : null;
  const forwardBody = method === "POST" && mode !== "physique-assessment";
  if (method === "POST" || method === "DELETE") {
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
      const timeout = mode === "physique-assessment" ? 90_000 : mode === "exercise-lookup" ? 60_000 : mode === "preview" ? 15_000 : 12_000;
      const result = await fetch(new URL(path, upstream), {
        method, cache: "no-store",
        ...(forwardBody ? { headers: { "content-type": "application/json" }, body: await request.text() } :
          photoRevision === null ? {} : { headers: { "x-photo-revision": photoRevision } }),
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
