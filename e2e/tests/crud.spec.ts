import { expect, Page, test } from "@playwright/test";
import { PORT, TOKEN } from "../playwright.config";

// Every create / edit / delete path in the UI, plus the race that made a deleted item come back
// and throw "API 404: Event not found". Any uncaught page error fails the test.

const BASE = `http://127.0.0.1:${PORT}`;
const H = { "X-College-OS-Token": TOKEN };

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

async function openApp(page: Page) {
  await page.addInitScript(() => window.localStorage.setItem("college-os.setup-dismissed", "1"));
  await page.goto(`/#token=${TOKEN}`);
  await expect(page.getByTestId("greeting")).toBeVisible();
}

// The cards keep rotating, so a pointer click can land on a neighbour; activate the card directly.
const clickCard = (page: Page, id: string) => page.getByTestId(`nav-${id}`).evaluate((el) => (el as HTMLElement).click());

test("reminders: add, complete, convert, delete, and delete twice without errors", async ({ page }) => {
  const errors = watchErrors(page);
  await openApp(page);
  await clickCard(page, "reminders");

  const input = page.getByPlaceholder("New reminder...");
  for (const title of ["E2E reminder one", "E2E reminder two", "E2E reminder three"]) {
    await input.fill(title);
    await page.getByRole("button", { name: "ADD REMINDER" }).click();
    await expect(page.getByText(title, { exact: true })).toBeVisible();
  }

  const row = (title: string) =>
    page.getByText(title, { exact: true }).locator("xpath=ancestor::div[contains(@class,'rounded-xl')][1]");

  // Complete
  await row("E2E reminder one").locator("button").first().click();
  await expect(page.getByText("E2E reminder one", { exact: true })).toHaveClass(/line-through/);

  // Convert to event (copies it into the calendar, the reminder stays)
  await row("E2E reminder two").getByTitle("Convert to Calendar Event").click();
  await expect(page.getByText("Added to Calendar")).toBeVisible();
  await expect(page.getByText("E2E reminder two", { exact: true })).toBeVisible();
  const events = await (await page.request.get(`${BASE}/api/events`, { headers: H })).json();
  expect(events.some((e: { title: string }) => e.title === "E2E reminder two")).toBe(true);

  // Delete, with a fast double click (the second request gets a 404 and must be ignored)
  await row("E2E reminder three").getByTitle("Delete reminder").dblclick();
  await expect(page.getByText("E2E reminder three", { exact: true })).toBeHidden();

  // Deleted elsewhere (another window) before we click: still no crash
  const list = await (await page.request.get(`${BASE}/api/reminders`, { headers: H })).json();
  const one = list.find((r: { title: string }) => r.title === "E2E reminder one");
  await page.request.delete(`${BASE}/api/reminders/${one.id}`, { headers: H });
  // The list may already have refreshed; if the row is still there, clicking it must not crash.
  await row("E2E reminder one").getByTitle("Delete reminder").click({ timeout: 2000 }).catch(() => undefined);
  await expect(page.getByText("E2E reminder one", { exact: true })).toBeHidden();
  await expect(page.getByTestId("notice")).toHaveCount(0);

  expect(errors).toEqual([]);
});

