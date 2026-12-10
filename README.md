# `html.sdr`

Official pure-Sidra **HTML5 template engine**, **Jade/Pug-style indentation `.shtm` template language** (dual backend: direct runtime variable injection **and** compile-time `.sdr` transpilation), and **`--target js` browser DOM / Islands / MVU framework**.

Zero external dependencies · Strict O(N) `Bytes` XSS-safe rendering · SMT-verified escaping (`sidra verify`) · Thin `< 120`-line browser host glue (`host/dom_host.mjs`).

## Installation

Add `html` to your `sidra.toml`:

```toml
[deps]
html = { git = "github.com/sidra-lang/html.sdr", version = "0.1.0" }
```

## 1. Jade-Style `.shtm` Templates — Direct Variable Injection (Zero Codegen)

Write clean, 2-space-indented `.shtm` templates with zero closing-tag clutter and render directly to static HTML by injecting `TmplVal` or JSON data:

```shtm
doctype html
html(lang=site.lang)
  head
    meta(charset="UTF-8")
    title {site.title}
  body
    #hero.hero
      h1= site.title
      p.lead 共 {schemes.length} 套输入方案
      ul.scheme-list
        @for (idx, s) in schemes
          li.scheme(class:is-first=loop.first, data-idx=idx)
            strong {s.name}
            code {s.sample}
    @include footer(year=2026)
```

Render in pure Sidra (`native`, `js`, or `wasm-gc`):

```sidra
use html.{tObj, tList, tStr, renderTemplate}

pub def main(): Result Void String = {
    let ctx = tObj([
        ("site", tObj([("lang", tStr("zh-Hans")), ("title", tStr("句序 Juxu"))])),
        ("schemes", tList([
            tObj([("name", tStr("五笔 86")), ("sample", tStr("qkd"))]),
            tObj([("name", tStr("仓颉五代")), ("sample", tStr("pr"))]),
        ])),
    ]);
    let out = renderTemplate(tplSrc, ctx)?;
    printLn(out);
    Ok(())
}
```

Or via the built-in CLI (`tools/shtm.sdr`) with JSON data and partials:

```sh
sidra run tools/shtm.sdr -- render page.shtm --data data.json --partials partials/ -o index.html
```

## 2. Compile `.shtm` to Strongly-Typed Sidra + `--target js` Browser Islands / MVU

The exact same `.shtm` syntax compiles to 100% type-checked pure Sidra `.sdr` modules targeting `html.core` (`Node` / `Attr`) and `html.vdom` (incremental DOM diff/patch — never `innerHTML`):

```shtm
@use std.str.{intToStr}

@template ModeTabs(active: Mode) @dispatch Msg
  .ledger__modes(role="tablist")
    button.mode-tab(
      type="button",
      class:is-active=active == Wubi86,
      aria-selected=if (active == Wubi86) "true" else "false",
      @on:click=SetMode(Wubi86)
    ) 五笔 86
    button.mode-tab(
      type="button",
      class:is-active=active == Cangjie5,
      aria-selected=if (active == Cangjie5) "true" else "false",
      @on:click=SetMode(Cangjie5)
    ) 仓颉五代
```

Compile to `.sdr` and build for the browser:

```sh
sidra run tools/shtm.sdr -- compile templates/ -o src/generated/
sidra build --target js -o dist/app.mjs
```

`sidra build --target js` automatically copies `host/dom_host.mjs` alongside `dist/app.mjs` via `[target.js] web_assets`. Mount your island in pure Sidra:

```sidra
use html.vdom.{mountIslandById}

pub def main(): Void = {
    let _ = mountIslandById("mode-island", initialState, update, ModeTabs);
    ()
}
```

And boot it in HTML with `bootModuleScript("./dom_host.mjs", "./app.mjs")`:

```html
<script type="module">
import "./dom_host.mjs";
import "./app.mjs";
</script>
```

## 3. Pure-Sidra HTML Combinators (SSG & SSR)

`html.core` is also directly usable for programmatic HTML generation and SSR (e.g. with `web.sdr`):

```sidra
use html.{Document, defaultDocument, renderDocument, h1, p, cls, text, bootModuleScript}

pub def page(): String = renderDocument(Document {
    ..defaultDocument("Hello Sidra", [
        h1([cls("title")], [text("Hello <Sidra>")]),
        p([], [text("Auto-escaped in O(N) via std.bytes.Bytes.")]),
    ]),
    lang: "en",
    scripts: [bootModuleScript("./dom_host.mjs", "./app.mjs")],
})
```

## `.shtm` Quick Reference

| Syntax | Meaning |
| --- | --- |
| `tag#id.cls1.cls2` | Element with `#id` and classes (omitting `tag` defaults to `div`) |
| `tag(k="v", data-x=expr, disabled)` | Static, interpolated `"a {b}"`, dynamic Sidra expr, and boolean attributes |
| `class:is-active=cond` | Conditional CSS class merged cleanly with `.shorthand` |
| `@on:click=SetMode(Wubi86)` | DOM event listener (auto-dispatches in `@dispatch Msg` templates) |
| `@on:keydown=ev -> OnKey(ev.key)` | Event listener receiving `EventData` (`eventType`, `key`, `value`, `checked`) |
| `h1 文本 {expr}` / `h1= expr` | Auto HTML-escaped inline text / expression |
| `div!= rawExpr` / `{!rawExpr}` | Explicit unescaped raw HTML/SVG |
| `\| 续行文本` / `style.` / `pre.` | Piped text lines and raw indented text blocks |
| `// 注释` | Template comment (omitted from output) |
| `@if` / `@else if` / `@else` | Indentation-scoped conditionals (no `@end`) |
| `@for item in xs` / `@for (i, x) in xs` | Indentation-scoped loops (`loop.index`, `loop.first`, `loop.last`, `loop.length` in runtime mode) |
| `@match expr` + `Pat ->` | Pattern matching (full Maranget exhaustiveness in compiled mode) |
| `@let x = expr` | Scoped local binding for subsequent siblings in the block |
| `@render expr` / `@include partial(k=v)` | Embed a `Node` component (compiled) or named partial (runtime) |

## Modules

- `html` — Root re-export of `html.core`, `html.template.compileTemplate`, and `html.eval`
- `html.core` — `Node`, `Attr`, `EventData`, `Document`, O(N) XSS-safe `Bytes` renderer & HTML5/SVG combinators
- `html.template` — Shared Jade-style `.shtm` parser, AST & `.sdr` transpiler
- `html.eval` — Runtime variable-injection renderer (`TmplVal`, `parseJsonVal`, `renderTemplate`, `renderTemplateNode`, `renderTemplateWithPartials`)
- `html.dom` — Typed `--target js` browser DOM, timers, `requestAnimationFrame`, `IntersectionObserver`, `prefersReducedMotion`, and clipboard APIs
- `html.vdom` — Pure-Sidra Virtual DOM mount, incremental diff/patch, and MVU / Islands runtime

## License

MIT — see [LICENSE](LICENSE).
