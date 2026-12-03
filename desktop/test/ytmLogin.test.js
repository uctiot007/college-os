const test = require("node:test");
const assert = require("node:assert");
const { youtubeCookieHeader, hasSapisid, plainChromeUserAgent, isAllowed } = require("../lib/ytmLogin");

test("cookie header keeps youtube.com cookies only, most specific domain wins", () => {
  const header = youtubeCookieHeader([
    { name: "SAPISID", value: "s1", domain: ".youtube.com" },
    { name: "PREF", value: "general", domain: ".youtube.com" },
    { name: "PREF", value: "music", domain: "music.youtube.com" },
    { name: "NID", value: "google", domain: ".google.com" },
  ]);
  assert.match(header, /SAPISID=s1/);
  assert.match(header, /PREF=music/);
  assert.doesNotMatch(header, /NID=/);
  assert.equal(hasSapisid(header), true);
  assert.equal(hasSapisid("PREF=x"), false);
});

test("user agent drops Electron and app tokens", () => {
  const ua = "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) college-os-desktop/2.0.0 Chrome/140.0 Electron/45.6.0 Safari/537.36";
  const out = plainChromeUserAgent(ua);
  assert.doesNotMatch(out, /Electron|college-os/);
  assert.match(out, /Chrome\/140/);
});

test("sign-in window may only visit Google and YouTube over https", () => {
  assert.equal(isAllowed("https://accounts.google.com/signin"), true);
  assert.equal(isAllowed("https://music.youtube.com/"), true);
  assert.equal(isAllowed("http://accounts.google.com/"), false);
  assert.equal(isAllowed("https://evil.example.com/"), false);
  assert.equal(isAllowed("https://youtube.com.evil.example/"), false);
});
