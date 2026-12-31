import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { choosePhoto } from "../support/photos";

const fixture = "http://127.0.0.1:4301";
const directApi = "http://127.0.0.1:4300";
const backendPath = (id: string) => `${directApi}/assessment-runs/${id}`;

async function saveAssessment(page: Page, request: APIRequestContext) {
  const created = await request.post(`${directApi}/assessment-runs`, { data: {} });
  expect(created.status()).toBe(201);
  const { id } = await created.json();
  const puts = await (await request.get(fixture + "/puts")).json();
  await page.goto(`/assessments/${id}`);
  await choosePhoto(page, "front");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(async () => (await (await request.get(fixture + "/puts")).json()).length)
    .toBe(puts.length + 1);
  const uploaded = await (await request.get(fixture + "/puts")).json();
  expect((await request.post(fixture + "/deliver", { data: { key: uploaded.at(-1) } })).ok()).toBe(true);
  await page.getByRole("button", { name: "Run physique assessment" }).click();
  await expect(page.getByRole("heading", { name: "Mock assessment" })).toBeVisible();

  return id as string;
}

const day = (page: Page, number: number) => page.getByRole("button", { name: new RegExp(`^Day ${number}(?:\\s|$)`) });

async function openSetup(page: Page, id: string) {
  await page.goto(`/assessments/${id}`);
  await page.getByRole("link", { name: "Training setup" }).click();
  await expect(page.getByRole("heading", { name: "Training week" })).toBeVisible();
}

test("edits day assignments and reopens the confirmed three-day week after restart", async ({ page, request, browser, baseURL }) => {
  const id = await saveAssessment(page, request);
  const seeded = await request.patch(`${backendPath(id)}/training-priorities`, {
    data: { upper_chest: 5, lower_chest: 2, biceps: 3 },
  });
  expect(seeded.ok()).toBe(true);
  await page.getByRole("link", { name: "Training setup" }).click();
  await expect(page.getByRole("combobox", { name: "Training days", exact: true })).toHaveCount(0);
  await expect(page.getByText("0 training days scheduled")).toBeVisible();
  await expect(page.getByRole("button", { name: "Review inputs" })).toBeDisabled();
  await expect(page.getByRole("combobox", { name: /priority$/ })).toHaveCount(7);
  await expect(page.getByRole("combobox", { name: "Chest priority", exact: true })).toHaveValue("5");
  await expect(page.getByLabel("Upper chest priority")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Upper chest", exact: true })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Chest priority", exact: true }).selectOption("4");
  await expect(page.getByLabel("Biceps priority")).toHaveValue("3");
  await expect(page.getByText(/If you schedule Legs, the planner will include balanced coverage/)).toBeVisible();
  await page.getByLabel("Biceps priority").selectOption("");
  await page.getByLabel("Abdominals priority").selectOption("5");
  await page.getByLabel("Session length (minutes)").fill("60");
  await page.getByLabel("Goal").selectOption("muscle_growth");
  await page.getByLabel("Experience").selectOption("intermediate");

  await page.getByRole("button", { name: "Push / Pull / Legs" }).click();
  await expect(day(page, 1)).toContainText("Chest, Shoulders, Triceps");
  await expect(day(page, 3)).toContainText("Back, Biceps");
  await expect(day(page, 5)).toContainText("Legs");
  for (const index of [2, 4, 6, 7]) await expect(day(page, index)).toContainText("Rest");

  await day(page, 1).press("Enter");
  await expect(page.getByText("Move session to", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Move session", exact: true })).toHaveCount(0);
  await page.getByRole("checkbox", { name: "Shoulders", exact: true }).uncheck();
  await page.getByRole("checkbox", { name: "Triceps", exact: true }).uncheck();
  await page.getByRole("checkbox", { name: "Biceps", exact: true }).check();
  await page.getByRole("checkbox", { name: "Abdominals", exact: true }).check();
  // Check edited assignments survive a declined preset replacement.
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("replace the current day assignments");
    await dialog.dismiss();
  });
  await page.getByRole("button", { name: "Push / Pull / Legs" }).click();
  await expect(day(page, 1)).toContainText("Chest, Biceps, Abdominals");
  await expect(day(page, 3)).toContainText("Back, Biceps");
  await expect(page.getByText("3 training days scheduled")).toBeVisible();
  await day(page, 2).click();
  await page.getByRole("checkbox", { name: "Legs", exact: true }).check();
  await expect(page.getByText("4 training days scheduled")).toBeVisible();
  await page.getByRole("checkbox", { name: "Legs", exact: true }).uncheck();
  await expect(page.getByText("3 training days scheduled")).toBeVisible();
  await expect(day(page, 2)).toContainText("Rest");
  await day(page, 1).click();

  // Keep the 5/5 group priority while leaving Abdominals out of the confirmed split.
  await expect(day(page, 1)).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("checkbox", { name: "Abdominals", exact: true }).uncheck();
  await page.getByRole("button", { name: "Review inputs" }).click();
  await expect(page.getByText("Standard gym", { exact: true })).toBeVisible();
  await expect(page.getByText("3 per week", { exact: true })).toBeVisible();
  await expect(page.getByText("4/5", { exact: true })).toBeVisible();
  await expect(page.getByText("Abdominals is set to 5/5 and has no training day.")).toBeVisible();
  await expect(page.getByText(/Chest is set to.*no training day/)).toHaveCount(0);
  await page.getByRole("button", { name: "Confirm planner inputs" }).click();
  await expect(page.getByText("Training setup saved.")).toBeVisible();

  const path = `${backendPath(id)}/training-setup`;
  const confirmed = await (await request.get(path)).json();
  expect(confirmed).toEqual({ setup: {
    revision: 1,
    inputs: {
      priorities: {
        upper_chest: 4, lower_chest: 4, shoulders: null, biceps: null,
        triceps: null, abdominals: 5, back: null, legs: null,
      },
      trainingDays: 3, sessionMinutes: 60, goal: "muscle_growth", experience: "intermediate",
      equipment: "standard_gym",
      week: [["chest", "biceps"], [], ["back", "biceps"], [], ["legs"], [], []],
    },
  } });
  expect((await request.post(fixture + "/restart-api", { data: {} })).status()).toBe(204);

  const mobile = await browser.newContext({ baseURL, viewport: { width: 390, height: 900 }, isMobile: true, hasTouch: true });
  try {
    const reopened = await mobile.newPage();
    await openSetup(reopened, id);
    await expect(reopened.getByText("3 training days scheduled")).toBeVisible();
    await expect(reopened.getByLabel("Session length (minutes)")).toHaveValue("60");
    await expect(reopened.getByLabel("Goal")).toHaveValue("muscle_growth");
    await expect(reopened.getByLabel("Experience")).toHaveValue("intermediate");
    for (const [region, value] of Object.entries({
      Chest: "4", Shoulders: "", Biceps: "",
      Triceps: "", Abdominals: "5", Back: "", Legs: "",
    })) await expect(reopened.getByRole("combobox", { name: `${region} priority`, exact: true })).toHaveValue(value);
    for (const [index, label] of ["Chest, Biceps", "Rest", "Back, Biceps", "Rest", "Legs", "Rest", "Rest"].entries()) {
      await expect(day(reopened, index + 1)).toContainText(label);
    }
    await expect.poll(() => reopened.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    expect(await (await request.get(path)).json()).toEqual(confirmed);
    await day(reopened, 3).tap();
    await expect(reopened.getByText("Move session to", { exact: true })).toHaveCount(0);
    await expect(reopened.getByRole("button", { name: "Move session", exact: true })).toHaveCount(0);
    await reopened.getByRole("checkbox", { name: "Biceps", exact: true }).uncheck();
    await reopened.getByRole("checkbox", { name: "Back", exact: true }).uncheck();
    await expect(day(reopened, 3)).toContainText("Rest");
    await expect(reopened.getByText("2 training days scheduled")).toBeVisible();
    await expect(day(reopened, 1)).toContainText("Chest, Biceps");
    await reopened.getByRole("combobox", { name: "Chest priority", exact: true }).selectOption("");
    await reopened.getByLabel("Session length (minutes)").fill("55");
    await reopened.getByRole("button", { name: "Review inputs" }).click();
    await expect(reopened.getByText("Standard gym", { exact: true })).toBeVisible();
    await expect(reopened.getByText("2 per week", { exact: true })).toBeVisible();
    await reopened.getByRole("button", { name: "Confirm planner inputs" }).click();
    await expect(reopened.getByText("Training setup saved.")).toBeVisible();
    expect((await (await request.get(path)).json()).setup.inputs).toEqual({
      ...confirmed.setup.inputs,
      priorities: { ...confirmed.setup.inputs.priorities, upper_chest: null, lower_chest: null },
      trainingDays: 2,
      sessionMinutes: 55,
      week: [["chest", "biceps"], [], [], [], ["legs"], [], []],
    });
  } finally {
    await mobile.close();
  }
});

