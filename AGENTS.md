# AGENTS.md — Maintenance & PR Rules (`html.sdr`)

Official pure-Sidra HTML5 template engine, Jade/Pug-style indentation `.shtm` compiler + runtime variable-injection evaluator, and `--target js` browser DOM / Islands / MVU framework.

## Architecture & Invariants

- **Zero external Sidra dependencies**: Keep `sidra.toml` free of `[deps]` so `html` builds cleanly across `native`, `js`, and `wasm-gc`.
- **Strict target isolation**:
  - `src/core.sdr`, `src/template.sdr`, `src/eval.sdr`, and `src/html.sdr` MUST contain **zero** `extern` or `sys.*` imports so SSG/SSR and WasmGC callers stay 100% pure.
  - All browser `extern "js:__sidra_dom.*"` declarations live exclusively in `src/dom.sdr`, backed by the thin (`< 120` lines), zero-dependency `host/dom_host.mjs` declared in `[target.js] web_assets`.
- **Shared `.shtm` Parser & Dual Backends**:
  - `src/template.sdr` owns the single Jade-style 2-space-indented `.shtm` parser & AST.
  - `compileTemplate` compiles `@template` declarations into strongly-typed pure Sidra `.sdr` targeting `html.core`.
  - `src/eval.sdr` evaluates the exact same AST directly with injected `TmplVal` / JSON data (`renderTemplate`, `renderTemplateNode`, `renderTemplateWithPartials`).
- **Sidra Taste**:
  - Zero `Mk*` constructor prefixes (use same-name record shorthands and semantic variant names).
  - Use `cell` / `@` / `<-` and `std.bytes` (never deprecated `cellNew`/`cellGet`/`cellSet` or `std.buf`).
  - Document every `pub` type and function with `///` doc comments.
  - Keep `escapeHtmlTextTo` and `escapeHtmlAttrTo` statically verified under `sidra verify`.

## Verification

```sh
MACOSX_DEPLOYMENT_TARGET=14.0 sidra check
MACOSX_DEPLOYMENT_TARGET=14.0 sidra check --pkg html=src --src-root src src/dom.sdr
MACOSX_DEPLOYMENT_TARGET=14.0 sidra check --pkg html=src --src-root src src/vdom.sdr
MACOSX_DEPLOYMENT_TARGET=14.0 sidra check --pkg html=src tools/shtm.sdr
MACOSX_DEPLOYMENT_TARGET=14.0 sidra verify
MACOSX_DEPLOYMENT_TARGET=14.0 sidra doc html >/dev/null
MACOSX_DEPLOYMENT_TARGET=14.0 sidra test
MACOSX_DEPLOYMENT_TARGET=14.0 sidra test --release --no-cache
```

End-to-end `.shtm` -> `.sdr` -> `--target js` + `dom_host.mjs` verification:

```sh
mkdir -p build/js-test
MACOSX_DEPLOYMENT_TARGET=14.0 sidra run tools/shtm.sdr -- compile tests/counter.shtm -o build/js-test/test_counter_tpl.sdr
MACOSX_DEPLOYMENT_TARGET=14.0 sidra --target js --pkg html=src --src-root build/js-test --export unmount_test_app tests/js_dom_app.sdr -o build/js-test/js_dom_app.mjs
node tests/js_dom_node_test.mjs
```

## 纯 Sidra 工程铁律

- **纯 Sidra 铁律**：本仓库业务逻辑一律用纯 Sidra（`.sdr`）编写，只允许最小平台宿主胶水（如系统/Web/Metal/Audio API 桥接）；严禁绕道用 TS/JS/Swift/Python 等写业务逻辑。若 Sidra 语言或标准库对目标平台支持不足，优先补齐 Sidra 自身能力而非在下游绕道。
- **Verify 规范**：可判定不变量优先用 `sidra verify`（`verified def`）覆盖并接入热路径单一事实来源；严禁手写脱离生产迁移函数的独立纸面 `*_protocol.sdr` 模型。
