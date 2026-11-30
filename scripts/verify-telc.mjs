import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(path, new URL("../", import.meta.url)), "utf8");

const html = await read("index.html");
const main = await read("script.js");
const telcApp = await read("src/js/telc-app.js");
const telcCss = await read("src/css/telc.css");
const b1 = JSON.parse(await read("src/data/telc/b1.json"));
const b2 = JSON.parse(await read("src/data/telc/b2.json"));

const sourceVerification = JSON.parse(await read("src/data/telc/b2-source-verification.json"));
const sourceCounts = {};
const sourceStates = new Set(["EXACT_MATCH", "FORMATTING_ONLY_DIFFERENCE", "SOURCE_UNAVAILABLE", "INCOMPLETE_CONTENT", "VARIANT_MISMATCH", "CONTENT_MISMATCH"]);
assert.deepEqual(Object.keys(sourceVerification).sort(), Object.keys(b2.modules).sort());
for (const [module, exercises] of Object.entries(b2.modules)) {
  const statuses = sourceVerification[module];
  assert.deepEqual(Object.keys(statuses).sort(), exercises.map((exercise) => String(exercise.key ?? exercise.id)).sort());
  for (const status of Object.values(statuses)) {
    assert.ok(sourceStates.has(status), `Unknown source status in ${module}: ${status}`);
    sourceCounts[status] = (sourceCounts[status] || 0) + 1;
  }
}
assert.equal((sourceCounts.EXACT_MATCH || 0) + (sourceCounts.FORMATTING_ONLY_DIFFERENCE || 0), 529);
assert.equal(Object.values(sourceCounts).reduce((count, value) => count + value, 0), 611);

assert.match(html, /href="#\/telc"/);
assert.match(html, /id="telcView"/);
assert.match(html, /id="telcHeaderNav"/);
assert.match(html, /src\/css\/telc\.css/);
assert.match(main, /createTelcApp/);
assert.match(main, /parts\[0\] === "telc"/);
assert.match(telcApp, /deutschRinkute:telc:v1/);
assert.match(telcApp, /تصحيح الإجابات/);
assert.match(telcApp, /renderSimulation/);
assert.match(telcApp, /data-simulation-timer/);
assert.match(telcApp, /data-simulation-toggle/);
assert.match(telcApp, /pauseSimulation/);
assert.match(telcApp, /createConfirmationDialog/);
assert.match(telcApp, /data-telc-custom-select/);
assert.match(telcApp, /formatGapText/);
assert.match(telcApp, /data-telc-character/);
assert.match(telcApp, /telc-checkmark/);
assert.doesNotMatch(telcApp, /\bconfirm\(/);
assert.match(telcApp, /class="telc-level-card"[^>]+href=/);
assert.match(telcApp, /العودة للقائمة/);
assert.doesNotMatch(telcApp, /telcTopbar/);
assert.match(telcCss, /\.telc-workspace/);
assert.match(telcCss, /\.telc-simulation-plan/);
assert.match(telcCss, /bottom:\s*0/);

for (const [level, data] of [["B1", b1], ["B2", b2]]) {
  assert.equal(data.level, level);
  const turkeyModules = ["hoerenTuerkeiTeil1", "hoerenTuerkeiTeil2", "hoerenTuerkeiTeil3"];
  const coreModules = Object.keys(data.modules).filter((module) => !turkeyModules.includes(module));
  assert.equal(coreModules.length, 10);
  if (level === "B1") assert.equal(Object.keys(data.modules).length, 10);
  for (const [moduleName, exercises] of Object.entries(data.modules)) {
    assert.ok(exercises.length > 0, `${level} ${moduleName} must contain exercises`);
    const ids = exercises.map((exercise) => exercise.key ?? exercise.id);
    assert.ok(ids.every((id) => id !== undefined));
    assert.equal(new Set(ids).size, ids.length);
  }
}

for (const path of [
  "src/js/telc-app.js",
  "src/css/telc.css",
  "src/data/telc/b1.json",
  "src/data/telc/b2.json",
]) {
  await access(new URL(path, new URL("../", import.meta.url)));
}

for (const removedPath of [
  "telc exam/telc-exams.html",
  "src/js/telc/app.bundle.js",
  "src/js/telc/runtime.js",
  "src/js/telc/enhancements.js",
  "src/css/telc-legacy.css",
  "src/css/telc-shell.css",
]) {
  await assert.rejects(access(new URL(removedPath, new URL("../", import.meta.url))));
}

console.log("PASS TELC integration verification");