test("calendar: add and delete events, including a stale sync that finishes after the delete", async ({ page }) => {
  const errors = watchErrors(page);
  const today = todayKey();
  await page.request.post(`${BASE}/api/events`, {
    headers: H,
    data: { title: "Race Event", date: today, time: "10:00", category: "personal" },
  });

  // Hold the first full (Google) dashboard load, with a snapshot taken before the delete.
  let release!: () => void;
  const released = new Promise<void>((r) => (release = r));
  let held = false;
  await page.route("**/api/dashboard*", async (route) => {
    if (!held && !route.request().url().includes("local_only=true")) {
      held = true;
      const snapshot = await route.fetch();
      await released;
      await route.fulfill({ response: snapshot });
      return;
    }
    await route.continue();
  });

  await openApp(page);
  const cal = page.getByRole("region", { name: "Calendar Workspace" }).or(page.getByLabel("Calendar Workspace"));

  // Adding an event triggers a quick local reload, so the UI has data while the sync is still held.
  await cal.getByRole("button", { name: "+ Add Event" }).click();
  await cal.getByPlaceholder("Event title (e.g. CS201 Quiz)").fill("Kept Event");
  await cal.getByRole("button", { name: "Save" }).click();
  await expect(cal.getByText("Kept Event")).toBeVisible();
  await expect(cal.getByText("Race Event")).toBeVisible();

  const raceCard = cal.getByText("Race Event").locator("xpath=ancestor::div[contains(@class,'group')][1]");
  await raceCard.getByRole("button", { name: "Delete event" }).click({ force: true });
  await expect(cal.getByText("Race Event")).toBeHidden();

  // Now the slow sync lands with the old list. It must not bring the event back.
  release();
  await page.waitForTimeout(1500);
  await expect(cal.getByText("Race Event")).toBeHidden();
  await expect(cal.getByText("Kept Event")).toBeVisible();

  // Clicking delete on an event that is already gone is harmless.
  const keptCard = cal.getByText("Kept Event").locator("xpath=ancestor::div[contains(@class,'group')][1]");
  const evs = await (await page.request.get(`${BASE}/api/events`, { headers: H })).json();
  const kept = evs.find((e: { title: string }) => e.title === "Kept Event");
  await page.request.delete(`${BASE}/api/events/${kept.id}`, { headers: H });
  await keptCard.getByRole("button", { name: "Delete event" }).click({ force: true });
  await expect(cal.getByText("Kept Event")).toBeHidden();

  expect(errors).toEqual([]);
});

test("hobbies: add Guitar, Running and Gym, check in, add a step, move, delete", async ({ page }) => {
  const errors = watchErrors(page);
  await openApp(page);
  await clickCard(page, "hobbies");

  const presets: Array<[string, string]> = [
    ["Guitar", "Music"],
    ["Running", "Fitness"],
    ["Gym", "Fitness"],
  ];
  for (const [name, category] of presets) {
    await page.getByRole("button", { name: "NEW HOBBY" }).click();
    await page.getByPlaceholder("Hobby or side-project name...").fill(name);
    await page.locator("form select").first().selectOption(category);
    await page.locator("form").getByRole("button", { name: /ADD|CREATE|SAVE/ }).click();
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  }

  const card = (name: string) =>
    page.getByRole("heading", { name, exact: true }).locator("xpath=ancestor::div[contains(@class,'rounded-xl')][1]");

  // Check in, then undo
  const flame = card("Guitar").getByRole("button").filter({ hasText: /\dD$/ });
  await flame.click();
  await expect(flame).toHaveText("1D");
  await flame.click();
  await expect(flame).toHaveText("0D");
  await flame.click();
  await expect(flame).toHaveText("1D");

  // Add and tick a step
  await card("Running").getByPlaceholder("+ Add step...").fill("5K under 30 min");
  await card("Running").getByPlaceholder("+ Add step...").press("Enter");
  await expect(card("Running").getByText("5K under 30 min")).toBeVisible();
  await card("Running").getByText("5K under 30 min").click();
  await expect(card("Running").getByText("5K under 30 min")).toHaveClass(/line-through/);

  // Move to backlog and delete
  await card("Gym").locator("select").selectOption("backlog");
  await expect(card("Gym").locator("select")).toHaveValue("backlog");
  await card("Gym").getByRole("button", { name: "Delete hobby" }).click();
  await expect(page.getByRole("heading", { name: "Gym", exact: true })).toBeHidden();

  const hobbies = await (await page.request.get(`${BASE}/api/hobbies`, { headers: H })).json();
  const names = hobbies.map((h: { name: string }) => h.name);
  expect(names).toEqual(expect.arrayContaining(["Guitar", "Running"]));
  expect(names).not.toContain("Gym");
  await page.screenshot({ path: "screens/hobbies-crud.png" });

  expect(errors).toEqual([]);
});

