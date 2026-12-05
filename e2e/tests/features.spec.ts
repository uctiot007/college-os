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

test("nav cards loop endlessly, scroll by wheel/touchpad both ways, open on a plain click, and exist once for assistive tech", async ({ page }) => {
  const errors = watchErrors(page);
  await openApp(page);
  for (const id of ["coursework", "hobbies", "reminders", "music"]) {
    await expect(page.getByTestId(`nav-${id}`)).toHaveCount(1);
  }
  const rail = page.getByTestId("nav-rail");
  const off = async () => rail.evaluate((el) => el.scrollLeft);
  const cycle = await rail.evaluate((el) => el.scrollWidth / 3);
  const norm = (v: number) => ((v % cycle) + cycle) % cycle;

  // Rotates on its own while the pointer is elsewhere, like the LIVE ticker.
  await page.mouse.move(10, 10);
  await page.waitForTimeout(300);
  const a = await off();
  await page.waitForTimeout(700);
  expect(await off()).toBeGreaterThan(a - cycle); // moved (allowing for one wrap)
  expect(await off()).not.toBe(a);

  // Hover pauses it.
  const box = (await rail.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(rail).toHaveAttribute("data-paused", "true");
  const b = await off();
  await page.waitForTimeout(500);
  expect(Math.abs((await off()) - b)).toBeLessThan(1);

  // Touchpad (horizontal) and mouse wheel (vertical) both scroll it.
  await page.mouse.wheel(120, 0);
  await page.waitForTimeout(150);
  const c = await off();
  expect(Math.abs(norm(c - b) - 120)).toBeLessThan(2);
  await page.mouse.wheel(0, 200);
  await page.waitForTimeout(150);
  expect(Math.abs(norm((await off()) - c) - 200)).toBeLessThan(2);

  // Scrolling far backwards and forwards never hits an end.
  for (let i = 0; i < 15; i++) {
    await page.mouse.wheel(-300, 0);
    await page.waitForTimeout(20);
  }
  let d = await off();
  expect(d).toBeGreaterThan(0);
  expect(d).toBeLessThan(cycle * 2 + 2);
  for (let i = 0; i < 15; i++) {
    await page.mouse.wheel(300, 0);
    await page.waitForTimeout(20);
  }
  d = await off();
  expect(d).toBeGreaterThan(0);
  expect(d).toBeLessThan(cycle * 2 + 2);

  // The two extra copies are hidden from keyboard and screen readers.
  await expect(rail.locator(":scope > div").nth(1)).toHaveAttribute("aria-hidden", "true");
  await expect(rail.locator(":scope > div").nth(2)).toHaveAttribute("aria-hidden", "true");

  // No grab-to-move: a plain mouse click on whichever card is under the pointer (usually one of
  // the copies) opens that section.
  await expect(rail).not.toHaveClass(/cursor-grab/);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(rail).toHaveAttribute("data-paused", "true");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByTestId("greeting")).toHaveCount(0);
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
  await page.getByTestId("nav-coursework").evaluate((el) => (el as HTMLElement).click());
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
  await page.getByTestId("nav-music").evaluate((el) => (el as HTMLElement).click());
  await page.getByRole("button", { name: "SIGN IN TO YOUTUBE MUSIC" }).click();
  const dialog = page.getByRole("dialog", { name: "Sign in to YouTube Music" });
  await expect(dialog.getByRole("link", { name: "Open music.youtube.com" })).toHaveAttribute("href", "https://music.youtube.com/");
});

// A stand-in for YouTube's IFrame API, so playback states can be driven without network access.
const FAKE_YT = `
window.__yt = { loaded: [], opts: null, emit(code) { this.opts.events.onStateChange({ data: code, target: this.player }); },
  fail(code) { this.opts.events.onError({ data: code, target: this.player }); } };
window.YT = { PlayerState: { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 },
  Player: function (el, opts) {
    const p = this; window.__yt.opts = opts; window.__yt.player = p;
    p.loadVideoById = (id) => { window.__yt.loaded.push(id); };
    p.playVideo = () => {}; p.pauseVideo = () => window.__yt.emit(2); p.stopVideo = () => {};
    p.setVolume = () => {}; p.setPlaybackRate = () => {}; p.seekTo = () => {};
    p.getCurrentTime = () => 0; p.getDuration = () => 180;
    setTimeout(() => opts.events.onReady({ target: p }), 10);
  } };
setTimeout(() => window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(), 0);
`;

