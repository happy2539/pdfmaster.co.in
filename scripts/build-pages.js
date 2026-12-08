#!/usr/bin/env node
/**
 * Cloudflare Pages static assembly & validation script for PDFMaster.
 * Builds a clean `dist/` directory containing strictly public site assets,
 * enforces Cloudflare Pages limits on `_redirects` and `_headers`, and verifies
 * `sw.js` precache integrity against the built output.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const ROOT_DIR = path.resolve(__dirname, "..");
const DIST_DIR = path.join(ROOT_DIR, "dist");

const PUBLIC_ROOT_FILES = new Set([
  "ads.txt",
  "manifest.json",
  "robots.txt",
  "sitemap.xml",
  "sw.js",
  "_headers",
  "_redirects",
]);

const PUBLIC_DIRS = ["assets", "css", "js"];

function copyDirFiltered(srcDir, dstDir, shouldSkip) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (shouldSkip && shouldSkip(srcPath, entry)) continue;
    if (entry.isDirectory()) {
      copyDirFiltered(srcPath, dstPath, shouldSkip);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function resolveDistTarget(urlPath) {
  if (urlPath === "/") return fs.existsSync(path.join(DIST_DIR, "index.html"));
  const rel = urlPath.replace(/^\/+/, "");
  return (
    fs.existsSync(path.join(DIST_DIR, rel)) ||
    fs.existsSync(path.join(DIST_DIR, `${rel}.html`)) ||
    fs.existsSync(path.join(DIST_DIR, rel, "index.html"))
  );
}

function validateSwPrecache() {
  const swSrc = fs.readFileSync(path.join(DIST_DIR, "sw.js"), "utf8");
  const match = swSrc.match(/const PRECACHE_URLS = \[([\s\S]*?)\];/);
  if (!match) throw new Error("Could not locate PRECACHE_URLS in dist/sw.js");
  const urls = [...match[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const missing = urls.filter((u) => !resolveDistTarget(u));
  if (missing.length) {
    throw new Error(`Missing sw.js precache asset(s) in dist/: ${missing.join(", ")}`);
  }
  return urls.length;
}

function validateRedirects() {
  const raw = fs.readFileSync(path.join(DIST_DIR, "_redirects"), "utf8");
  let staticCount = 0;
  let dynamicCount = 0;
  const seen = new Map();
  const lines = raw.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith("#")) continue;
    if (line.length > 1000) {
      throw new Error(`_redirects line ${i + 1} exceeds 1000-character limit`);
    }
    const parts = line.split(/\s+/);
    if (parts.length !== 3) {
      throw new Error(`Malformed _redirects line ${i + 1}: ${line}`);
    }
    const [src, dst, code] = parts;
    if (!/^(301|302|303|307|308)$/.test(code)) {
      throw new Error(`Unsupported Cloudflare Pages redirect code on line ${i + 1}: ${code}`);
    }
    if (!src.startsWith("/")) {
      throw new Error(`_redirects source must start with / on line ${i + 1}: ${src}`);
    }
    if (seen.has(src)) {
      throw new Error(`Duplicate _redirects source on line ${i + 1}: ${src}`);
    }
    if (src === dst) {
      throw new Error(`Redirect loop on line ${i + 1}: ${src}`);
    }
    if (!dst.startsWith("https://") && !resolveDistTarget(dst)) {
      throw new Error(`Missing _redirects target in dist/ on line ${i + 1}: ${dst}`);
    }
    seen.set(src, dst);
    if (src.includes("*") || src.includes(":")) {
      dynamicCount++;
    } else {
      staticCount++;
    }
  }

  for (const [src, dst] of seen.entries()) {
    if (seen.has(dst)) {
      throw new Error(`Redirect chain detected: ${src} -> ${dst} -> ${seen.get(dst)}`);
    }
  }
  if (staticCount > 2000 || dynamicCount > 100) {
    throw new Error(`_redirects limit exceeded (static=${staticCount}, dynamic=${dynamicCount})`);
  }
  return { staticCount, dynamicCount };
}

function validateHeaders() {
  const raw = fs.readFileSync(path.join(DIST_DIR, "_headers"), "utf8");
  const lines = raw.split(/\r?\n/);
  let blockCount = 0;
  let maxLen = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      blockCount++;
    } else {
      if (line.length > maxLen) maxLen = line.length;
      if (line.length >= 2000) {
        throw new Error(`_headers line ${i + 1} reaches/exceeds 2000-character limit (${line.length})`);
      }
    }
  }
  if (blockCount > 100) {
    throw new Error(`_headers rule block limit exceeded (${blockCount} > 100)`);
  }
  return { blockCount, maxLen };
}

function main() {
  fs.rmSync(DIST_DIR, { recursive: true, force: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });

  // 1. Copy root *.html and whitelisted public metadata files
  let rootFilesCopied = 0;
  for (const entry of fs.readdirSync(ROOT_DIR, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (entry.name.endsWith(".html") || PUBLIC_ROOT_FILES.has(entry.name)) {
      fs.copyFileSync(path.join(ROOT_DIR, entry.name), path.join(DIST_DIR, entry.name));
      rootFilesCopied++;
    }
  }

  // 2. Copy static asset folders
  for (const dirName of PUBLIC_DIRS) {
    const src = path.join(ROOT_DIR, dirName);
    if (fs.existsSync(src)) {
      copyDirFiltered(src, path.join(DIST_DIR, dirName));
    }
  }

  // 3. Copy blog/ while promoting blog/index.html -> dist/blog.html so Cloudflare Pages
  //    serves /blog without a trailing slash (matching canonical & sitemap.xml).
  const blogSrc = path.join(ROOT_DIR, "blog");
  if (fs.existsSync(blogSrc)) {
    copyDirFiltered(blogSrc, path.join(DIST_DIR, "blog"), (srcPath, entry) => {
      if (entry.isDirectory() && entry.name === "sample") return true;
      if (srcPath === path.join(blogSrc, "index.html")) return true;
      return false;
    });
    const blogIndexSrc = path.join(blogSrc, "index.html");
    if (fs.existsSync(blogIndexSrc)) {
      fs.copyFileSync(blogIndexSrc, path.join(DIST_DIR, "blog.html"));
      const distRedirectsPath = path.join(DIST_DIR, "_redirects");
      const currentRedirects = fs.readFileSync(distRedirectsPath, "utf8");
      if (!/^\/blog\/index\.html\s+/m.test(currentRedirects)) {
        fs.writeFileSync(
          distRedirectsPath,
          `${currentRedirects.trimEnd()}\n/blog/index.html /blog 301\n`,
          "utf8",
        );
      }
    }
  }

  // 4. Verify non-public files are absent from dist/
  for (const forbidden of [
    "download_local_assets.py",
    "README.md",
    "PROJECT_STANDARDS.md",
    "vercel.json",
    "wrangler.jsonc",
    "CNAME",
    ".gitignore",
    "scripts",
    "tests",
    "testing-bot",
    "module",
  ]) {
    if (fs.existsSync(path.join(DIST_DIR, forbidden))) {
      throw new Error(`Non-public entry leaked into dist/: ${forbidden}`);
    }
  }

  // 5. Run strict Cloudflare Pages + PWA checks on built dist/
  const precacheCount = validateSwPrecache();
  const redirectStats = validateRedirects();
  const headerStats = validateHeaders();

  console.log(
    `[build-pages] dist/ ready: ${rootFilesCopied} root files, ` +
      `${precacheCount} SW precache URLs verified, ` +
      `${redirectStats.staticCount} static + ${redirectStats.dynamicCount} dynamic redirects, ` +
      `${headerStats.blockCount} header blocks (max line ${headerStats.maxLen} chars).`,
  );
}

main();
