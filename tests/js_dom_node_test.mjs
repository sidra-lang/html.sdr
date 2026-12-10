// Zero-dependency Node.js DOM integration test for `html.sdr` (`--target js` + `host/dom_host.mjs`).
// Runs in GitHub Actions Linux CI without requiring a headless browser download.

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

class MockNode {
  constructor(tag, ns = null) {
    this.tagName = tag;
    this.namespaceURI = ns;
    this.parentNode = null;
    this.childNodes = [];
    this.attrs = new Map();
    this.style = {};
    this.listeners = new Map();
    this.value = "";
    this.checked = false;
    this.disabled = false;
    this._text = "";
    this._html = "";
  }
  get textContent() {
    if (this.tagName === "#text") return this._text;
    return this.childNodes.length ? this.childNodes.map((c) => c.textContent).join("") : this._text;
  }
  set textContent(v) {
    this._text = String(v);
    this.childNodes = [];
  }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v); this.childNodes = []; }
  get offsetWidth() { return 10; }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  removeAttribute(k) { this.attrs.delete(k); }
  appendChild(c) { c.parentNode = this; this.childNodes.push(c); return c; }
  insertBefore(c, r) {
    c.parentNode = this;
    const idx = this.childNodes.indexOf(r);
    if (idx < 0) this.childNodes.push(c); else this.childNodes.splice(idx, 0, c);
    return c;
  }
  replaceChild(n, o) {
    const idx = this.childNodes.indexOf(o);
    if (idx >= 0) { n.parentNode = this; o.parentNode = null; this.childNodes[idx] = n; }
    return o;
  }
  removeChild(c) {
    const idx = this.childNodes.indexOf(c);
    if (idx >= 0) { c.parentNode = null; this.childNodes.splice(idx, 1); }
    return c;
  }
  addEventListener(ev, fn) {
    if (!this.listeners.has(ev)) this.listeners.set(ev, new Set());
    this.listeners.get(ev).add(fn);
  }
  removeEventListener(ev, fn) {
    this.listeners.get(ev)?.delete(fn);
  }
  dispatch(ev, payload = {}) {
    for (const fn of [...(this.listeners.get(ev) || [])]) {
      fn({ target: this, ...payload });
    }
  }
  findById(id) {
    if (this.attrs.get("id") === id) return this;
    for (const c of this.childNodes) {
      const hit = c.findById(id);
      if (hit) return hit;
    }
    return null;
  }
  findByTag(tag, out = []) {
    if (this.tagName === tag) out.push(this);
    for (const c of this.childNodes) c.findByTag(tag, out);
    return out;
  }
}

const body = new MockNode("body");
for (const id of ["island-mount", "timer-out", "raf-out", "motion-out", "obs-target", "copy-out"]) {
  const el = new MockNode("div");
  el.setAttribute("id", id);
  body.appendChild(el);
}

const mockDoc = {
  body,
  getElementById: (id) => body.findById(id),
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: (tag) => new MockNode(tag),
  createElementNS: (ns, tag) => new MockNode(tag, ns),
  createTextNode: (s) => { const n = new MockNode("#text"); n._text = s; return n; },
  execCommand: () => true,
};

let copiedText = "";
globalThis.document = mockDoc;
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;
globalThis.matchMedia = () => ({ matches: false });
globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(16.0), 1);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
globalThis.IntersectionObserver = class {
  constructor(cb) { this.cb = cb; }
  observe(el) { this.cb([{ isIntersecting: true, target: el }]); }
  disconnect() {}
};
Object.defineProperty(globalThis, "navigator", {
  value: { clipboard: { writeText: async (t) => { copiedText = t; } } },
  configurable: true,
});

const { installDomHost } = await import(pathToFileURL(path.join(rootDir, "host", "dom_host.mjs")).href);
installDomHost(globalThis);

const app = await import(pathToFileURL(path.join(rootDir, "build", "js-test", "js_dom_app.mjs")).href);
await new Promise((r) => setTimeout(r, 50));

const assertEq = (label, got, exp) => {
  if (got !== exp) throw new Error(`FAIL [${label}]: expected ${JSON.stringify(exp)}, got ${JSON.stringify(got)}`);
};

const countEl = mockDoc.getElementById("count-val");
const incBtn = mockDoc.getElementById("btn-inc");
const decBtn = mockDoc.getElementById("btn-dec");
const svgEl = body.findByTag("svg")[0];
const rectEl = body.findByTag("rect")[0];

assertEq("init count", countEl.textContent, "0");
assertEq("init empty", mockDoc.getElementById("empty-msg").textContent, "暂无条目");
assertEq("init dec disabled", decBtn.disabled, true);
assertEq("svg ns", svgEl.namespaceURI, "http://www.w3.org/2000/svg");
assertEq("rect ns", rectEl.namespaceURI, "http://www.w3.org/2000/svg");
assertEq("timer", mockDoc.getElementById("timer-out").textContent, "timer-fired");
assertEq("raf", mockDoc.getElementById("raf-out").textContent, "raf-fired");
assertEq("motion", mockDoc.getElementById("motion-out").textContent, "normal");
assertEq("observer", mockDoc.getElementById("obs-target").textContent, "intersected");
assertEq("clipboard", copiedText, "hello-sidra");

// Trigger events and verify VDOM reuses exact DOM nodes!
incBtn.dispatch("mouseenter");
incBtn.dispatch("click");
incBtn.dispatch("click");
assertEq("count after 2 clicks", mockDoc.getElementById("count-val").textContent, "2");
assertEq("VDOM preserved #count-val ref", mockDoc.getElementById("count-val") === countEl, true);
assertEq("VDOM preserved #btn-inc ref", mockDoc.getElementById("btn-inc") === incBtn, true);
assertEq("hover updated", mockDoc.getElementById("hover-out").textContent, "hovered-inc");
assertEq("dec enabled", decBtn.disabled, false);
assertEq("list items", body.findByTag("li").map((n) => n.textContent).join("|"), "条目 #1|条目 #2");

const txtEl = mockDoc.getElementById("txt-query");
txtEl.value = "ok";
txtEl.dispatch("input");
txtEl.dispatch("keydown", { key: "Enter" });
assertEq("keydown updated", mockDoc.getElementById("key-out").textContent, "Enter");

app.unmount_test_app();
assertEq("unmount cleared mount", mockDoc.getElementById("island-mount").childNodes.length, 0);
assertEq("unmount detached click listener", incBtn.listeners.get("click")?.size ?? 0, 0);

console.log("html.sdr JS DOM (Node): ALL PASSED");