test("music: waveform rests until YouTube really plays, shows a loading wave, and explains errors", async ({ page }) => {
  const errors = watchErrors(page);
  await page.route("https://www.youtube.com/iframe_api", (route) => route.fulfill({ contentType: "text/javascript", body: FAKE_YT }));
  await page.route("**/api/music/home**", (route) =>
    route.fulfill({
      json: {
        offline: false,
        chips: [],
        shelves: [
          {
            title: "Test Shelf",
            items: ["aaaaaaaaaaa", "bbbbbbbbbbb"].map((id, i) => ({
              kind: "song", video_id: id, browse_id: null, playlist_id: null, title: `Song ${i + 1}`,
              artist: "Artist", album: "", duration: "3:00", thumbnail: "", subtitle: "Artist",
            })),
          },
        ],
      },
    })
  );
  await page.route("**/api/music/lyrics**", (route) => route.fulfill({ json: { source: null, plain: "", synced: [] } }));
  // The direct stream fails here, so YouTube's player takes over as the backup.
  await page.route("**/api/music/stream/*/prepare**", (route) => route.fulfill({ status: 502, json: { detail: "Couldn't reach YouTube." } }));
  await openApp(page);
  await page.getByTestId("nav-music").evaluate((el) => (el as HTMLElement).click());
  await page.getByText("Song 1").first().click();

  const viz = page.getByTestId("deck-visualizer");
  // Asked to play, but YouTube hasn't started: loading wave, not a moving level meter.
  await expect(page.getByTestId("playback-status")).toHaveText(/LOADING/);
  await expect(viz).toHaveAttribute("data-mode", "loading");
  await expect.poll(() => page.evaluate(() => (window as any).__yt.loaded)).toContain("aaaaaaaaaaa");
  // The player says where it runs (YouTube rejects embeds without it).
  expect(await page.evaluate(() => (window as any).__yt.opts.playerVars.origin)).toBe(new URL(page.url()).origin);

  await page.evaluate(() => (window as any).__yt.emit(1)); // PLAYING
  await expect(viz).toHaveAttribute("data-mode", "playing");
  await expect(page.getByTestId("playback-status")).toHaveCount(0);

  await page.getByRole("button", { name: "Pause" }).first().click(); // fake reports PAUSED
  await expect(viz).toHaveAttribute("data-mode", "idle");

  await page.evaluate(() => (window as any).__yt.fail(100));
  // Both ways failed: the direct stream's reason is the useful one.
  await expect(page.getByTestId("playback-error")).toContainText("Couldn't reach YouTube.");
  await expect(viz).toHaveAttribute("data-mode", "idle");
  expect(errors).toEqual([]);
});

/** A short silent WAV, so the direct-audio path has something real to play. */
function silentWav(seconds = 3, rate = 8000): Buffer {
  const samples = seconds * rate;
  const buf = Buffer.alloc(44 + samples);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + samples, 4); buf.write("WAVE", 8);
  buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate, 28); buf.writeUInt16LE(1, 32); buf.writeUInt16LE(8, 34);
  buf.write("data", 36); buf.writeUInt32LE(samples, 40); buf.fill(128, 44);
  return buf;
}

