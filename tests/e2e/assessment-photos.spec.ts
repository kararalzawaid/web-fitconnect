import { expect, test, type APIRequestContext } from "@playwright/test";
import { choosePhoto, syntheticJpeg } from "../support/photos";

const fixture = "http://127.0.0.1:4301";
const directApi = "http://127.0.0.1:4300";
const puts = async (request: APIRequestContext): Promise<string[]> =>
  (await request.get(fixture + "/puts")).json();

test("save triggers PUTs, ready photos reopen, and slot errors preserve sibling progress", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/assessments");
  await page.getByRole("button", { name: "New assessment" }).click();
  await expect(page.getByRole("heading", { name: "Assessment photos" })).toBeVisible();
  const prior = (await puts(request)).length;
  await choosePhoto(page, "front");
  await page.getByLabel("Replace front photo").setInputFiles({
    name: "replacement.jpg", mimeType: "image/jpeg", buffer: await syntheticJpeg(page, "#7a4424"),
  });
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await choosePhoto(page, "front");
  await choosePhoto(page, "side");
  await choosePhoto(page, "back");
  expect(await puts(request)).toHaveLength(prior);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(async () => (await puts(request)).length).toBe(prior + 3);
  const keys = (await puts(request)).slice(prior);
  const id = page.url().split("/").at(-1)!;
  // Status adapter reports a decode failure for this synthetic upload.
  await request.post(fixture + "/deliver", { data: { key: keys[1], fail: true } });
  for (const key of [keys[0], keys[2]]) {
    await request.post(fixture + "/deliver", { data: { key } });
  }
  await expect(page.getByText("Couldn’t process this photo. Select another file.")).toBeVisible();
  await expect(page.getByText("Ready", { exact: true })).toHaveCount(2);
  const status = await (await request.get(`${directApi}/assessment-runs/${id}/photos`)).json();
  const failed = status.slots.find((slot: { status: string }) => slot.status === "failed");
  await choosePhoto(page, failed.angle, "#a3402c");
  await page.getByRole("button", { name: "Save replacement" }).click();
  await expect.poll(async () => (await puts(request)).length).toBe(prior + 4);
  await request.post(fixture + "/deliver", { data: { key: (await puts(request)).at(-1) } });
  await expect(page.getByText("Assessment photos ready")).toBeVisible();
  await request.post(fixture + "/deliver", { data: { key: keys[1] } });
  await page.reload();
  await expect(page.getByText("Assessment photos ready")).toBeVisible();
  const previews = page.locator(".photo-frame img");
  await expect(previews).toHaveCount(3);
  for (const preview of await previews.all()) {
    await expect.poll(() => preview.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  }
});

test("reload distinguishes missing and present originals before any browser reconciliation", async ({ page, request }) => {
  const run = await (await request.post(directApi + "/assessment-runs", { data: {} })).json();
  const api = `${directApi}/assessment-runs/${run.id}`;
  const prior = (await puts(request)).length;
  await page.goto("about:blank");
  const photo = await syntheticJpeg(page, "#344f55");
  const saved = await (await request.post(api + "/photo-saves", { data: {
    saveId: crypto.randomUUID(), expectedRevision: 0,
    slots: ["front", "side", "back"].map((angle) => ({ angle, action: "upload", sizeBytes: photo.length })),
  } })).json();
  for (const { url, headers } of saved.uploads.filter((item: { angle: string }) => item.angle !== "back")) {
    expect((await request.put(url, { data: photo, headers })).status()).toBe(200);
  }
  const [frontKey, sideKey] = (await puts(request)).slice(prior);
  await request.post(fixture + "/deliver", { data: { key: frontKey } });
  await page.goto(`/assessments/${run.id}`);
  const front = page.getByRole("region", { name: "front", exact: true });
  const side = page.getByRole("region", { name: "side", exact: true });
  const back = page.getByRole("region", { name: "back", exact: true });
  await expect(front.getByText("Ready", { exact: true })).toBeVisible();
  await expect(side.getByText("Processing", { exact: true })).toBeVisible();
  await expect(back.getByText("Select photo again")).toBeVisible();
  await choosePhoto(page, "back");
  await back.getByRole("button", { name: "Save replacement" }).click();
  await expect.poll(async () => (await puts(request)).length).toBe(prior + 3);
  await request.post(fixture + "/deliver", { data: { key: sideKey } });
  await request.post(fixture + "/deliver", { data: { key: (await puts(request)).at(-1) } });
  await expect(page.getByText("Assessment photos ready")).toBeVisible();
});

test("closing the tab after PUT accepts the Worker result without browser reconciliation", async ({ browser, page, request }) => {
  const prior = (await puts(request)).length;
  await page.goto("/assessments");
  await page.getByRole("button", { name: "New assessment" }).click();
  await choosePhoto(page, "front");
  const url = page.url();
  const id = url.split("/").at(-1)!;
  const beforeReconcile = new Promise<void>((resolve) => {
    void page.route("**/photos/front/reconcile", () => { resolve(); });
  });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await beforeReconcile;
  const response = await request.get(`${directApi}/assessment-runs/${id}/photos`);
  expect((await response.json()).slots[0].status).toBe("awaiting_upload");
  const completedKey = (await puts(request))[prior];
  expect(completedKey).toBeTruthy();
  await page.close();
  await request.post(fixture + "/deliver", { data: { key: completedKey } });
  const reopened = await browser.newPage();
  try {
    await reopened.goto(url);
    await expect(reopened.getByText("Assessment photos ready")).toBeVisible();
  } finally {
    await reopened.close();
  }
});
