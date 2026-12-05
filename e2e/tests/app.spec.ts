import { expect, Page, test } from "@playwright/test";
import { PORT, TOKEN } from "../playwright.config";

const BASE = `http://127.0.0.1:${PORT}`;

async function openApp(page: Page, { firstRun = false } = {}) {
  if (!firstRun) {
    // Skip the first-run accounts wizard; it has its own test.
    await page.addInitScript(() => window.localStorage.setItem("college-os.setup-dismissed", "1"));
  }
  // The browser has no desktop bridge, so hand the session token over in the URL hash.
  await page.goto(`/#token=${TOKEN}`);
  await expect(page.getByTestId("greeting")).toBeVisible();
  await expect(page.getByText(/active courses|Connect Google Classroom/).first()).toBeVisible();
}

// Overview cards gently float, so Playwright's "stable element" wait never settles: force the click.
const clickCard = (page: Page, id: string) => page.getByTestId(`nav-${id}`).evaluate((el) => (el as HTMLElement).click());

async function dismissSetupIfOpen(page: Page) {
  const wizard = page.getByTestId("setup-wizard");
  if (await wizard.isVisible().catch(() => false)) {
    await page.getByRole("button", { name: "Close setup" }).click();
    await expect(wizard).toBeHidden();
  }
}

const cssVar = (page: Page, name: string) =>
  page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);

test.describe("security", () => {
  test("API rejects requests without the session token", async ({ request }) => {
    expect((await request.get(`${BASE}/api/dashboard`)).status()).toBe(401);
    const ok = await request.get(`${BASE}/api/dashboard`, { headers: { "X-College-OS-Token": TOKEN } });
    expect(ok.status()).toBe(200);
  });

  test("API rejects foreign origins and rebinding hosts", async ({ request }) => {
    const evilOrigin = await request.post(`${BASE}/auth/logout`, {
      headers: { "X-College-OS-Token": TOKEN, Origin: "https://evil.example.com" },
    });
    expect(evilOrigin.status()).toBe(403);
    const evilHost = await request.get(`${BASE}/api/events`, {
      headers: { "X-College-OS-Token": TOKEN, Host: "attacker.example.com" },
    });
    expect(evilHost.status()).toBe(403);
  });

  test("the app page is served with a strict CSP", async ({ request }) => {
    const res = await request.get(`${BASE}/`);
    const csp = res.headers()["content-security-policy"];
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.headers()["x-frame-options"]).toBe("DENY");
  });

  test("without a token the UI shows the backend as offline, not data", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText(/BACKEND OFFLINE/)).toBeVisible();
    await expect(page.getByText(/401/)).toBeVisible();
  });
});

test.describe("first run and setup", () => {
  test("setup wizard opens on first run and validates the client file", async ({ page }) => {
    await openApp(page, { firstRun: true });
    const wizard = page.getByTestId("setup-wizard");
    await expect(wizard).toBeVisible();

    await wizard.getByLabel("OAuth client JSON").fill('{"web": {"client_id": "x"}}');
    await wizard.getByRole("button", { name: "SAVE CLIENT" }).click();
    await expect(wizard.getByRole("alert")).toContainText("Desktop app");

    const good = JSON.stringify({
      installed: {
        client_id: "1234567890-abc.apps.googleusercontent.com",
        client_secret: "GOCSPX-e2e",
        project_id: "akshat-college-os",
      },
    });
    await wizard.getByLabel("OAuth client JSON").fill(good);
    await wizard.getByRole("button", { name: "SAVE CLIENT" }).click();
    await expect(wizard.getByText("akshat-college-os")).toBeVisible();
    await expect(wizard.getByRole("button", { name: "Sign in with Google" }).first()).toBeEnabled();
    await page.screenshot({ path: "screens/setup-wizard.png" });

    await page.getByRole("button", { name: "Close setup" }).click();
    await page.reload();
    await expect(page.getByTestId("greeting")).toBeVisible();
    await expect(page.getByTestId("setup-wizard")).toBeHidden();
  });
});

test.describe("overview", () => {
  test("constellation graph renders with nodes and navigates", async ({ page }) => {
    await openApp(page);
    await dismissSetupIfOpen(page);
    await expect(page.getByTestId("overview-constellation")).toBeVisible();
    const canvas = page.getByTestId("constellation").locator("canvas");
    await expect(canvas).toHaveAttribute("aria-label", /Semester graph with \d+ items/);
    const label = await canvas.getAttribute("aria-label");
    expect(Number(label!.match(/with (\d+) items/)![1])).toBeGreaterThan(5);
    // Let the physics settle a little so the screenshot shows the floating layout.
    await page.waitForTimeout(1500);
    await page.screenshot({ path: "screens/overview-constellation.png" });

    // Keyboard path to the same destinations as clicking a hub node.
    await page.getByRole("button", { name: "Open hobbies" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "hobbies" })).toBeVisible();
  });

  test("hobby check-in updates the streak", async ({ page }) => {
    await openApp(page);
    await dismissSetupIfOpen(page);
    await clickCard(page, "hobbies");
    const before = await page.request.get(`${BASE}/api/hobbies`, { headers: { "X-College-OS-Token": TOKEN } });
    const hobby = (await before.json()).find((h: { status: string }) => h.status === "active");
    const res = await page.request.post(`${BASE}/api/hobbies/${hobby.id}/checkin`, {
      headers: { "X-College-OS-Token": TOKEN },
    });
    const after = await res.json();
    expect(after.completed_today).toBe(!hobby.completed_today);
    expect(Math.abs(after.streak - hobby.streak)).toBeGreaterThanOrEqual(1);
    await page.screenshot({ path: "screens/hobbies.png" });
  });
});

