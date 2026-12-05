import { expect, Page, test } from "@playwright/test";
import { TOKEN } from "../playwright.config";

// For each screen: every visible, enabled control must receive a real pointer click (nothing
// invisible on top of it), and every scrollable area must move with the wheel.
async function audit(page: Page, name: string) {
  // Hold the auto-scrolling loops still while measuring (hovering pauses them).
  await page.evaluate(() => document.querySelectorAll<HTMLElement>("[data-testid=nav-rail], section[aria-label*=Carousel]").forEach((el) => el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }))));
  await page.waitForTimeout(200);
  const problems: string[] = [];
  const controls = page.locator("button:visible, a[href]:visible, input:visible, select:visible, textarea:visible, [role=tab]:visible");
  const n = await controls.count();
  for (let i = 0; i < n; i++) {
    const c = controls.nth(i);
    if (await c.isDisabled().catch(() => true)) continue;
    const box = await c.boundingBox();
    if (!box || box.width < 2 || box.height < 2) continue;
    const vp = page.viewportSize()!;
    if (box.x + box.width / 2 < 0 || box.y + box.height / 2 < 0 || box.x + box.width / 2 > vp.width || box.y + box.height / 2 > vp.height) continue;
    const hit = await c.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      // Skip what is scrolled out of view inside a clipping container, and screen-reader-only text.
      for (let p = el.parentElement; p; p = p.parentElement) {
        const cs = getComputedStyle(p);
        if (/(hidden|auto|scroll|clip)/.test(cs.overflowX + cs.overflowY)) {
          const pr = p.getBoundingClientRect();
          if (cx < pr.left || cx > pr.right || cy < pr.top || cy > pr.bottom) return null;
        }
      }
      if (el.closest(".sr-only")) return null;
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!top || el === top || el.contains(top)) return null;
      const d = (e: Element) => `${e.tagName.toLowerCase()}${e.id ? "#" + e.id : ""}.${String((e as HTMLElement).className || "").slice(0, 80)} [${(e.getAttribute("data-testid") || e.getAttribute("aria-label") || (e.textContent || "").trim().slice(0, 30))}]`;
      // Ignore copies of the same control (looping cards) and elements of the same card.
      if (top.closest("[aria-hidden=true]") && el.closest("[data-testid=nav-rail]")) return null;
      return `${d(el)}  is covered by  ${d(top)}`;
    });
    if (hit) problems.push(hit);
  }
  const scrollers = await page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("*"))) {
      const cs = getComputedStyle(el);
      if (!/(auto|scroll)/.test(cs.overflowY + cs.overflowX)) continue;
      if (el.scrollHeight <= el.clientHeight + 4 && el.scrollWidth <= el.clientWidth + 4) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 20 || r.height < 20) continue;
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 40));
      if (!top || !(el === top || el.contains(top))) out.push(`scroll area covered: ${el.tagName}.${String(el.className).slice(0, 60)} by ${top ? top.tagName + "." + String((top as HTMLElement).className).slice(0, 60) : "nothing"}`);
    }
    return out;
  });
  problems.push(...scrollers);
  // Every scroll area must actually move under the wheel.
  const areas = await page.evaluate(() => {
    const out: { x: number; y: number; label: string; i: number }[] = [];
    Array.from(document.querySelectorAll<HTMLElement>("*")).forEach((el, i) => {
      const cs = getComputedStyle(el);
      if (!/(auto|scroll)/.test(cs.overflowY)) return;
      if (el.scrollHeight <= el.clientHeight + 8) return;
      const r = el.getBoundingClientRect();
      if (r.width < 40 || r.height < 40 || r.bottom < 0 || r.top > innerHeight) return;
      el.dataset.auditScroll = String(i);
      out.push({ x: r.left + r.width / 2, y: Math.max(r.top, 0) + Math.min(r.height, innerHeight - Math.max(r.top, 0)) / 2, label: `${el.tagName}.${String(el.className).slice(0, 60)}`, i });
    });
    return out;
  });
  for (const a of areas) {
    const sel = `[data-audit-scroll="${a.i}"]`;
    const before = await page.locator(sel).evaluate((el) => el.scrollTop);
    await page.mouse.move(a.x, a.y);
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(250);
    const after = await page.locator(sel).evaluate((el) => el.scrollTop);
    if (after === before) problems.push(`wheel does not scroll: ${a.label}`);
  }
  expect(problems, `${name}: controls covered or scroll areas that don't scroll`).toEqual([]);
}

test("every button on every screen takes a real click and every scroll area scrolls", async ({ page }) => {
  test.setTimeout(240000);
  await page.addInitScript(() => window.localStorage.setItem("college-os.setup-dismissed", "1"));
  await page.goto(`/#token=${TOKEN}`);
  await expect(page.getByTestId("greeting")).toBeVisible();
  await page.waitForTimeout(800);
  await page.mouse.move(5, 5);
  await audit(page, "overview");
  for (const v of ["coursework", "reminders", "hobbies", "music"]) {
    await page.getByTestId(`nav-${v}`).evaluate((el) => (el as HTMLElement).click());
    await page.waitForTimeout(900);
    await audit(page, v);
    await page.keyboard.press("Escape");
    await page.goto(`/#token=${TOKEN}`);
    await expect(page.getByTestId("greeting")).toBeVisible();
  }
});
