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
