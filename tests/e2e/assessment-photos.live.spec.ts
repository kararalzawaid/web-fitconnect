import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { syntheticJpeg } from "../support/photos";

const requireStorage = createRequire(
  resolve(process.cwd(), "../fitconnect-backend/apps/file-storage/package.json")
);
type Upload = {
  angle: string;
  url: string;
  headers: Record<string, string>;
  attemptId: string;
};
type SavedSlot = { angle: string; uploadExpiresAt: string };

function liveVariable(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Required live test variable: ${name}`);
  return value;
}

function sourceKey(upload: Upload) {
  const path = new URL(upload.url).pathname;
  return decodeURIComponent(path.slice(path.indexOf("/temporary/") + 1));
}

function metadataFixture(bytes: Buffer) {
  const description = Buffer.from("FitConnect synthetic test metadata\0");
  const tiff = Buffer.alloc(26);
  tiff.write("II", 0);
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(0x010e, 10);
  tiff.writeUInt16LE(2, 12);
  tiff.writeUInt32LE(description.length, 14);
  tiff.writeUInt32LE(26, 18);
  const tag = Buffer.concat([Buffer.from("Exif\0\0"), tiff, description]);
  const marker = Buffer.from([0xff, 0xe1, (tag.length + 2) >> 8, (tag.length + 2) & 255]);
  return Buffer.concat([bytes.subarray(0, 2), marker, tag, bytes.subarray(2)]);
}

test("private R2 upload, signed condition, Worker output, and app preview", async ({ page, request, baseURL }) => {
  test.skip(process.env.FITCONNECT_LIVE_CLOUDFLARE !== "1", "Requires an opted-in Cloudflare environment");
  test.setTimeout(35 * 60_000);
  const { S3Client, HeadObjectCommand, GetObjectCommand } = requireStorage("@aws-sdk/client-s3");
  const bucket = liveVariable("R2_BUCKET");
  const client = new S3Client({
    endpoint: liveVariable("R2_ENDPOINT"), region: "auto", forcePathStyle: true,
    credentials: {
      accessKeyId: liveVariable("R2_ACCESS_KEY_ID"),
      secretAccessKey: liveVariable("R2_SECRET_ACCESS_KEY"),
    },
  });
  const put = (upload: Upload, file: Buffer, condition = true) => {
    const headers = { ...upload.headers };
    if (!condition) delete headers["if-none-match"];
    return fetch(upload.url, { method: "PUT", headers, body: new Uint8Array(file) });
  };
  const mutation = { origin: new URL(baseURL!).origin };
  const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  try {
    await page.goto("/assessments");
    const files = await Promise.all(["#554b91", "#a57a21", "#167573"].map(
      async (color, index) => metadataFixture(await syntheticJpeg(page, color, index ? 20 : 2000, index ? 30 : 1000))
    ));
    const created = await request.post("/api/assessment-runs", { data: {}, headers: mutation });
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    const path = `/api/assessment-runs/${id}`;
    const saved = await request.post(`${path}/photo-saves`, { headers: mutation, data: {
      saveId: crypto.randomUUID(), expectedRevision: 0,
      slots: ["front", "side", "back"].map((angle, index) => ({
        angle, action: "upload", sizeBytes: files[index].length,
      })),
    } });
    expect(saved.status()).toBe(200);
    const { uploads, slots }: { uploads: Upload[]; slots: SavedSlot[] } = await saved.json();
    const ordered = ["front", "side", "back"].map((angle) => uploads.find((item) => item.angle === angle)!);
    for (const [index, upload] of ordered.entries()) {
      // The first writes run in the actual browser to verify R2 CORS as well as signing.
      const status = await page.evaluate(async ({ instruction, base64 }) => {
        const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
        const response = await fetch(instruction.url, { method: "PUT", headers: instruction.headers, body: bytes });
        return response.status;
      }, { instruction: upload, base64: files[index].toString("base64") });
      expect(status).toBe(200);
    }

    const first = ordered[0];
    const otherBytes = files[1];
    // All three requests use the same URL. Report statuses, not signed URLs, on failure.
    expect((await put(first, otherBytes)).status).toBe(412);
    const unsignedCondition = await put(first, otherBytes, false);
    expect(unsignedCondition.status).toBe(403);
    const errorCode = (await unsignedCondition.text()).match(/<Code>([A-Za-z]+)<\/Code>/)?.[1];
    expect(["SignatureDoesNotMatch", "AccessDenied"]).toContain(errorCode);
    const original = await client.send(new GetObjectCommand({ Bucket: bucket, Key: sourceKey(first) }));
    expect(digest(await original.Body!.transformToByteArray())).toBe(digest(files[0]));

    await page.goto(`/assessments/${id}`);
    await expect(page.getByText("Assessment photos ready")).toBeVisible({ timeout: 90_000 });
    const frontPreview = page.getByRole("img", { name: "front assessment photo" });
    await expect.poll(() => frontPreview.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1600);
    const corners = await frontPreview.evaluate((image: HTMLImageElement) => {
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      return {
        light: Array.from(context.getImageData(15, 15, 1, 1).data).slice(0, 3),
        dark: Array.from(context.getImageData(canvas.width - 15, canvas.height - 15, 1, 1).data).slice(0, 3),
      };
    });
    expect(Math.min(...corners.light)).toBeGreaterThan(220);
    expect(Math.max(...corners.dark)).toBeLessThan(35);
    const originals = new Map<string, number>();
    const readPreview = (upload: Upload) => request.get(
      `${path}/photos/${upload.angle}/preview?attemptId=${upload.attemptId}`,
      { maxRedirects: 0 }
    );
    const directPrivate = async (key: string) => {
      const url = new URL(`/${bucket}/${key}`, liveVariable("R2_ENDPOINT"));
      const unsigned = await fetch(url);
      expect(unsigned.ok).toBe(false);
      expect(unsigned.headers.get("content-type") ?? "").not.toContain("image/jpeg");
      await unsigned.body?.cancel();
    };
    for (const upload of ordered) {
      const source = sourceKey(upload);
      const originalHead = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: source }));
      expect(originalHead.LastModified).toBeInstanceOf(Date);
      originals.set(source, originalHead.LastModified!.getTime());
      await directPrivate(source);
      const key = `processed/${upload.attemptId}.jpg`;
      const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      expect(head.Metadata?.width).toBe(upload.angle === "front" ? "1600" : "20");
      expect(head.Metadata?.height).toBe(upload.angle === "front" ? "800" : "30");
      await directPrivate(key);
      const preview = await readPreview(upload);
      expect(preview.status()).toBe(200);
      expect(preview.headers()["content-type"]).toContain("image/jpeg");
      expect(preview.headers()["cache-control"]).toContain("private, no-store");
      expect((await preview.body()).includes(Buffer.from("FitConnect synthetic test metadata"))).toBe(false);
    }

    const invalidRun = await request.post("/api/assessment-runs", { data: {}, headers: mutation });
    const invalidId = (await invalidRun.json()).id;
    const invalidSave = await request.post(`/api/assessment-runs/${invalidId}/photo-saves`, {
      headers: mutation, data: {
        saveId: crypto.randomUUID(), expectedRevision: 0,
        slots: [{ angle: "front", action: "upload", sizeBytes: 16 },
          { angle: "side", action: "upload", sizeBytes: files[1].length }],
      },
    });
    const invalidUploads: Upload[] = (await invalidSave.json()).uploads;
    expect((await put(invalidUploads.find((upload) => upload.angle === "front")!,
      Buffer.from("not a jpeg image"))).status).toBe(200);
    expect((await put(invalidUploads.find((upload) => upload.angle === "side")!, files[1])).status).toBe(200);
    await page.goto(`/assessments/${invalidId}`);
    await expect(page.getByText("Couldn’t process this photo. Select another file.")).toBeVisible({ timeout: 90_000 });
    await expect(page.getByText("Ready", { exact: true })).toHaveCount(1, { timeout: 90_000 });

    await test.step("Temporary originals survive the upload window and are removed before lifecycle expiry", async () => {
      const cleanupDue = Math.max(...slots.map((slot) => Date.parse(slot.uploadExpiresAt))) + 20 * 60_000;
      const beforeCleanup = cleanupDue - 30_000;
      if (Date.now() < beforeCleanup) {
        await new Promise((resolve) => setTimeout(resolve, beforeCleanup - Date.now()));
      }
      for (const key of originals.keys()) {
        await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
      }

      const missing = async (key: string) => {
        try {
          await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
          return false;
        } catch (error) {
          if ((error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 404) {
            return true;
          }
          throw error;
        }
      };
      await expect.poll(async () => (await Promise.all([...originals.keys()].map(missing))).every(Boolean), {
        timeout: 4 * 60_000, intervals: [5000, 10000],
      }).toBe(true);
      const observedAt = Date.now();
      expect(observedAt).toBeGreaterThanOrEqual(cleanupDue);
      for (const lastModified of originals.values()) {
        expect(observedAt - lastModified).toBeLessThan(24 * 60 * 60_000);
      }
    });

    await page.goto(`/assessments/${id}`);
    await expect(page.getByText("Assessment photos ready")).toBeVisible();
    for (const upload of ordered) {
      const preview = await readPreview(upload);
      expect(preview.status()).toBe(200);
      expect(preview.headers()["content-type"]).toContain("image/jpeg");
      const image = page.getByRole("img", { name: `${upload.angle} assessment photo` });
      await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
    }
  } finally {
    client.destroy();
  }
});
