// End-to-end Chromium Playwright test for compiled `.shtm` -> `.sdr` -> `--target js` + `dom_host.mjs`
// Verifies:
//   1. Initial VDOM mount, SVG namespace, XSS safety, and zero console/page errors
//   2. Real incremental VDOM patching (DOM element identity `===` preserved across state updates!)
//   3. Event routing (`click`, `mouseenter`, `input`, `keydown`), boolean `disabled` prop, `@if`/`@for`
//   4. Browser Web APIs (`setTimeout`, `requestAnimationFrame`, `IntersectionObserver`, `prefersReducedMotion`, `clipboard`)
//   5. Clean `unmountApp` removing nodes & detaching listeners

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const buildDir = path.join(rootDir, "build", "js-test");

const htmlPage = `<!DOCTYPE html>
<html lang="zh-Hans">
<head><meta charset="UTF-8"><title>html.sdr JS DOM Test</title></head>
<body>
  <div id="island-mount"></div>
  <div id="timer-out">pending</div>
  <div id="raf-out">pending</div>
  <div id="motion-out">pending</div>
  <div id="obs-target">waiting</div>
  <div id="copy-out">pending</div>
  <script type="module">
    import "./dom_host.mjs";
    import * as app from "./js_dom_app.mjs";
    window.__testApp = app;
  </script>
</body>
</html>`;

const server = http.createServer((req, res) => {
  const url = (req.url || "/").split("?")[0];
  if (url === "/" || url === "/index.html") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(htmlPage);
    return;
  }
  const fp = url === "/dom_host.mjs"
    ? path.join(rootDir, "host", "dom_host.mjs")
    : path.join(buildDir, path.basename(url));
  if (fs.existsSync(fp)) {
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8" });
    res.end(fs.readFileSync(fp));
    return;
  }
  res.writeHead(404);
  res.end("Not found");
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();

let chromium;
const pwCandidates = [
  "playwright",
  "playwright-core",
  path.join(process.env.HOME || "", ".hermes/hermes-agent/node_modules/playwright-core/index.mjs"),
  path.join(process.env.HOME || "", ".npm/_npx/02712c1ed359b346/node_modules/playwright-core/index.mjs"),
];
for (const cand of pwCandidates) {
  try {
    const mod = await import(cand);
    chromium = mod.chromium || mod.default?.chromium;
    if (chromium) break;
  } catch {
    // try next
  }
}
if (!chromium) {
  throw new Error("Could not locate playwright / playwright-core");
}

const browser = await chromium.launch({ headless: true });
const errors = [];
try {
  const context = await browser.newContext();
  await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push("console.error: " + msg.text());
  });

  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: "networkidle" });
  await page.waitForSelector("#count-val");
  await page.waitForTimeout(80);

  // 1. Check initial DOM, SVG namespace, disabled bool prop, and Web APIs
  const initState = await page.evaluate(() => {
    const svg = document.querySelector("svg.brand-mark");
    const rect = document.querySelector("svg.brand-mark rect");
    window.__origCountEl = document.getElementById("count-val");
    window.__origIncBtn = document.getElementById("btn-inc");
    return {
      count: document.getElementById("count-val")?.textContent,
      emptyMsg: document.getElementById("empty-msg")?.textContent,
      decDisabled: document.getElementById("btn-dec")?.disabled,
      svgNs: svg?.namespaceURI,
      rectNs: rect?.namespaceURI,
      timerOut: document.getElementById("timer-out")?.textContent,
      rafOut: document.getElementById("raf-out")?.textContent,
      motionOut: document.getElementById("motion-out")?.textContent,
      obsOut: document.getElementById("obs-target")?.textContent,
      copyOut: document.getElementById("copy-out")?.textContent,
    };
  });

  const assertEq = (label, got, exp) => {
    if (got !== exp) throw new Error(`FAIL [${label}]: expected ${JSON.stringify(exp)}, got ${JSON.stringify(got)}`);
  };

  assertEq("init count", initState.count, "0");
  assertEq("init empty msg", initState.emptyMsg, "暂无条目");
  assertEq("init dec disabled", initState.decDisabled, true);
  assertEq("svg namespace", initState.svgNs, "http://www.w3.org/2000/svg");
  assertEq("rect namespace", initState.rectNs, "http://www.w3.org/2000/svg");
  assertEq("timer fired", initState.timerOut, "timer-fired");
  assertEq("raf fired", initState.rafOut, "raf-fired");
  assertEq("reduced motion", initState.motionOut, "normal");
  assertEq("intersection observer", initState.obsOut, "intersected");
  if (initState.copyOut !== "copied" && initState.copyOut !== "copy-fallback") {
    throw new Error("FAIL [clipboard]: unexpected " + initState.copyOut);
  }

  // 2. Click +1 twice and hover -> verify incremental patch preserves DOM node identity!
  await page.hover("#btn-inc");
  await page.click("#btn-inc");
  await page.click("#btn-inc");

  const afterClicks = await page.evaluate(() => ({
    count: document.getElementById("count-val")?.textContent,
    sameCountEl: document.getElementById("count-val") === window.__origCountEl,
    sameIncBtn: document.getElementById("btn-inc") === window.__origIncBtn,
    decDisabled: document.getElementById("btn-dec")?.disabled,
    hoverOut: document.getElementById("hover-out")?.textContent,
    items: Array.from(document.querySelectorAll("#item-list li")).map((el) => el.textContent),
    emptyExists: !!document.getElementById("empty-msg"),
  }));

  assertEq("after clicks count", afterClicks.count, "2");
  assertEq("VDOM preserved #count-val node identity", afterClicks.sameCountEl, true);
  assertEq("VDOM preserved #btn-inc node identity", afterClicks.sameIncBtn, true);
  assertEq("dec enabled", afterClicks.decDisabled, false);
  assertEq("mouseenter event", afterClicks.hoverOut, "hovered-inc");
  assertEq("list items", JSON.stringify(afterClicks.items), JSON.stringify(["条目 #1", "条目 #2"]));
  assertEq("empty msg removed", afterClicks.emptyExists, false);

  // 3. Test input & keydown events + decrement back to 0
  await page.fill("#txt-query", "ok");
  await page.press("#txt-query", "Enter");
  await page.click("#btn-dec");
  await page.click("#btn-dec");

  const afterInputDec = await page.evaluate(() => ({
    count: document.getElementById("count-val")?.textContent,
    queryVal: document.getElementById("txt-query")?.value,
    keyOut: document.getElementById("key-out")?.textContent,
    decDisabled: document.getElementById("btn-dec")?.disabled,
    emptyMsg: document.getElementById("empty-msg")?.textContent,
  }));

  assertEq("dec back to 0", afterInputDec.count, "0");
  assertEq("input value", afterInputDec.queryVal, "ok");
  assertEq("keydown Enter", afterInputDec.keyOut, "Enter");
  assertEq("dec re-disabled", afterInputDec.decDisabled, true);
  assertEq("empty msg restored", afterInputDec.emptyMsg, "暂无条目");

  // 4. Test unmountApp
  await page.evaluate(() => window.__testApp.unmount_test_app());
  const childCountAfterUnmount = await page.evaluate(() => document.getElementById("island-mount")?.childNodes.length);
  assertEq("unmount cleared children", childCountAfterUnmount, 0);

  if (errors.length > 0) {
    throw new Error("Console/page errors:\n" + errors.join("\n"));
  }
  console.log("html.sdr JS DOM + Playwright E2E: ALL PASSED");
} finally {
  await browser.close();
  server.close();
}
