import { expect, Page, test } from "@playwright/test";
import { TOKEN } from "../playwright.config";

async function openApp(page: Page) {
  await page.addInitScript(() => window.localStorage.setItem("college-os.setup-dismissed", "1"));
  await page.goto(`/#token=${TOKEN}`);
  await expect(page.getByTestId("greeting")).toBeVisible();
}

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

test("constellation: the cursor works as a lens and relaxes when it leaves", async ({ page }) => {
  const errors = watchErrors(page);
  await openApp(page);
  const wrap = page.getByTestId("constellation");
  const box = (await wrap.boundingBox())!;
  await expect(wrap).toHaveAttribute("data-lens", "0");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2 + 30, box.y + box.height / 2 + 10, { steps: 5 });
  await expect(wrap).toHaveAttribute("data-lens", "1");
  await page.screenshot({ path: "screens/constellation-lens.png" });
  await page.mouse.move(box.x - 40, box.y - 40);
  await expect(wrap).toHaveAttribute("data-lens", "0");
  expect(errors).toEqual([]);
});

test("nav cards loop endlessly, scroll by wheel/touchpad/drag both ways, and exist once for assistive tech", async ({ page }) => {
  const errors = watchErrors(page);
  await openApp(page);
  for (const id of ["coursework", "hobbies", "reminders", "music"]) {
    await expect(page.getByTestId(`nav-${id}`)).toHaveCount(1);
  }
  const rail = page.getByTestId("nav-rail");
  const track = rail.locator(".cos-marquee-track");
  const off = async () => Number(await track.getAttribute("data-offset"));
  const copyWidth = await rail.locator(".cos-marquee-track > div").first().evaluate((el) => (el as HTMLElement).offsetWidth);

  // Drifts on its own while the pointer is elsewhere.
  await page.mouse.move(10, 10);
  const a = await off();
  await page.waitForTimeout(700);
  expect(await off()).not.toBe(a);

  // Hover pauses the drift.
  const box = (await rail.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(150);
  const b = await off();
  await page.waitForTimeout(500);
  expect(Math.abs((await off()) - b)).toBeLessThan(0.5);

  // Touchpad (horizontal) and mouse wheel (vertical) both scroll it, and the page does not scroll.
  await page.mouse.wheel(120, 0);
  await page.waitForTimeout(100);
  const c = await off();
  expect((c - b + copyWidth) % copyWidth).toBeCloseTo(120, 0);
  await page.mouse.wheel(0, 200);
  await page.waitForTimeout(100);
  expect(((await off()) - c + copyWidth) % copyWidth).toBeCloseTo(200, 0);

  // Backwards past the start wraps around instead of stopping.
  for (let i = 0; i < 12; i++) await page.mouse.wheel(-300, 0);
  await page.waitForTimeout(100);
  const d = await off();
  expect(d).toBeGreaterThanOrEqual(0);
  expect(d).toBeLessThan(copyWidth);

  // Dragging scrolls too, and doesn't open a card.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 150, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId("greeting")).toBeVisible(); // still on the overview

  // The duplicate copy is hidden from keyboard and screen readers.
  await expect(rail.locator(".cos-marquee-track > div").nth(1)).toHaveAttribute("aria-hidden", "true");
  await page.screenshot({ path: "screens/nav-rail.png" });
  expect(errors).toEqual([]);
});

test("focus session: stopwatch, custom pomodoro with phase change, meditation timer", async ({ page }) => {
  const errors = watchErrors(page);
  await page.clock.install();
  await openApp(page);
  await page.getByTestId("focus-button").click();
  const panel = page.getByTestId("focus-panel");
  await expect(panel).toBeVisible();

  // Stopwatch
  await panel.getByRole("tab", { name: "Stopwatch" }).click();
  await panel.getByRole("button", { name: "Start" }).click();
  await page.clock.runFor(3200);
  await expect(panel.getByTestId("stopwatch-time")).toHaveText(/00:03\.\d/);
  await panel.getByRole("button", { name: "Lap" }).click();
  await expect(panel.getByText("LAP 1")).toBeVisible();
  await panel.getByRole("button", { name: "Pause" }).click();
  await panel.getByRole("button", { name: "Reset stopwatch" }).click();
  await expect(panel.getByTestId("stopwatch-time")).toHaveText("00:00.0");

  // Pomodoro: 1 minute focus, 2 minute short break
  await panel.getByRole("tab", { name: "Pomodoro" }).click();
  await panel.getByRole("button", { name: "Customise" }).click();
  await panel.getByLabel("Focus (min)").fill("1");
  await panel.getByLabel("Short break (min)").fill("2");
  await expect(panel.getByTestId("pomodoro-time")).toHaveText("01:00");
  await panel.getByRole("button", { name: "Start" }).click();
  await page.clock.runFor(10_000);
  await expect(panel.getByTestId("pomodoro-time")).toHaveText("00:50");
  // Header shows the live countdown even with the panel closed.
  await panel.getByRole("button", { name: "Close focus session" }).click();
  await expect(page.getByTestId("focus-live")).toHaveText("00:50");
  await page.clock.runFor(51_000);
  await page.getByTestId("focus-button").click();
  await expect(panel.getByText("Short break", { exact: true })).toBeVisible();
  await expect(panel.getByText("Focus block done. Take a break.")).toBeVisible();
  await expect(panel.getByTestId("pomodoro-time")).toHaveText("02:00");
  await expect(panel.getByText("1 focus blocks done")).toBeVisible();

  // Meditation
  await panel.getByRole("tab", { name: "Meditate" }).click();
  await panel.getByRole("button", { name: "3 MIN" }).click();
  await expect(panel.getByTestId("meditation-time")).toHaveText("03:00");
  await panel.getByRole("button", { name: "Begin" }).click();
  await expect(panel.getByText(/Breathe (in|out)/)).toBeVisible();
  await page.clock.runFor(181_000);
  await expect(panel.getByText("Complete", { exact: true })).toBeVisible();
  await expect(panel.getByText("Meditation complete.")).toBeVisible();
  await page.screenshot({ path: "screens/focus-session.png" });

  // Settings survive a reload.
  await page.reload();
  await expect(page.getByTestId("greeting")).toBeVisible();
  await page.getByTestId("focus-button").click();
  await panel.getByRole("tab", { name: "Pomodoro" }).click();
  await panel.getByRole("button", { name: "Customise" }).click();
  await expect(panel.getByLabel("Focus (min)")).toHaveValue("1");

  // No audio elements anywhere.
  expect(await page.locator("audio").count()).toBe(0);
  expect(errors).toEqual([]);
});

test("coursework: Full Classroom tab opens the real site in the browser", async ({ page, context }) => {
  await openApp(page);
  await page.getByTestId("nav-coursework").click({ force: true });
  await page.getByRole("tab", { name: "Full Classroom" }).click();
  const launcher = page.getByTestId("classroom-launcher");
  await expect(launcher).toBeVisible();
  await context.route("https://classroom.google.com/**", (route) => route.fulfill({ body: "classroom" }));
  const [popup] = await Promise.all([
    context.waitForEvent("page"),
    launcher.getByRole("button", { name: /Open Google Classroom/ }).click(),
  ]);
  expect(popup.url()).toBe("https://classroom.google.com/");
  await page.getByRole("tab", { name: "Deadlines" }).click();
  await expect(launcher).toBeHidden();
});

test("music sign-in dialog links to music.youtube.com for the browser sign-in", async ({ page }) => {
  await openApp(page);
  await page.getByTestId("nav-music").click({ force: true });
  await page.getByRole("button", { name: "SIGN IN TO YOUTUBE MUSIC" }).click();
  const dialog = page.getByRole("dialog", { name: "Sign in to YouTube Music" });
  await expect(dialog.getByRole("link", { name: "Open music.youtube.com" })).toHaveAttribute("href", "https://music.youtube.com/");
});
