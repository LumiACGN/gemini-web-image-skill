# gemini-web-image-skill

An open-source, ultra-low-token global Agent Skill (`gemini-web-image`) for generating local raster image assets via the Gemini web app (`https://gemini.google.com/app`), validating magic bytes, and saving directly into your project.

Agent-neutral and zero external dependencies (Node.js built-ins only).

## Structure

```text
gemini-web-image/
├── SKILL.md                       # Minimal routing & high-density SOP
├── references/
│   └── selectors.json             # Verified semantic selectors, wait & error rules
├── scripts/
│   └── fetch-latest-image.mjs     # Cross-platform fetcher, magic-byte validator & mover
├── README.md
└── LICENSE
```

## Global Installation

Clone directly (or copy/symlink `gemini-web-image/`) into your agent's global skills directory (for example `~/.agents/skills/gemini-web-image/`):

```bash
# Clone directly (macOS / Linux)
git clone https://github.com/LumiACGN/gemini-web-image-skill.git ~/.agents/skills/gemini-web-image

# Clone directly (Windows PowerShell)
git clone https://github.com/LumiACGN/gemini-web-image-skill.git "$HOME\.agents\skills\gemini-web-image"

# Or copy an existing folder (macOS / Linux)
cp -r gemini-web-image ~/.agents/skills/gemini-web-image

# Or copy an existing folder (Windows PowerShell)
Copy-Item -Recurse gemini-web-image "$HOME\.agents\skills\gemini-web-image"
```

## Auto-Trigger Scope

- **Triggers automatically** when a task needs local raster images (hero banners, covers, illustrations, app icons, concept art, realistic placeholders) and no local asset exists — without inventing fake URLs or requesting paid API keys.
- **Explicitly excluded**: small UI icons (use SVG / icon libraries), diagrams or charts (use Mermaid / SVG / Canvas), editing/compressing existing images, or visual inspection tasks.

## Extraction Script Usage

`scripts/fetch-latest-image.mjs` requires Node.js 18+ with zero npm dependencies and works on Windows, macOS, and Linux.

```bash
# Move & validate newest file from default OS ~/Downloads
node scripts/fetch-latest-image.mjs --dest ./public/hero.jpeg --since 1700000000000 --match-ext

# Override download directory via flag or env var
GEMINI_IMAGE_DOWNLOAD_DIR=/custom/downloads node scripts/fetch-latest-image.mjs --dest ./public/hero.jpeg

# Extract image from OS clipboard (used after Gemini's Copy menu action)
node scripts/fetch-latest-image.mjs --dest ./public/hero.png --from-clipboard --match-ext
```

### Flags
| Flag | Description |
| --- | --- |
| `--dest <path>` | Required destination path (parent directories created automatically). |
| `--download-dir <path>` | Optional override for download directory (falls back to `GEMINI_IMAGE_DOWNLOAD_DIR`, then OS `~/Downloads`). |
| `--since <epochMs>` | Only accept files modified at or after this Unix timestamp in ms (default: 3 minutes ago). |
| `--wait <seconds>` | Poll timeout while a download finishes flushing (default: `15`). |
| `--match-ext` | Rewrite destination extension to match the detected magic-byte format (`png`/`jpeg`/`webp`/`gif`). |
| `--from-clipboard` | Read an image directly from the OS clipboard (`win32` PowerShell STA, `darwin` `pngpaste`/`osascript`, Linux `wl-paste`/`xclip`). |

### Resolution & Sandboxed Webview Note
- **`Download` (`~/Downloads`)**: saves the full-resolution original (observed `2048x2048` JPEG).
- **`Copy` + `--from-clipboard`**: zero download permission prompt (observed `1024x1024` lossless PNG). Useful when a sandboxed browser webview pauses downloads for manual approval and interrupts Gemini's short-lived `blob:` download.

## Reliability Design
- **Minimal tokens**: forbids repeated full-page screenshots and unfiltered DOM dumps; uses a single wait step and a single CLI command for file handling.
- **Self-healing**: performs a single targeted DOM probe only when a selector in `references/selectors.json` stops matching, then writes back the updated selector.
- **Fast-fail**: aborts immediately without retry loops on `AUTH_REQUIRED`, `POLICY_BLOCKED`, or `QUOTA_EXHAUSTED`.

## License

[MIT](./LICENSE)
