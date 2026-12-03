import { _electron as electron, expect, test } from "@playwright/test";
import fs from "fs";
import os from "os";
import path from "path";

const desktopDir = path.resolve(__dirname, "..", "..", "desktop");

test("desktop app boots securely, talks to its backend and runs Shield", async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "college-os-electron-"));
  const args = [desktopDir, `--user-data-dir=${userData}`];
  if (process.getuid && process.getuid() === 0) args.unshift("--no-sandbox"); // root in containers
  const t0 = Date.now();
  const step = (name: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${name}`);
  const app = await electron.launch({
    args,
    env: { ...process.env, COLLEGE_OS_DEMO_DATA: "1", COLLEGE_OS_CLASSROOM_DRYRUN: "1", COLLEGE_OS_EXTERNAL_DRYRUN: "1" },
    executablePath: require(path.join(desktopDir, "node_modules", "electron")),
  });

  step("window");
  const win = await app.firstWindow();
  await win.addInitScript(() => window.localStorage.setItem("college-os.setup-dismissed", "1"));
  await expect(win.getByTestId("greeting")).toBeVisible({ timeout: 45_000 });
  step("greeting visible");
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

  step("isolation checked");
  // Full Classroom opens in the user's own browser (dry run here: no browser is launched).
  const plan = await win.evaluate(() => window.collegeOSDesktop!.classroom!.open("https://classroom.google.com/c/1"));
  expect(plan.url).toBe("https://classroom.google.com/c/1");
  expect(["app", "browser"]).toContain(plan.mode);
  const unsafe = await win.evaluate(() => window.collegeOSDesktop!.classroom!.open("https://evil.example/"));
  expect(unsafe.url).toBe("https://classroom.google.com/");
  // No embedded Google views or extra windows.
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);

  step("classroom checked");
  // The app window cannot navigate away or open popups.
  const before = win.url();
  await win.evaluate(() => {
    window.location.href = "https://example.com/";
  });
  await win.waitForTimeout(800);
  expect(win.url()).toBe(before);
  expect(await win.evaluate(() => window.open("https://example.com/") === null)).toBe(true);
  // Both were handed to the user's browser instead (recorded only, in tests).
  const handedOff = await app.evaluate(() => (global as unknown as { __collegeOsExternalOpened: string[] }).__collegeOsExternalOpened);
  expect(handedOff).toEqual(["https://example.com/", "https://example.com/"]);

  step("navigation checked");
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

  step("permissions checked");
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

  step("shield blocking checked");
  // Turning Shield off from the bridge works.
  const off = await win.evaluate(() => window.collegeOSDesktop!.shield!.setEnabled(false));
  expect(off.enabled).toBe(false);

  step("shield off");
  await win.screenshot({ path: "screens/desktop-app.png" });

  step("screenshot taken");
  // Quitting must finish promptly. If it doesn't, show which processes are still alive.
  const proc = app.process();
  const closed = await Promise.race([
    app.close().then(() => true),
    new Promise<boolean>((r) => setTimeout(() => r(false), 15_000)),
  ]);
  step(closed ? "closed" : "still running after 15s");
  if (!closed) {
    console.log(require("child_process").execSync("ps -eo pid,ppid,stat,etime,args | grep -Ei 'electron|python|desktop_entry|college' | grep -v grep || true").toString());
    proc.kill("SIGKILL");
  }
  expect(closed).toBe(true);
});
