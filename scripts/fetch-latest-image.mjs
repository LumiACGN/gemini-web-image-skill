#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const TEMP_EXTS = new Set(['.crdownload', '.part', '.tmp', '.download']);
const IMAGE_EXTS = new Map([
  ['png', '.png'],
  ['jpeg', '.jpeg'],
  ['webp', '.webp'],
  ['gif', '.gif'],
]);

function parseArgs(argv) {
  const args = {
    dest: '',
    downloadDir: '',
    since: Date.now() - 180_000,
    waitSec: 15,
    matchExt: false,
    fromClipboard: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--dest' && argv[i + 1]) {
      args.dest = argv[++i];
    } else if (flag === '--download-dir' && argv[i + 1]) {
      args.downloadDir = argv[++i];
    } else if (flag === '--since' && argv[i + 1]) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n >= 0) args.since = n;
    } else if (flag === '--wait' && argv[i + 1]) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n >= 0) args.waitSec = n;
    } else if (flag === '--match-ext') {
      args.matchExt = true;
    } else if (flag === '--from-clipboard') {
      args.fromClipboard = true;
    } else if (flag === '--help' || flag === '-h') {
      console.log(
        'Usage: fetch-latest-image.mjs --dest <path> [--download-dir <path>] [--since <epochMs>] [--wait <sec>] [--match-ext] [--from-clipboard]'
      );
      process.exit(0);
    }
  }
  return args;
}

function fail(error) {
  console.log(JSON.stringify({ ok: false, error }));
  process.exit(1);
}

function detectImageFormat(filePath) {
  const stat = fs.statSync(filePath);
  if (stat.size === 0) return { format: null, bytes: 0 };

  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(16);
    const read = fs.readSync(fd, buf, 0, 16, 0);
    if (read >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
        buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) {
      return { format: 'png', bytes: stat.size };
    }
    if (read >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return { format: 'jpeg', bytes: stat.size };
    }
    if (read >= 12 &&
        buf.toString('ascii', 0, 4) === 'RIFF' &&
        buf.toString('ascii', 8, 12) === 'WEBP') {
      return { format: 'webp', bytes: stat.size };
    }
    if (read >= 4 && buf.toString('ascii', 0, 4) === 'GIF8') {
      return { format: 'gif', bytes: stat.size };
    }
    return { format: null, bytes: stat.size };
  } finally {
    fs.closeSync(fd);
  }
}

function resolveDest(rawDest, format, matchExt) {
  const resolved = path.resolve(rawDest);
  const currentExt = path.extname(resolved).toLowerCase();
  const normalizedCurrent = currentExt === '.jpg' ? '.jpeg' : currentExt;
  const canonicalExt = IMAGE_EXTS.get(format) || `.${format}`;
  const extMismatch = Boolean(normalizedCurrent && normalizedCurrent !== canonicalExt);

  if (matchExt && extMismatch) {
    const base = resolved.slice(0, -currentExt.length);
    return { finalDest: `${base}${canonicalExt}`, extMismatch: false, matchedExt: true };
  }
  return { finalDest: resolved, extMismatch, matchedExt: false };
}

function moveFileSafe(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    fs.renameSync(src, dest);
  } catch (err) {
    if (err && err.code === 'EXDEV') {
      fs.copyFileSync(src, dest);
      fs.unlinkSync(src);
    } else {
      throw err;
    }
  }
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function findLatestDownload(dir, sinceMs) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const candidates = [];
  let pendingTemp = false;

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    const fullPath = path.join(dir, entry.name);
    let stat;
    try {
      stat = fs.statSync(fullPath);
    } catch {
      continue;
    }
    if (stat.mtimeMs < sinceMs) continue;

    if (TEMP_EXTS.has(ext)) {
      pendingTemp = true;
      continue;
    }
    candidates.push({ name: entry.name, fullPath, mtimeMs: stat.mtimeMs, size: stat.size });
  }

  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return { candidates, pendingTemp };
}