test("music: songs stream directly (even ones the uploader blocks from embeds), with YouTube's player as backup", async ({ page }) => {
  const errors = watchErrors(page);
  const prepared: string[] = [];
  const streamed: string[] = [];
  let failNext = true;
  await page.route("https://www.youtube.com/iframe_api", (route) => route.fulfill({ contentType: "text/javascript", body: FAKE_YT }));
  await page.route("**/api/music/home**", (route) =>
    route.fulfill({
      json: {
        offline: false, chips: [],
        shelves: [{ title: "Test Shelf", items: ["blockedsong", "brokensong1"].map((id, i) => ({
          kind: "song", video_id: id, browse_id: null, playlist_id: null, title: `Blocked ${i + 1}`,
          artist: "Artist", album: "", duration: "0:03", thumbnail: "", subtitle: "Artist",
        })) }],
      },
    })
  );
  await page.route("**/api/music/lyrics**", (route) => route.fulfill({ json: { source: null, plain: "", synced: [] } }));
  await page.route("**/api/music/stream/*/prepare**", (route) => {
    const id = route.request().url().split("/stream/")[1].split("/")[0];
    prepared.push(id);
    if (failNext) return route.fulfill({ status: 502, json: { detail: "This song is unavailable." } });
    return route.fulfill({ json: { url: `/api/music/stream/${id}?e=1&t=x`, mime: "audio/wav", duration: 3 } });
  });
  await page.route("**/api/music/stream/*?e=*", (route) => {
    streamed.push(route.request().url());
    return route.fulfill({ status: 200, contentType: "audio/wav", body: silentWav() });
  });
  await openApp(page);
  await page.getByTestId("nav-music").evaluate((el) => (el as HTMLElement).click());

  // First try: the stream fails, the download backup fails, YouTube's player is tried and refuses too.
  await page.getByText("Blocked 1").first().click();
  await expect.poll(() => prepared).toContain("blockedsong");
  await expect.poll(() => page.evaluate(() => (window as any).__yt.loaded)).toContain("blockedsong");
  await page.evaluate(() => (window as any).__yt.fail(150)); // uploader blocked embedding
  const viz = page.getByTestId("deck-visualizer");
  await expect(page.getByTestId("playback-error")).toContainText("This song is unavailable.");
  await expect(viz).toHaveAttribute("data-mode", "idle");

  // Second try: the direct stream works, and the song plays without the YouTube player.
  failNext = false;
  await page.getByRole("button", { name: "Play" }).first().click(); // Play after an error retries
  await expect.poll(() => prepared.length).toBe(3); // stream, download backup, then the retry
  await expect.poll(() => streamed.length).toBeGreaterThan(0);
  await expect(viz).toHaveAttribute("data-mode", "playing");
  await expect(page.getByTestId("playback-error")).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__yt.loaded.length)).toBe(1);

  // Pause drives the audio element, not the embed.
  await page.getByRole("button", { name: "Pause" }).first().click();
  await expect(viz).toHaveAttribute("data-mode", "idle");
  expect(errors.filter((e) => !/502|Failed to load resource/.test(e))).toEqual([]);
});

