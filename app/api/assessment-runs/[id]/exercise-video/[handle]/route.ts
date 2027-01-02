const localHeaders = { "cache-control": "private, no-store" };
const hopByHop = [
  "connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te",
  "trailer", "transfer-encoding", "upgrade",
];

async function forwardVideo(request: Request, { params }: RouteContext<"/api/assessment-runs/[id]/exercise-video/[handle]">) {
  const { id, handle } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !/^[0-9a-f-]{36}$/i.test(handle)) {
    return Response.json({ error: "invalid_video_handle" }, { status: 400, headers: localHeaders });
  }
  const site = request.headers.get("sec-fetch-site");
  if (site === "cross-site" || site === "same-site") {
    return Response.json({ error: "unexpected_request_origin" }, { status: 403, headers: localHeaders });
  }
  const origin = process.env.FITCONNECT_API_URL;
  const range = request.headers.get("range");
  if (origin) {
    try {
      const result = await fetch(new URL(`/assessment-runs/${id}/exercise-video/${handle}`, origin), {
        method: request.method,
        cache: "no-store",
        redirect: "error",
        headers: { "accept-encoding": "identity", ...(range ? { range } : {}) },
        signal: request.signal,
      });
      const headers = new Headers(result.headers);
      const connection = headers.get("connection")?.split(",").map((field) => field.trim()) ?? [];
      for (const header of [...hopByHop, ...connection]) headers.delete(header);

      return new Response(result.body, { status: result.status, headers });
    } catch {
      // The media source and provider credentials stay server-side.
    }
  }

  return Response.json({ error: "exercise_video_unavailable" }, { status: 503, headers: localHeaders });
}

export { forwardVideo as GET, forwardVideo as HEAD };
