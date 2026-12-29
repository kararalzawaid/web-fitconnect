const responseHeaders = { "cache-control": "private, no-store" };

export async function forwardRun(request: Request, path: string, preview = false) {
  const upstream = process.env.FITCONNECT_API_URL;
  const method = request.method;
  if (method === "POST") {
    const expected = process.env.FITCONNECT_WEB_ORIGIN ?? "http://127.0.0.1:3000";
    if (request.headers.get("origin") !== expected) {
      return Response.json({ error: "Unexpected request origin" }, { status: 403 });
    }
    const mediaType = request.headers.get("content-type")?.split(";")[0].trim();
    if (mediaType !== "application/json") {
      return Response.json({ error: "Expected JSON" }, { status: 415 });
    }
  }

  if (upstream) {
    try {
      const result = await fetch(new URL(path, upstream), {
        method, cache: "no-store",
        ...(method === "POST" ? { headers: { "content-type": "application/json" }, body: await request.text() } : {}),
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(preview ? 15_000 : 12_000)]),
      });
      const type = result.headers.get("content-type");
      return new Response(result.body, {
        status: result.status,
        headers: {
          ...responseHeaders,
          ...(type ? { "content-type": type } : {}),
          ...(preview ? { "x-content-type-options": "nosniff" } : {}),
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