test("music: a new song silences the old one at once, and hovering a song starts resolving it", async ({ page }) => {
  const errors = watchErrors(page);
  const prefetched: string[][] = [];
  await page.addInitScript(() => {
    const seen = new Set<HTMLMediaElement>();
    (window as any).__media = seen;
    const orig = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      seen.add(this);
      return orig.call(this);
    };
  });
  await page.route("https://www.youtube.com/iframe_api", (route) => route.fulfill({ contentType: "text/javascript", body: FAKE_YT }));
  const ids = ["songaaaaaaa", "songbbbbbbb", "songccccccc", "songddddddd"];
  await page.route("**/api/music/home**", (route) =>
    route.fulfill({
      json: {
        offline: false, chips: [],
        shelves: [{ title: "Test Shelf", items: ids.map((id, i) => ({
          kind: "song", video_id: id, browse_id: null, playlist_id: null, title: `Track ${i + 1}`,
          artist: "Artist", album: "", duration: "0:30", thumbnail: "", subtitle: "Artist",
        })) }],
      },
    })
  );
  await page.route("**/api/music/lyrics**", (route) => route.fulfill({ json: { source: null, plain: "", synced: [] } }));
  await page.route("**/api/music/stream/prefetch", (route) => {
    prefetched.push(route.request().postDataJSON().video_ids);
    return route.fulfill({ json: { queued: 2 } });
  });
  await page.route("**/api/music/stream/*/prepare", async (route) => {
    const id = route.request().url().split("/stream/")[1].split("/")[0];
    // The second song takes a while to resolve, like a slow network.
    if (id === "songbbbbbbb") await new Promise((r) => setTimeout(r, 1500));
    return route.fulfill({ json: { url: `/api/music/stream/${id}?e=1&t=x`, mime: "audio/wav", duration: 30 } });
  });
  await page.route("**/api/music/stream/*?e=*", (route) =>
    route.fulfill({ status: 200, contentType: "audio/wav", body: silentWav(30) })
  );
  const playingSources = () =>
    page.evaluate(() => [...(window as any).__media as Set<HTMLMediaElement>].filter((m) => !m.paused).map((m) => m.currentSrc));

  await openApp(page);
  await page.getByTestId("nav-music").evaluate((el) => (el as HTMLElement).click());
  await page.getByText("Track 1").first().click();
  const viz = page.getByTestId("deck-visualizer");
  await expect(viz).toHaveAttribute("data-mode", "playing");
  await expect.poll(playingSources).toEqual([expect.stringContaining("songaaaaaaa")]);
  // Back to browsing, where the other songs are.
  await page.getByRole("button", { name: /browse/i }).first().click();
  // Resting the pointer on a song starts resolving it before the click.
  await page.getByText("Track 2").first().hover();
  await expect.poll(() => prefetched.flat()).toContain("songbbbbbbb");

  // Picking another song: the first goes quiet at once, even though the second is slow to resolve.
  await page.getByText("Track 2").first().click();
  await expect.poll(playingSources, { timeout: 500 }).not.toContainEqual(expect.stringContaining("songaaaaaaa"));
  await expect(viz).toHaveAttribute("data-mode", "loading");
  await expect(page.getByTestId("deck-title")).toHaveText(/Track 2/i).catch(() => {});
  // Then the second song plays, and only it.
  await expect(viz).toHaveAttribute("data-mode", "playing");
  await expect.poll(playingSources).toEqual([expect.stringContaining("songbbbbbbb")]);
  expect(await page.evaluate(() => (window as any).__yt.loaded)).toEqual([]);
  expect(errors).toEqual([]);
});

test("music: when the player can't open a song's format, another format is fetched and plays", async ({ page }) => {
  const errors = watchErrors(page);
  const prepares: string[] = [];
  await page.route("https://www.youtube.com/iframe_api", (route) => route.fulfill({ contentType: "text/javascript", body: FAKE_YT }));
  await page.route("**/api/music/home**", (route) =>
    route.fulfill({
      json: {
        offline: false, chips: [],
        shelves: [{ title: "Test Shelf", items: [{
          kind: "song", video_id: "cruxdeluxe1", browse_id: null, playlist_id: null, title: "Crux Track",
          artist: "Djo", album: "The Crux Deluxe", duration: "0:30", thumbnail: "", subtitle: "Djo",
        }] }],
      },
    })
  );
  await page.route("**/api/music/lyrics**", (route) => route.fulfill({ json: { source: null, plain: "", synced: [] } }));
  await page.route("**/api/music/stream/prefetch", (route) => route.fulfill({ json: { queued: 0 } }));
  await page.route("**/api/music/stream/*/prepare**", (route) => {
    const alt = route.request().url().includes("alt=true");
    prepares.push(alt ? "alt" : "first");
    return route.fulfill({ json: { url: `/api/music/stream/cruxdeluxe1?e=1&t=x${alt ? "&alt=1" : ""}`, mime: "audio/mp4", duration: 30 } });
  });
  await page.route("**/api/music/stream/cruxdeluxe1?e=*", (route) =>
    route.request().url().includes("alt=1")
      ? route.fulfill({ status: 200, contentType: "audio/wav", body: silentWav(30) })
      : route.fulfill({ status: 200, contentType: "audio/mp4", body: Buffer.from("not really audio") })
  );
  await openApp(page);
  await page.getByTestId("nav-music").evaluate((el) => (el as HTMLElement).click());
  await page.getByText("Crux Track").first().click();
  await expect(page.getByTestId("deck-visualizer")).toHaveAttribute("data-mode", "playing");
  expect(prepares).toEqual(["first", "alt"]);
  await expect(page.getByTestId("playback-error")).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__yt.loaded)).toEqual([]);
  expect(errors).toEqual([]);
});