test("keeps edits on failed confirmation and requires review again after a stale revision", async ({ page, request, browser, baseURL }) => {
  const id = await saveAssessment(page, request);
  await page.getByRole("link", { name: "Training setup" }).click();
  await page.getByRole("button", { name: "Full body" }).click();
  await page.getByRole("button", { name: "Review inputs" }).click();
  await page.route("**/training-setup/confirm", (route) =>
    route.fulfill({ status: 503, json: { error: "Database unavailable" } }), { times: 1 });
  await page.getByRole("button", { name: "Confirm planner inputs" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Couldn’t confirm planner inputs.");
  await expect(page.getByText("45 minutes", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Confirm planner inputs" }).click();
  await expect(page.getByText("Training setup saved.")).toBeVisible();
  await page.getByRole("button", { name: "Edit setup" }).click();

  const otherContext = await browser.newContext({ baseURL });
  try {
    const other = await otherContext.newPage();
    await openSetup(other, id);
    await other.getByLabel("Session length (minutes)").fill("50");
    await other.getByRole("button", { name: "Review inputs" }).click();
    await other.getByRole("button", { name: "Confirm planner inputs" }).click();
    await expect(other.getByText("Training setup saved.")).toBeVisible();

    await page.getByLabel("Session length (minutes)").fill("70");
    await page.getByLabel("Legs priority").selectOption("4");
    await page.getByRole("button", { name: "Review inputs" }).click();
    await page.getByRole("button", { name: "Confirm planner inputs" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Training setup changed.");
    const path = `${backendPath(id)}/training-setup`;
    const current = (await (await request.get(path)).json()).setup;
    expect(current).toMatchObject({ revision: 2, inputs: { sessionMinutes: 50, priorities: { legs: null } } });
    await page.getByRole("button", { name: "Review my edits" }).click();
    await expect(page.getByRole("heading", { name: "Muscle group priorities" })).toBeFocused();
    await expect(page.getByLabel("Session length (minutes)")).toHaveValue("70");
    await expect(page.getByLabel("Legs priority")).toHaveValue("4");
    await page.getByRole("button", { name: "Review inputs" }).click();
    await page.getByRole("button", { name: "Confirm planner inputs" }).click();
    await expect(page.getByText("Training setup saved.")).toBeVisible();
    const final = (await (await request.get(path)).json()).setup;
    expect(final).toMatchObject({ revision: 3, inputs: { sessionMinutes: 70, priorities: { legs: 4 } } });
  } finally {
    await otherContext.close();
  }
});
