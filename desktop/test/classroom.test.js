const test = require("node:test");
const assert = require("node:assert");
const { isGoogleUrl, isClassroomUrl } = require("../lib/classroom");

test("embedded Classroom may browse Google sites only, over https", () => {
  for (const ok of [
    "https://classroom.google.com/u/0/h",
    "https://accounts.google.com/signin",
    "https://docs.google.com/document/d/x",
    "https://drive.google.com/file/d/x",
    "https://lh3.googleusercontent.com/a",
    "https://accounts.google.co.in/",
  ]) assert.equal(isGoogleUrl(ok), true, ok);
  for (const bad of ["http://classroom.google.com/", "https://google.com.evil.example/", "https://evil.example/google.com", "javascript:alert(1)"])
    assert.equal(isGoogleUrl(bad), false, bad);
});

test("the app can only send the view to classroom.google.com pages", () => {
  assert.equal(isClassroomUrl("https://classroom.google.com/c/123/a/456/details"), true);
  assert.equal(isClassroomUrl("https://docs.google.com/x"), false);
  assert.equal(isClassroomUrl("https://classroom.google.com.evil.example/"), false);
});