test("music: sign-in is separate from Classroom and offers a paste fallback in the browser", async ({ page }) => {
  const errors = watchErrors(page);
  await openApp(page);
  await clickCard(page, "music");
  await page.getByRole("button", { name: "SIGN IN TO YOUTUBE MUSIC" }).click();
  const dialog = page.getByRole("dialog", { name: "Sign in to YouTube Music" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Cookie header").fill("PREF=hl=en; YSC=nothing");
  await dialog.getByRole("button", { name: "Sign in" }).click();
  await expect(dialog.getByText(/SAPISID/)).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  // No mini player anywhere, and nothing says "Limusic".
  await expect(page.getByTestId("yt-mini-player")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(/limusic/i);
  expect(errors).toEqual([]);
});

test("music: local playlists create, pin and delete", async ({ page }) => {
  const errors = watchErrors(page);
  await openApp(page);
  await clickCard(page, "music");
  const before = await (await page.request.get(`${BASE}/api/music/library?cached_only=true`, { headers: H })).json();
  const res = await page.request.post(`${BASE}/api/music/playlists`, { headers: H, data: { name: "E2E Mix" } });
  expect(res.ok()).toBe(true);
  const created = await res.json();
  const pin = await page.request.patch(`${BASE}/api/music/playlists/${created.id}`, { headers: H, data: { pinned: true } });
  expect((await pin.json()).pinned).toBe(true);
  const del = await page.request.delete(`${BASE}/api/music/playlists/${created.id}`, { headers: H });
  expect(del.ok()).toBe(true);
  const after = await (await page.request.get(`${BASE}/api/music/library?cached_only=true`, { headers: H })).json();
  expect(after.playlists.length).toBe(before.playlists.length);
  expect(errors).toEqual([]);
});

test("timetable: a weekly class shows up every week, and a weekly reminder comes back after it's ticked", async ({ page }) => {
  const errors = watchErrors(page);
  const today = todayKey();
  await openApp(page);
  const cal = page.getByRole("region", { name: "Calendar Workspace" }).or(page.getByLabel("Calendar Workspace"));

  await cal.getByRole("button", { name: "+ Add Event" }).click();
  await cal.getByPlaceholder("Event title (e.g. CS201 Quiz)").fill("Weekly Physics");
  await cal.getByLabel("Start time").fill("09:00");
  await cal.getByLabel("End time").fill("10:30");
  await cal.getByTestId("event-repeat-weekly").check();
  await cal.getByRole("button", { name: "Save" }).click();
  await expect(cal.getByText("Weekly Physics")).toBeVisible();
  await expect(cal.getByText("WEEKLY").first()).toBeVisible();

  // Week view, one week on: the class is there again at the same time.
  await cal.getByRole("button", { name: "week", exact: true }).click();
  await cal.getByRole("button", { name: "Next" }).click();
  await expect(cal.locator('[title="09:00 Weekly Physics"]')).toBeVisible();
  const d = new Date(`${today}T00:00:00`);
  d.setDate(d.getDate() + 14);
  const in2 = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const later = await (await page.request.get(`${BASE}/api/events?date=${in2}`, { headers: H })).json();
  expect(later.map((e: { title: string }) => e.title)).toContain("Weekly Physics");

  // A weekly reminder: ticking it off moves it to next week instead of crossing it out.
  await clickCard(page, "reminders");
  await page.getByPlaceholder("New reminder...").fill("Lab log");
  await page.getByTestId("reminder-repeat-weekly").check();
  await page.getByRole("button", { name: "ADD REMINDER" }).click();
  const row = page.getByText("Lab log").locator("xpath=ancestor::div[contains(@class,'group') or contains(@class,'rounded')][1]");
  await expect(row.getByText("WEEKLY")).toBeVisible();
  const rems = await (await page.request.get(`${BASE}/api/reminders`, { headers: H })).json();
  const lab = rems.find((r: { title: string }) => r.title === "Lab log");
  const done = await (await page.request.patch(`${BASE}/api/reminders/${lab.id}`, { headers: H, data: { completed: true } })).json();
  expect(done.completed).toBe(false);
  expect(done.date > today).toBe(true);

  const evs = await (await page.request.get(`${BASE}/api/events`, { headers: H })).json();
  const phys = evs.find((e: { title: string }) => e.title === "Weekly Physics");
  await page.request.delete(`${BASE}/api/events/${phys.id}`, { headers: H });
  await page.request.delete(`${BASE}/api/reminders/${lab.id}`, { headers: H });
  expect(errors).toEqual([]);
});
