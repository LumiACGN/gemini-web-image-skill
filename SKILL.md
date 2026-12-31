---
name: gemini-web-image
description: 需本地栅格图片素材（Hero/封面/插画/App图标/概念图/占位图）时自动调Gemini网页端生图并落盘，严禁假外链或索要付费API Key。禁止用于UI小图标(SVG)、流程图/图表(Mermaid)、改图压缩或识图。
---

# Gemini Web Image

Generate local raster assets via `https://gemini.google.com/app`, verify magic bytes, move to the target project path, and resume coding immediately.

## Inputs
- `requirement`: subject and purpose
- `dest`: target project-relative path (e.g. `public/images/hero.jpeg`)
- `style`: aspect ratio, palette, visual style

## Prompt Template
Write one high-density prompt explicitly requesting direct generation:
```text
Generate an image: <Subject>, <Visual Style>, <Composition & Aspect Ratio>, <Color Palette>, <Background>. Strictly no text, no letters, no watermark, no mockup frame.
```

## Token Guardrails (Mandatory)
- Never take repeated full-page screenshots during normal runs.
- Never dump unfiltered full DOM trees.
- Use selectors strictly from [references/selectors.json](references/selectors.json).
- Wait for image completion in ONE single wait/poll step (no multi-turn periodic polling).
- Run ONE CLI command ([scripts/fetch-latest-image.mjs](scripts/fetch-latest-image.mjs)) for lookup, validation, and move/rename.

## Deterministic SOP
1. Record `SINCE_MS` (current Unix epoch milliseconds).
2. Open `https://gemini.google.com/app` (reuse signed-in session; click `newChat` if continuing an existing thread).
3. `.fill(prompt)` directly into `promptInput` -> click `submitButton` (plain `"Generate an image: ..."` triggers generation directly; no tool toggle needed).
4. **Single wait**: wait until `generatingIndicator` (`Stop response`) is hidden, `generated-image.luma-veil-active` is absent, and `generatedImage` (`img.image.loaded[src^="blob:"]`) is visible (when `evaluate` is available, assert `complete && naturalWidth >= 512`).
5. **Extract & persist** (no hover, no lightbox needed):
   - **Standard browser (full-res original, ~2048x2048 JPEG)**:
     Click `overflowMenuButton` -> `downloadMenuItem` (`Download`), then run:
     ```bash
     node <skill-dir>/scripts/fetch-latest-image.mjs --dest <dest> --since <SINCE_MS> --match-ext
     ```
     (Pass `--download-dir <dir>` or set `GEMINI_IMAGE_DOWNLOAD_DIR` only if downloads do not land in OS `~/Downloads`.)
   - **Sandboxed webview fallback (zero permission prompt, ~1024x1024 PNG)**:
     If download permission pauses interrupt Gemini's blob download, click `overflowMenuButton` -> `copyMenuItem` (`Copy`), wait for `"Copied to clipboard"`, then run:
     ```bash
     node <skill-dir>/scripts/fetch-latest-image.mjs --dest <dest> --from-clipboard --match-ext
     ```

## Self-Healing & Fast-Fail
- **Self-heal**: ONLY when a selector in [references/selectors.json](references/selectors.json) fails, run ONE targeted local DOM query to find the replacement node, complete the step, and update `references/selectors.json`.
- **Fast-fail (no retry loops)**: immediately abort and report the exact reason on `AUTH_REQUIRED` (ask user to sign in manually), `POLICY_BLOCKED`, or `QUOTA_EXHAUSTED`.

## Handoff
Once the script outputs `{"ok":true,...}`, reply with ONLY `<relative-path> (<FORMAT>, <size>)` and immediately resume the main development task (e.g. wire the asset path into code/config) without waiting for confirmation.