function saveClipboardToTemp(tmpPath) {
  const platform = os.platform();
  if (platform === 'win32') {
    const psScript = [
      'Add-Type -AssemblyName System.Windows.Forms',
      'Add-Type -AssemblyName System.Drawing',
      'if (-not [System.Windows.Forms.Clipboard]::ContainsImage()) { exit 2 }',
      '$img = [System.Windows.Forms.Clipboard]::GetImage()',
      'try { $img.Save($env:GEMINI_CLIP_OUT, [System.Drawing.Imaging.ImageFormat]::Png) } finally { $img.Dispose() }',
    ].join('; ');
    try {
      execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-STA', '-Command', psScript], {
        env: { ...process.env, GEMINI_CLIP_OUT: tmpPath },
        stdio: 'ignore',
      });
      return 'clipboard:win32';
    } catch (err) {
      if (err && err.status === 2) fail('No image found in OS clipboard');
      fail(`Failed to read clipboard image on Windows: ${err.message}`);
    }
  }

  if (platform === 'darwin') {
    try {
      execFileSync('pngpaste', [tmpPath], { stdio: 'ignore' });
      return 'clipboard:pngpaste';
    } catch {
      const appleScript = [
        'set outFile to (POSIX file (system attribute "GEMINI_CLIP_OUT"))',
        'set imgData to the clipboard as «class PNGf»',
        'set fp to open for access outFile with write permission',
        'set eof fp to 0',
        'write imgData to fp',
        'close access fp',
      ].join('\n');
      try {
        execFileSync('osascript', ['-e', appleScript], {
          env: { ...process.env, GEMINI_CLIP_OUT: tmpPath },
          stdio: 'ignore',
        });
        return 'clipboard:osascript';
      } catch (err) {
        fail(`No image found in macOS clipboard (install pngpaste or copy an image first): ${err.message}`);
      }
    }
  }

  // Linux / Unix fallback
  try {
    const data = execFileSync('wl-paste', ['--type', 'image/png'], { maxBuffer: 64 * 1024 * 1024 });
    fs.writeFileSync(tmpPath, data);
    return 'clipboard:wl-paste';
  } catch {
    try {
      const data = execFileSync('xclip', ['-selection', 'clipboard', '-t', 'image/png', '-o'], {
        maxBuffer: 64 * 1024 * 1024,
      });
      fs.writeFileSync(tmpPath, data);
      return 'clipboard:xclip';
    } catch (err) {
      fail(`No image found in Linux clipboard (requires wl-paste or xclip): ${err.message}`);
    }
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.dest) fail('Missing required --dest <path>');

  if (args.fromClipboard) {
    const tmpDir = path.dirname(path.resolve(args.dest));
    fs.mkdirSync(tmpDir, { recursive: true });
    const tmpPath = path.join(tmpDir, `.gemini-clip-${Date.now()}.tmp`);
    try {
      const source = saveClipboardToTemp(tmpPath);
      const { format, bytes } = detectImageFormat(tmpPath);
      if (!format || bytes === 0) {
        fs.rmSync(tmpPath, { force: true });
        fail('Clipboard data is empty or not a valid image');
      }
      const { finalDest, extMismatch } = resolveDest(args.dest, format, args.matchExt);
      moveFileSafe(tmpPath, finalDest);
      const out = { ok: true, path: finalDest, format, bytes, source };
      if (extMismatch) out.extMismatch = true;
      console.log(JSON.stringify(out));
      return;
    } catch (err) {
      fs.rmSync(tmpPath, { force: true });
      fail(err.message || String(err));
    }
  }

  const downloadDir = path.resolve(
    args.downloadDir || process.env.GEMINI_IMAGE_DOWNLOAD_DIR || path.join(os.homedir(), 'Downloads')
  );
  if (!fs.existsSync(downloadDir)) {
    fail(`Download directory does not exist: ${downloadDir}`);
  }

  const deadline = Date.now() + args.waitSec * 1000;
  let lastError = 'No new valid image found in download directory';

  while (true) {
    const { candidates, pendingTemp } = findLatestDownload(downloadDir, args.since);
    for (const file of candidates) {
      let info;
      try {
        info = detectImageFormat(file.fullPath);
      } catch {
        continue;
      }
      if (info.format && info.bytes > 0) {
        const { finalDest, extMismatch } = resolveDest(args.dest, info.format, args.matchExt);
        moveFileSafe(file.fullPath, finalDest);
        const out = { ok: true, path: finalDest, format: info.format, bytes: info.bytes, source: file.name };
        if (extMismatch) out.extMismatch = true;
        console.log(JSON.stringify(out));
        return;
      }
      lastError = `Latest file is not a valid image (bytes=${info.bytes}): ${file.name}`;
    }

    if (Date.now() >= deadline) {
      fail(pendingTemp ? 'Download still in progress (.crdownload/.part/.tmp) after timeout' : lastError);
    }
    sleepSync(pendingTemp ? 500 : 1000);
  }
}

main();
