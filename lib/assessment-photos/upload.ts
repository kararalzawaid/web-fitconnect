export type UploadInstructions = { url: string; headers: Record<string, string> };

export function putPhoto(
  upload: UploadInstructions, body: Blob, progress: (percent: number) => void, signal: AbortSignal
) {
  return new Promise<number>((resolve) => {
    if (signal.aborted) {
      resolve(0);
      return;
    }
    const request = new XMLHttpRequest();
    const cancel = () => request.abort();
    request.open("PUT", upload.url);
    request.timeout = 90_000;
    for (const [header, value] of Object.entries(upload.headers)) request.setRequestHeader(header, value);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) progress(Math.round(100 * event.loaded / event.total));
    };
    request.onloadend = () => {
      signal.removeEventListener("abort", cancel);
      resolve(request.status);
    };
    signal.addEventListener("abort", cancel, { once: true });
    request.send(body);
  });
}
