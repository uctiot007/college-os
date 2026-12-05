const test = require("node:test");
const assert = require("node:assert");
const { isFallbackBlocked } = require("../lib/shield");

test("fallback list blocks ad and tracker hosts and their subdomains", () => {
  assert.equal(isFallbackBlocked("https://securepubads.g.doubleclick.net/tag/js/gpt.js"), true);
  assert.equal(isFallbackBlocked("https://www.google-analytics.com/analytics.js"), true);
});

test("fallback list never blocks the app or ordinary sites", () => {
  assert.equal(isFallbackBlocked("http://127.0.0.1:8123/api/dashboard"), false);
  assert.equal(isFallbackBlocked("https://classroom.googleapis.com/v1/courses"), false);
  assert.equal(isFallbackBlocked("https://notdoubleclick.net.example.com/"), false);
  assert.equal(isFallbackBlocked("not a url"), false);
});

test("the YouTube player is never blocked, so music can play", () => {
  const { isFallbackBlocked, fromYouTubePlayer, YOUTUBE_EXCEPTIONS } = require("../lib/shield");
  assert.equal(isFallbackBlocked("https://www.youtube.com/iframe_api"), false);
  assert.equal(isFallbackBlocked("https://rr3---sn-abc.googlevideo.com/videoplayback?x=1"), false);
  assert.equal(fromYouTubePlayer({ referrer: "https://www.youtube.com/embed/abc" }), true);
  assert.equal(fromYouTubePlayer({ referrer: "http://127.0.0.1:5000/" }), false);

  const { ElectronBlocker } = require("@ghostery/adblocker-electron");
  const { Request } = require("@ghostery/adblocker");
  const b = ElectronBlocker.parse("||youtube.com^\n||doubleclick.net^", { loadNetworkFilters: true });
  b.updateFromDiff({ added: YOUTUBE_EXCEPTIONS });
  const blocked = (url) => b.match(Request.fromRawDetails({ url, type: "script", sourceUrl: "http://127.0.0.1:5000/" })).match;
  assert.equal(blocked("https://www.youtube.com/iframe_api"), false);
  assert.equal(blocked("https://securepubads.g.doubleclick.net/tag/js/gpt.js"), true);
});
