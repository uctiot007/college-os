import { _electron as electron, expect, test } from "@playwright/test";
import fs from "fs";
import os from "os";
import path from "path";

const desktopDir = path.resolve(__dirname, "..", "..", "desktop");

test("desktop app boots securely, talks to its backend and runs Shield", async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "college-os-electron-"));
  const args = [desktopDir, `--user-data-dir=${userData}`];
  if (process.getuid && process.getuid() === 0) args.unshift("--no-sandbox"); // root in containers
  const app = await electron.launch({
    args,
    env: { ...process.env, COLLEGE_OS_DEMO_DATA: "1" },
    executablePath: require(path.join(desktopDir, "node_modules", "electron")),
  });

  const win = await app.firstWindow();
  await win.addInitScript(() => window.localStorage.setItem("college-os.setup-dismissed", "1"));
  await expect(win.getByTestId("greeting")).toBeVisible({ timeout: 45_000 });
  // The per-launch token came through the preload bridge, so real data loads (no 401 banner).
  await expect(win.getByText(/BACKEND OFFLINE/)).toHaveCount(0);
  await expect(win.getByTestId("nav-hobbies")).toContainText("3 ACTIVE");

  // Renderer is isolated: only the small bridge, no Node.
  const isolation = await win.evaluate(() => ({
    bridge: typeof window.collegeOSDesktop?.getApiToken,
    require: typeof (window as unknown as { require?: unknown }).require,
    process: typeof (window as unknown as { process?: unknown }).process,
  }));
  expect(isolation).toEqual({ bridge: "function", require: "undefined", process: "undefined" });

  // Full Classroom: a native sandboxed view in its own partition, laid over the slot, and
  // hidden while a dialog (here the focus panel) is open.
  // Fresh profile: the first-run accounts wizard is open; close it.
  const closeSetup = win.getByRole("button", { name: "Close setup" });
  if (await closeSetup.isVisible().catch(() => false)) await closeSetup.click();
  await win.getByTestId("nav-coursework").focus(); // focus pauses the moving card rail
  await win.keyboard.press("Enter");
  await win.getByRole("tab", { name: "Full Classroom" }).click();
  const slot = win.getByTestId("classroom-slot");
  await expect(slot).toBeVisible();
  const viewInfo = () =>
    app.evaluate(({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().startsWith("http://127.0.0.1"));
      const views = (w?.contentView.children ?? []).filter((v) => "webContents" in v);
      return views.map((v) => {
        const wc = (v as unknown as { webContents: Electron.WebContents }).webContents;
        return { bounds: v.getBounds(), visible: v.getVisible(), url: wc.getURL(), partition: wc.session.storagePath || "" };
      });
    });
  await expect.poll(async () => (await viewInfo()).some((v) => v.visible), { timeout: 10_000 }).toBe(true);
  const [cv] = (await viewInfo()).filter((v) => /college-os-classroom/.test(v.partition));
  const sb = (await slot.boundingBox())!;
  console.log("Classroom view:", JSON.stringify(cv), "slot:", JSON.stringify(sb));
  expect(Math.abs(cv.bounds.x - sb.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(cv.bounds.width - sb.width)).toBeLessThanOrEqual(1);
  await win.getByTestId("focus-button").click();
  await expect.poll(async () => (await viewInfo()).some((v) => v.visible), { timeout: 5_000 }).toBe(false);
  await win.getByRole("button", { name: "Close focus session" }).click();
  await expect.poll(async () => (await viewInfo()).some((v) => v.visible), { timeout: 5_000 }).toBe(true);
  // Leaving the page hides it.
  await win.getByRole("button", { name: "OVERVIEW" }).click();
  await expect.poll(async () => (await viewInfo()).some((v) => v.visible), { timeout: 5_000 }).toBe(false);

  // The app window cannot navigate away or open popups.
  const before = win.url();
  await win.evaluate(() => {
    window.location.href = "https://example.com/";
  });
  await win.waitForTimeout(800);
  expect(win.url()).toBe(before);
  expect(await win.evaluate(() => window.open("https://example.com/") === null)).toBe(true);

  // Permissions such as camera/geolocation are denied.
  const geo = await win.evaluate(
    () =>
      new Promise<string>((resolve) =>
        navigator.geolocation.getCurrentPosition(
          () => resolve("granted"),
          () => resolve("denied"),
          { timeout: 3000 }
        )
      )
  );
  expect(geo).toBe("denied");

  // Shield is on by default and blocks a known ad host at the network layer.
  await expect
    .poll(async () => (await win.evaluate(() => window.collegeOSDesktop!.shield!.status())).mode, { timeout: 30_000 })
    .not.toBe("off");
  const blocked = await app.evaluate(async ({ session }) => {
    try {
      await session.defaultSession.fetch("https://securepubads.g.doubleclick.net/tag/js/gpt.js");
      return "loaded";
    } catch (e) {
      return `blocked: ${(e as Error).message}`;
    }
  });
  const status = await win.evaluate(() => window.collegeOSDesktop!.shield!.status());
  console.log("Shield:", JSON.stringify(status), "| ad request:", blocked);
  expect(blocked).toMatch(/^blocked/);

  // Turning Shield off from the bridge works.
  const off = await win.evaluate(() => window.collegeOSDesktop!.shield!.setEnabled(false));
  expect(off.enabled).toBe(false);

  await win.screenshot({ path: "screens/desktop-app.png" });

  // YouTube Music sign-in opens its own Google window in a separate partition; closing it cancels.
  const pending = win.evaluate(() => window.collegeOSDesktop!.ytMusic!.signIn());
  const login = await app.waitForEvent("window", { timeout: 15_000 });
  await expect.poll(() => login.url(), { timeout: 15_000 }).toMatch(/accounts\.google\.com|music\.youtube\.com|^about:blank|^chrome-error/);
  const partition = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().map((w) => w.webContents.session.storagePath || "default")
  );
  console.log("YT Music login URL:", login.url(), "| sessions:", JSON.stringify(partition));
  expect(partition.some((p) => /college-os-ytmusic/.test(p))).toBe(true);
  await login.close();
  expect(await pending).toMatchObject({ ok: false, cancelled: true });

  await app.close();
});
