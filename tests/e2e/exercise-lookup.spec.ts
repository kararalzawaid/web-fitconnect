import { expect, test } from "@playwright/test";
import type { ExerciseLookup } from "../../lib/training-setup/exercise-contract";
import { choosePhoto } from "../support/photos";

const fixture = "http://127.0.0.1:4301";
const directApi = "http://127.0.0.1:4300";

test("catalog groups and clicked details reuse cache without automatic detail calls", async ({ page, request }) => {
  const counts = async () => (await request.get(fixture + "/exercise-lookup-counts")).json();
  const baseline = await counts();
  const created = await request.post(`${directApi}/assessment-runs`, { data: {} });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  await page.goto(`/assessments/${id}`);
  const previousPuts = await (await request.get(fixture + "/puts")).json();
  await choosePhoto(page, "front");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(async () => (await (await request.get(fixture + "/puts")).json()).length)
    .toBe(previousPuts.length + 1);
  const uploaded = await (await request.get(fixture + "/puts")).json();
  expect((await request.post(fixture + "/deliver", { data: { key: uploaded.at(-1) } })).ok()).toBe(true);
  await page.reload();
  const assess = page.getByRole("button", { name: "Run physique assessment" });
  await expect(assess).toBeEnabled();
  await assess.click();
  await expect(page.getByRole("heading", { name: "Mock assessment" })).toBeVisible();

  await page.goto(`/assessments/${id}/training-setup`);
  await expect(page.getByRole("heading", { name: "Muscle group priorities" })).toBeVisible();
  const generate = page.getByRole("button", { name: "Generate exercises", exact: true });
  await expect(generate).toHaveCount(0);
  expect(await counts()).toEqual(baseline);

  const confirmed = await request.post(`${directApi}/assessment-runs/${id}/training-setup/confirm`, { data: {
    expectedRevision: 0,
    inputs: {
      priorities: {
        upper_chest: 4, lower_chest: null, shoulders: null, biceps: null,
        triceps: null, abdominals: null, back: null, legs: null,
      },
      trainingDays: 2, sessionMinutes: 45, goal: "general_strength", experience: "beginner",
      equipment: "standard_gym", week: [["chest", "triceps"], [], ["abdomen"], [], [], [], []],
    },
  } });
  expect(confirmed.ok()).toBe(true);
  await page.reload();
  await expect(generate).toBeVisible();
  expect(await counts()).toEqual(baseline);
  const logs = page.getByRole("region", { name: "MuscleWiki request log" });
  async function generateAndRead() {
    const lookup = page.waitForResponse((response) =>
      response.request().method() === "POST" && response.url().endsWith("/exercise-candidates"));
    await generate.click();
    return await (await lookup).json() as ExerciseLookup;
  }
  const first = await generateAndRead();
  expect(first.fastApiHandoff).toEqual({ status: "received", muscleWikiExercises: 5, freeExerciseDbRecords: 897 });
  await expect(page.getByText("FastAPI received 5 MuscleWiki exercises and 897 Free Exercise DB records.")).toBeVisible();
  expect(first.usage).toEqual({ limit: null, total: 3, list: 3, detail: 0, retries: 0 });
  expect(first.groups.map(({ group }) => group)).toEqual(["chest", "triceps", "abdomen"]);
  const stored = await (await request.get(fixture + "/exercise-lookup-db?assessmentId=" + id)).json();
  expect(stored[0]).toEqual({ id: first.lookupLog.id, revision: 1, requests: 3, retries: 0 });
  const afterList = await counts();
  expect(afterList.exerciseRequests - baseline.exerciseRequests).toBe(3);
  await expect(logs.getByRole("status")).toContainText("3 MuscleWiki calls used");
  await logs.getByText("View requests", { exact: true }).click();
  await expect(logs.getByRole("row")).toHaveCount(4);
  await expect(logs.getByText(/Any difficulty/)).toHaveCount(3);

  const catalog = page.getByRole("region", { name: "Exercise catalog matches" });
  await catalog.getByText(/^Chest · \d+ matches$/).click();
  expect(await counts()).toEqual(afterList);
  await catalog.getByRole("button", { name: "Fixture shared press", exact: true }).click();
  await expect(catalog.getByText("1 MuscleWiki detail call")).toBeVisible();
  expect((await counts()).exerciseRequests - afterList.exerciseRequests).toBe(1);
  expect((await counts()).videoRequests).toBe(afterList.videoRequests);

  const afterDetail = await counts();
  await page.reload();
  await logs.getByText("View requests", { exact: true }).click();
  await expect(logs.getByRole("row")).toHaveCount(4);
  expect(await counts()).toEqual(afterDetail);
  const warm = await generateAndRead();
  expect(warm.usage.total).toBe(0);
  expect(warm.cacheHits).toBe(3);
  expect(warm.groups).toEqual(first.groups);
  await catalog.getByText(/^Chest · \d+ matches$/).click();
  await catalog.getByRole("button", { name: "Fixture shared press", exact: true }).click();
  await expect(catalog.getByText("Details from cache")).toBeVisible();
  expect(await counts()).toEqual(afterDetail);
});
