import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const catalogPath = path.join(ROOT, "data", "catalog.json");
const indexPath = path.join(ROOT, "index.html");
const cssPath = path.join(ROOT, "styles.css");
const jsPath = path.join(ROOT, "app.js");
const passportPath = path.join(ROOT, "GEMINI.md");

// 1. Validate catalog.json integrity
const rawCatalog = fs.readFileSync(catalogPath, "utf8");
assert(!rawCatalog.includes("googleusercontent.com"), "catalog.json must not contain expiring googleusercontent.com URLs");
assert(!rawCatalog.includes("slides-images-rt"), "catalog.json must not contain expiring slides-images-rt URLs");

const catalog = JSON.parse(rawCatalog);
assert(Array.isArray(catalog.items), "catalog.items must be an array");
assert(catalog.items.length >= 55, `Expected >= 55 items, got ${catalog.items.length}`);
assert(catalog.summary?.totalDonations > 0, "catalog.summary.totalDonations must be > 0");

let matchedDonations = 0;
for (const item of catalog.items) {
  assert(typeof item.title === "string" && item.title.length > 0, `Missing title on item ${item.id}`);
  assert(typeof item.status === "string" && item.status.length > 0, `Missing status on item ${item.id}`);
  assert(typeof item.donations?.total === "number", `Missing donations.total on item ${item.id}`);
  if (item.donationSheetName) matchedDonations++;

  assert(typeof item.poster === "string" && item.poster.length > 0, `Missing poster on item ${item.title}`);
  const posterAbs = path.join(ROOT, item.poster);
  assert(fs.existsSync(posterAbs), `Poster file missing on disk: ${item.poster}`);
  const size = fs.statSync(posterAbs).size;
  assert(size > 1000, `Poster file too small (${size} bytes): ${item.poster}`);
}
assert(matchedDonations >= 53, `Expected >= 53 matched donations, got ${matchedDonations}`);

// 2. Validate modern-web-guidance compliance & zero-emoji invariant in UI files
const html = fs.readFileSync(indexPath, "utf8");
const css = fs.readFileSync(cssPath, "utf8");
const js = fs.readFileSync(jsPath, "utf8");

assert(html.includes('closedby="any"'), 'index.html must include closedby="any" on <dialog>');
assert(css.includes("overscroll-behavior: contain"), "styles.css must enforce overscroll-behavior: contain on modal/backdrop");
assert(css.includes("@starting-style"), "styles.css must use @starting-style for top-layer dialog entry");
assert(css.includes("transition-behavior: allow-discrete"), "styles.css must use separate transition-behavior: allow-discrete");
assert(css.includes("content-visibility: auto"), "styles.css must defer below-the-fold cards with content-visibility: auto");
assert(js.includes('setAttribute("fetchpriority", "high")'), "app.js must set fetchpriority=high on LCP poster cards");

const emojiRegex = /\p{Extended_Pictographic}/u;
for (const [name, content] of [["index.html", html], ["styles.css", css], ["app.js", js]]) {
  assert(!emojiRegex.test(content), `${name} must not contain emoji characters`);
}

// 3. Validate GEMINI.md project passport (35-65 lines)
assert(fs.existsSync(passportPath), "GEMINI.md must exist");
const passportLines = fs.readFileSync(passportPath, "utf8").trim().split("\n").length;
assert(passportLines >= 35 && passportLines <= 65, `GEMINI.md must be 35-65 lines, got ${passportLines}`);

console.log(`PASS: ${catalog.items.length} items, ${matchedDonations} donations matched, all posters verified, modern-web-guidance & GEMINI.md (${passportLines} lines) valid.`);
