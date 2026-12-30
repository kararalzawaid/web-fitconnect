import { createHash } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { choosePhoto, syntheticJpeg } from "../support/photos";

const fixture = "http://127.0.0.1:4301";
const directApi = "http://127.0.0.1:4300";
const puts = async (request: APIRequestContext): Promise<string[]> =>
  (await request.get(fixture + "/puts")).json();

test("save triggers PUTs, ready photos reopen, and slot errors preserve sibling progress", async ({ page, request }) => {
  const physiqueRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/physique-assessment")) physiqueRequests.push(request.method());
  });
  const physique = page.getByRole("button", { name: "Run physique assessment", exact: true });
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
  await expect(physique).toBeDisabled();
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
  const previewUrls = await previews.evaluateAll((images) => images.map((image) => (image as HTMLImageElement).src));
  const hashes = await Promise.all(previewUrls.map(async (url) =>
    createHash("sha256").update(await (await request.get(url)).body()).digest("hex")));
  expect(await puts(request)).toHaveLength(prior + 4);
  expect(physiqueRequests).toEqual([]);
  await page.route("**/physique-assessment", (route) => route.fulfill({
    status: 503, json: { error: "Photo links expired. Run the assessment again." },
  }), { times: 1 });
  await physique.click();
  await expect(page.getByRole("alert").filter({ hasText: "Photo links expired" })).toBeVisible();
  await physique.click();
  await expect(page.getByRole("heading", { name: "Mock assessment" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Legs" })).toContainText("Unclear");
  expect(physiqueRequests).toEqual(["POST", "POST"]);
  await expect(page.getByRole("button", { name: "Edit photos" })).toHaveCount(0);
  const modelCalls = await (await request.post(fixture + "/analysis-count", { data: {} })).json();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Mock assessment" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Legs" })).toContainText("Unclear");
  await expect(physique).toHaveCount(0);
  expect(await previews.evaluateAll((images) => images.map((image) => (image as HTMLImageElement).src))).toEqual(previewUrls);
  expect(await Promise.all(previewUrls.map(async (url) =>
    createHash("sha256").update(await (await request.get(url)).body()).digest("hex")))).toEqual(hashes);
  expect(physiqueRequests).toEqual(["POST", "POST"]);
  expect(await (await request.post(fixture + "/analysis-count", { data: {} })).json()).toBe(modelCalls);
  const originalView = page.getByRole("region", { name: "Mock assessment" });
  const originalResult = await originalView.innerText();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.reload();
    await expect(originalView.getByRole("heading", { level: 3 })).toHaveCount(8);
    await expect(originalView.getByRole("region", { name: "Upper chest" })).toBeVisible();
    await expect(originalView.getByRole("region", { name: "Legs" })).toContainText("Crop, View unavailable");
    expect(await originalView.innerText()).toBe(originalResult);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const reopened = await previews.evaluateAll(images => images.map(image => (image as HTMLImageElement).src));
    expect(reopened).toEqual(previewUrls);
    expect(await Promise.all(reopened.map(async (url) =>
      createHash("sha256").update(await (await request.get(url)).body()).digest("hex")))).toEqual(hashes);
  }
  expect(physiqueRequests).toEqual(["POST", "POST"]);
  expect(await (await request.post(fixture + "/analysis-count", { data: {} })).json()).toBe(modelCalls);
  const recheck = page.getByRole("button", { name: "Recheck assessment" });
  let finishPreview!: () => void;
  const waitForPreview = new Promise<void>(resolve => { finishPreview = resolve; });
  await page.route("**/physique-assessment/recheck", async route => {
    await waitForPreview;
    await route.continue();
  }, { times: 1 });
  await recheck.click();
  try {
    await expect(page.getByRole("button", { name: "Rechecking…" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Delete assessment" })).toBeDisabled();
    expect(await originalView.innerText()).toBe(originalResult);
  } finally {
    finishPreview();
  }
  await expect(page.getByRole("heading", { name: "Recheck preview" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Mock assessment" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete assessment" })).toBeVisible();
  await page.getByRole("button", { name: "Dismiss preview" }).click();
  await expect(page.getByRole("heading", { name: "Recheck preview" })).toHaveCount(0);
  expect(await originalView.innerText()).toBe(originalResult);
  await recheck.click();
  await expect(page.getByRole("heading", { name: "Recheck preview" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Recheck preview" })).toHaveCount(0);
  await page.route("**/physique-assessment/recheck", route => route.fulfill({
    status: 503, json: { error: "Couldn’t recheck the assessment. Try again." },
  }), { times: 1 });
  await recheck.click();
  await expect(page.getByRole("alert").filter({ hasText: "Couldn’t recheck" })).toBeVisible();
  expect(await originalView.innerText()).toBe(originalResult);
  await expect(page.getByRole("heading", { name: "Mock assessment" })).toBeVisible();
  expect(await (await request.post(fixture + "/analysis-count", { data: {} })).json()).toBe(modelCalls + 2);

  await page.route("**/physique-assessment/recheck", route => route.fulfill({
    status: 404, json: { error: "Route not found" },
  }), { times: 1 });
  await recheck.click();
  await expect(page.getByRole("alert").filter({ hasText: "Recheck is unavailable" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Mock assessment" })).toBeVisible();
  await expect(previews).toHaveCount(3);

  await recheck.click();
  const previewView = page.getByRole("region", { name: "Recheck preview" });
  const savedView = page.getByRole("region", { name: "Mock assessment" });
  await expect(previewView).toBeVisible();
  await expect(previewView.getByText("Mock assessment", { exact: true })).toBeVisible();
  const observation = await previewView.getByText(/Front view fixture result/).textContent();
  await expect(savedView.getByText(observation!)).toHaveCount(0);
  await page.getByRole("button", { name: "Save recheck" }).click();
  await expect(previewView).toHaveCount(0);
  await expect(savedView.getByText(observation!)).toBeVisible();
  await page.reload();
  await expect(savedView.getByText(observation!)).toBeVisible();
  expect(await (await request.post(fixture + "/analysis-count", { data: {} })).json()).toBe(modelCalls + 3);

  let allowRecheck!: () => void;
  let markPending!: () => void;
  const pending = new Promise<void>((resolve) => { markPending = resolve; });
  const held = new Promise<void>((resolve) => { allowRecheck = resolve; });
  await page.route("**/physique-assessment/recheck", async (route) => {
    markPending();
    await held;
    await route.continue();
  }, { times: 1 });
  await recheck.click();
  await pending;
  try {
    expect((await request.delete(`${directApi}/assessment-runs/${id}`)).ok()).toBeTruthy();
  } finally {
    allowRecheck();
  }
  await expect(page.getByRole("alert").filter({ hasText: "This assessment is no longer available" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recheck preview" })).toHaveCount(0);
  await expect(previews).toHaveCount(0);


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

test("a stale Save refreshes the selection and preserves the local draft", async ({ page, request }) => {
  const { id } = await (await request.post(directApi + "/assessment-runs", { data: {} })).json();
  const path = `${directApi}/assessment-runs/${id}`;
  await page.goto(`/assessments/${id}`);
  await choosePhoto(page, "front");
  const photo = await syntheticJpeg(page, "#344f55");
  const otherSave = await request.post(path + "/photo-saves", { data: {
    saveId: crypto.randomUUID(), expectedRevision: 0,
    slots: [{ angle: "back", action: "upload", sizeBytes: photo.length }],
  } });
  const { uploads: [back] } = await otherSave.json();
  expect((await request.put(back.url, { data: photo, headers: back.headers })).status()).toBe(200);
  await request.post(fixture + "/deliver", { data: { key: (await puts(request)).at(-1) } });

  const save = page.getByRole("button", { name: "Save", exact: true });
  await save.click();
  await expect(page.getByRole("alert").filter({ hasText: "Photos changed. Review the current selection and save again." })).toBeVisible();
  await expect(page.getByRole("img", { name: "front assessment photo" })).toBeVisible();
  await expect(page.getByRole("img", { name: "back assessment photo" })).toBeVisible();
  const prior = (await puts(request)).length;
  await save.click();
  await expect.poll(async () => (await puts(request)).length).toBe(prior + 1);
  await request.post(fixture + "/deliver", { data: { key: (await puts(request)).at(-1) } });
  await expect(page.getByText("Assessment photos ready")).toBeVisible();
  const current = await (await request.get(path + "/photos")).json();
  expect(current.slots).toEqual(expect.arrayContaining([
    expect.objectContaining({ angle: "front", status: "ready" }),
    expect.objectContaining({ angle: "back", status: "ready", attemptId: back.attemptId }),
  ]));
});

test("a completion racing recovery refreshes the slot without replacing the ready attempt", async ({ page, request }) => {
  const { id } = await (await request.post(directApi + "/assessment-runs", { data: {} })).json();
  const path = `${directApi}/assessment-runs/${id}`;
  await page.goto("about:blank");
  const photo = await syntheticJpeg(page, "#344f55");
  const firstSave = await request.post(path + "/photo-saves", { data: {
    saveId: crypto.randomUUID(), expectedRevision: 0,
    slots: [{ angle: "front", action: "upload", sizeBytes: photo.length }],
  } });
  const { uploads: [front] } = await firstSave.json();
  await page.goto(`/assessments/${id}`);
  await expect(page.getByText("Select photo again")).toBeVisible();
  await choosePhoto(page, "front");

  const prior = (await puts(request)).length;
  await page.route("**/photo-saves", async (route) => {
    expect((await request.put(front.url, { data: photo, headers: front.headers })).status()).toBe(200);
    await request.post(fixture + "/deliver", { data: { key: (await puts(request)).at(-1) } });
    await route.continue();
  }, { times: 1 });
  await page.getByRole("button", { name: "Save replacement" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Photos changed. Review the current selection and save again." })).toBeVisible();
  await expect(page.getByText("Assessment photos ready")).toBeVisible();
  expect(await puts(request)).toHaveLength(prior + 1);
  const current = await (await request.get(path + "/photos")).json();
  expect(current.slots).toEqual([expect.objectContaining({ attemptId: front.attemptId, status: "ready" })]);
  const preview = page.getByRole("img", { name: "front assessment photo" });
  await expect(preview).toHaveAttribute("src", current.slots[0].preview);
  await page.getByRole("button", { name: "Edit photos" }).click();
  await expect(preview).toHaveAttribute("src", /^blob:/);
});

test("a delayed Save response cannot upload to an attempt replaced in another tab", async ({ page, request }) => {
  const { id } = await (await request.post(directApi + "/assessment-runs", { data: {} })).json();
  const path = `${directApi}/assessment-runs/${id}`;
  await page.goto("about:blank");
  const photo = await syntheticJpeg(page, "#344f55");
  const selection = { angle: "front", action: "upload", sizeBytes: photo.length };
  const firstSave = await request.post(path + "/photo-saves", { data: {
    saveId: crypto.randomUUID(), expectedRevision: 0,
    slots: [selection, { ...selection, angle: "side" }],
  } });
  const { uploads } = await firstSave.json();
  const side = uploads.find((slot: { angle: string }) => slot.angle === "side");
  const frontRegion = page.getByRole("region", { name: "front", exact: true });
  const sideRegion = page.getByRole("region", { name: "side", exact: true });
  await page.goto(`/assessments/${id}`);
  await expect(frontRegion.getByText("Select photo again")).toBeVisible();
  await choosePhoto(page, "front");
  const prior = (await puts(request)).length;

  await page.route("**/photo-saves", async (route) => {
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    const delayed = await response.json();
    const { attemptId } = delayed.uploads[0];
    await request.post(path + "/photos/front/reconcile", { data: { attemptId } });
    const newer = await request.post(path + "/photo-saves", { data: {
      saveId: crypto.randomUUID(), expectedRevision: delayed.revision,
      slots: [selection, { angle: "side", action: "keep", attemptId: side.attemptId }],
      recovery: { angle: "front", attemptId },
    } });
    expect(newer.status()).toBe(200);
    const { uploads: [replacement] } = await newer.json();
    expect((await request.put(replacement.url, { data: photo, headers: replacement.headers })).status()).toBe(200);
    await request.post(fixture + "/deliver", { data: { key: (await puts(request)).at(-1) } });
    await expect(frontRegion.getByText("Ready", { exact: true })).toBeVisible();
    await route.fulfill({ response });
  }, { times: 1 });

  const saved = page.waitForResponse((response) => response.url().endsWith("/photo-saves"));
  await frontRegion.getByRole("button", { name: "Save replacement" }).click();
  expect((await saved).status()).toBe(200);
  await expect(sideRegion.getByRole("button", { name: "Check upload status" })).toBeVisible();
  await expect(frontRegion.getByText("Ready", { exact: true })).toBeVisible();
  expect(await puts(request)).toHaveLength(prior + 1);
});


test("two assessments reopen after an API restart and only the deleted run loses its photos", async ({ page, request }) => {
  const cases = [];
  for (const color of ["#24365c", "#354b35"]) {
    const { id } = await (await request.post(directApi + "/assessment-runs", { data: {} })).json();
    const api = `${directApi}/assessment-runs/${id}`;
    const before = (await puts(request)).length;
    await page.goto(`/assessments/${id}`);
    await choosePhoto(page, "front", color);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(async () => (await puts(request)).length).toBe(before + 1);
    await request.post(fixture + "/deliver", { data: { key: (await puts(request)).at(-1) } });
    await page.getByRole("button", { name: "Run physique assessment" }).click();
    await expect(page.getByRole("heading", { name: "Mock assessment" })).toBeVisible();
    const detail = await (await request.get(api)).json();
    cases.push({ id, api, detail });
  }
  const count = await (await request.post(fixture + "/analysis-count", { data: {} })).json();
  expect((await request.post(fixture + "/restart-api", { data: {} })).status()).toBe(204);
  for (const { id, api, detail } of cases) {
    await page.goto(`/assessments/${id}`);
    await expect(page.getByRole("heading", { name: "Mock assessment" })).toBeVisible();
    expect(await (await request.get(api)).json()).toEqual(detail);
    await expect(page.locator(".photo-frame img")).toHaveAttribute("src", detail.assessment.photos[0].preview);
  }
  const [removed, kept] = cases;
  // A separate deletion is still in its upload grace window.
  const { id: pendingId } = await (await request.post(directApi + "/assessment-runs", { data: {} })).json();
  const pendingApi = `${directApi}/assessment-runs/${pendingId}`;
  expect((await request.post(pendingApi + "/photo-saves", { data: {
    saveId: crypto.randomUUID(), expectedRevision: 0,
    slots: [{ angle: "front", action: "upload", sizeBytes: 120 }],
  } })).status()).toBe(200);
  expect((await request.delete(pendingApi)).status()).toBe(202);
  await page.goto(`/assessments/${removed.id}`);
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Delete assessment" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Photo cleanup pending" })).toBeVisible();
  await expect(page.getByRole("link", { name: removed.id, exact: true })).toHaveCount(0);
  expect((await request.get(removed.api)).status()).toBe(404);
  const webOrigin = new URL(page.url()).origin;
  expect((await request.get(webOrigin + removed.detail.assessment.photos[0].preview)).status()).toBe(404);
  await request.post(fixture + "/cleanup-deleted", { data: { runId: removed.id } });
  await expect(page.getByText("Photos deleted. Other photo cleanup pending.", { exact: true }))
    .toBeVisible({ timeout: 10000 });
  expect(await (await request.get(pendingApi + "/deletion-status")).json()).toEqual({ status: "pending" });
  await page.getByRole("link", { name: kept.id, exact: true }).click();
  await expect(page.getByRole("heading", { name: "Mock assessment" })).toBeVisible();
  expect((await request.get(webOrigin + kept.detail.assessment.photos[0].preview)).status()).toBe(200);
  expect(await (await request.post(fixture + "/analysis-count", { data: {} })).json()).toBe(count);
});

test("Run assessment rejects a stale ready selection before it reaches Luna", async ({ page, request }) => {
  const { id } = await (await request.post(directApi + "/assessment-runs", { data: {} })).json();
  const api = `${directApi}/assessment-runs/${id}`;
  await page.goto(`/assessments/${id}`);
  const prior = (await puts(request)).length;
  await choosePhoto(page, "front");
  await choosePhoto(page, "side");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(async () => (await puts(request)).length).toBe(prior + 2);
  for (const key of (await puts(request)).slice(prior)) {
    await request.post(fixture + "/deliver", { data: { key } });
  }
  await expect(page.getByText("Assessment photos ready")).toBeVisible();
  const { slots, revision } = await (await request.get(api + "/photos")).json();
  const front = slots.find((slot: { angle: string }) => slot.angle === "front");
  expect((await request.post(api + "/photo-saves", { data: {
    saveId: crypto.randomUUID(), expectedRevision: revision,
    slots: [{ angle: "front", action: "keep", attemptId: front.attemptId }],
  } })).status()).toBe(200);
  const count = await (await request.post(fixture + "/analysis-count", { data: {} })).json();
  const action = page.getByRole("button", { name: "Run physique assessment", exact: true });
  const blocked = page.waitForResponse(response => response.url().endsWith("/physique-assessment"));
  await action.click();
  expect((await blocked).status()).toBe(409);
  await expect(page.getByText("Assessment photos changed. Review them and try again.")).toBeVisible();
  await expect(page.locator(".photo-frame img")).toHaveCount(1);
  expect(await (await request.post(fixture + "/analysis-count", { data: {} })).json()).toBe(count);
  await action.click();
  await expect(page.getByRole("heading", { name: "Mock assessment" })).toBeVisible();
  expect(await (await request.post(fixture + "/analysis-count", { data: {} })).json()).toBe(count + 1);
});

test("checking an upload in a stale draft tab opens the already saved snapshot", async ({ page, request }) => {
  const { id } = await (await request.post(directApi + "/assessment-runs", { data: {} })).json();
  const api = `${directApi}/assessment-runs/${id}`;
  const prior = (await puts(request)).length;
  await page.goto("about:blank");
  const photo = await syntheticJpeg(page, "#344f55");
  const { uploads: [upload] } = await (await request.post(api + "/photo-saves", { data: {
    saveId: crypto.randomUUID(), expectedRevision: 0,
    slots: [{ angle: "front", action: "upload", sizeBytes: photo.length }],
  } })).json();
  const old = await (await request.get(api + "/photos")).json();
  let assessmentSaved = false;
  await page.route(/\/photos$/, route => route.fulfill({ json: old }));
  await page.route(/\/photos\/front\/reconcile$/, route =>
    assessmentSaved ? route.continue() : route.fulfill({ json: { ...old, presence: "missing" } }),
  );
  await page.goto(`/assessments/${id}`);
  const check = page.getByRole("button", { name: "Check upload status", exact: true });
  await expect(check).toBeVisible();
  expect((await request.put(upload.url, { data: photo, headers: upload.headers })).status()).toBe(200);
  await request.post(fixture + "/deliver", { data: { key: (await puts(request))[prior] } });
  expect((await request.post(api + "/physique-assessment", { headers: { "x-photo-revision": "1" } })).status()).toBe(200);
  assessmentSaved = true;
  await check.click();
  await expect(page.getByRole("heading", { name: "Mock assessment" })).toBeVisible();
  await expect(check).toHaveCount(0);
});

test("the legacy saved view reopens its seven groups and exact preview without analysis", async ({ page, request }) => {
  const { id } = await (await request.post(directApi + "/assessment-runs", { data: {} })).json();
  const api = `${directApi}/assessment-runs/${id}`;
  await page.goto("about:blank");
  const photo = await syntheticJpeg(page, "#344f55");
  const { uploads: [upload] } = await (await request.post(api + "/photo-saves", { data: {
    saveId: crypto.randomUUID(), expectedRevision: 0,
    slots: [{ angle: "front", action: "upload", sizeBytes: photo.length }],
  } })).json();
  expect((await request.put(upload.url, { data: photo, headers: upload.headers })).status()).toBe(200);
  await request.post(fixture + "/deliver", { data: { key: (await puts(request)).at(-1) } });
  const ready = await (await request.get(api + "/photos")).json();
  const attemptId = ready.slots.find((slot: { angle: string }) => slot.angle === "front").attemptId;
  expect((await request.post(fixture + "/seed-legacy-assessment", { data: { runId: id, attemptId } })).status()).toBe(204);
  const count = await (await request.post(fixture + "/analysis-count", { data: {} })).json();
  await page.goto(`/assessments/${id}`);
  const image = page.getByRole("img", { name: "front assessment photo" });
  await expect(page.getByRole("region", { name: "Chest", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Upper chest" })).toHaveCount(0);
  const url = await image.evaluate((img: HTMLImageElement) => img.src);
  expect(await (await request.get(url)).body()).toEqual(photo);
  const result = page.getByRole("region", { name: "Mock assessment" });
  const originalResult = await result.innerText();
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.reload();
    await expect(result.getByRole("heading", { level: 3 })).toHaveCount(7);
    await expect(result.getByRole("region", { name: "Chest", exact: true })).toBeVisible();
    await expect(result.getByRole("region", { name: "Upper chest" })).toHaveCount(0);
    expect(await result.innerText()).toBe(originalResult);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await expect(image).toBeVisible();
    expect(await image.evaluate((img: HTMLImageElement) => img.src)).toBe(url);
    expect(await (await request.get(url)).body()).toEqual(photo);
  }
  expect(await (await request.post(fixture + "/analysis-count", { data: {} })).json()).toBe(count);

  await page.getByRole("button", { name: "Recheck assessment" }).click();
  await expect(page.getByRole("heading", { name: "Recheck preview" })).toBeVisible();
  expect((await request.delete(api)).ok()).toBeTruthy();
  await page.getByRole("button", { name: "Save recheck" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "This assessment is no longer available" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Recheck preview" })).toHaveCount(0);
  await expect(result).toHaveCount(0);
  await expect(image).toHaveCount(0);

});