test.describe("personalisation", () => {
  test("settings panel changes theme, name, layout and persists", async ({ page }) => {
    await openApp(page);
    await dismissSetupIfOpen(page);
    await page.keyboard.press("Control+,");
    const panel = page.getByTestId("settings-panel");
    await expect(panel).toBeVisible();

    await panel.getByRole("radio", { name: /Nothing Red/ }).click();
    await expect.poll(() => cssVar(page, "--cos-accent")).toBe("#d71921");

    await panel.getByPlaceholder("Search settings").fill("name");
    await panel.locator('[data-setting="overview.greetingName"] input').fill("Akshat");
    await panel.getByPlaceholder("Search settings").fill("layout");
    await panel.locator('[data-setting="overview.layout"]').getByRole("radio", { name: "Classic" }).click();
    await page.screenshot({ path: "screens/settings.png" });
    await page.keyboard.press("Escape");

    await expect(page.getByTestId("greeting")).toContainText("Akshat");
    await expect(page.getByTestId("overview-classic")).toBeVisible();

    await page.reload();
    await expect(page.getByTestId("greeting")).toContainText("Akshat");
    await expect.poll(() => cssVar(page, "--cos-accent")).toBe("#d71921");
    await expect(page.getByTestId("overview-classic")).toBeVisible();
  });

  test("settings JSON editor validates and applies", async ({ page }) => {
    await openApp(page);
    await dismissSetupIfOpen(page);
    await page.getByRole("button", { name: "Settings" }).click();
    const panel = page.getByTestId("settings-panel");
    await panel.getByRole("button", { name: /JSON/ }).click();
    const editor = panel.getByLabel("Settings JSON");

    await editor.fill('{"workbench.colorTheme": "not-a-theme"}');
    await panel.getByRole("button", { name: "SAVE JSON" }).click();
    await expect(panel.getByText('Invalid value for "workbench.colorTheme"')).toBeVisible();

    await editor.fill('{"workbench.colorTheme": "nothing-white", "workbench.accentColor": "#22c55e", "overview.layout": "constellation"}');
    await panel.getByRole("button", { name: "SAVE JSON" }).click();
    await expect.poll(() => cssVar(page, "--cos-bg")).toBe("#f2f2ef");
    await expect.poll(() => cssVar(page, "--cos-accent")).toBe("#22c55e");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(800);
    await page.screenshot({ path: "screens/theme-nothing-white.png" });
  });

  test("command palette previews themes live and Escape reverts", async ({ page }) => {
    await openApp(page);
    await dismissSetupIfOpen(page);
    const original = await cssVar(page, "--cos-bg");
    await page.keyboard.press("Control+k");
    await page.getByRole("textbox", { name: "Command" }).fill("color theme");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("textbox", { name: "Command" })).toHaveAttribute("placeholder", /Select Color Theme/);
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => cssVar(page, "--cos-bg")).not.toBe(original);
    await page.keyboard.press("Escape");
    await expect.poll(() => cssVar(page, "--cos-bg")).toBe(original);
  });
});

test.describe("music", () => {
  test("lyrics preview shows upcoming lines; the player stays hidden unless video mode is on", async ({ page }) => {
    // Deterministic music data (no live YouTube calls in tests).
    await page.route("**/api/music/home**", (route) =>
      route.fulfill({
        json: {
          offline: false,
          chips: [],
          shelves: [
            {
              title: "Test Shelf",
              items: [
                {
                  kind: "song",
                  video_id: "abcdefghijk",
                  browse_id: null,
                  playlist_id: null,
                  title: "Test Song",
                  artist: "Test Artist",
                  album: "",
                  duration: "3:00",
                  thumbnail: "",
                  subtitle: "Test Artist",
                },
              ],
            },
          ],
        },
      })
    );
    await page.route("**/api/music/lyrics**", (route) =>
      route.fulfill({
        json: {
          source: "lrclib",
          plain: "",
          synced: [
            { time_ms: 1000, text: "First line of the song" },
            { time_ms: 4000, text: "Second line rolls in" },
            { time_ms: 8000, text: "Third line after that" },
            { time_ms: 12000, text: "Fourth line stays hidden" },
          ],
        },
      })
    );
    await page.route("https://www.youtube.com/iframe_api", (route) => route.abort());

    await openApp(page);
    await dismissSetupIfOpen(page);
    await clickCard(page, "music");
    await page.getByText("Test Song").first().click();

    const preview = page.getByTestId("lyrics-preview");
    await expect(preview).toBeVisible();
    await expect(preview.getByText("First line of the song")).toBeVisible();
    await expect(preview.getByText("Third line after that")).toBeVisible();
    await expect(preview.getByText("Fourth line stays hidden")).toHaveCount(0);

    // No mini player: the YouTube player is invisible while listening, but keeps at least the
    // 200x200 size YouTube needs to play.
    const host = page.getByTestId("yt-player-host");
    await expect(host).toHaveClass(/opacity-0/);
    const hidden = (await host.boundingBox())!;
    expect(hidden.width).toBeGreaterThanOrEqual(200);
    expect(hidden.height).toBeGreaterThanOrEqual(200);
    await page.screenshot({ path: "screens/music-lyrics.png" });

    // Video mode shows the same player inside the deck, in place of the disc.
    await page.getByRole("button", { name: /YT VIDEO/ }).click();
    const slot = page.getByTestId("video-slot");
    await expect(slot).toBeVisible();
    await expect(host).not.toHaveClass(/opacity-0/);
    const [hb, sb] = [await host.boundingBox(), await slot.boundingBox()];
    expect(Math.abs(hb!.x - sb!.x)).toBeLessThan(2);
    expect(Math.abs(hb!.width - sb!.width)).toBeLessThan(2);
  });
});
