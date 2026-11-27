import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const CONFIG = {
  season: "Зима 2027",
  studio: "Рідний Голос",
  titlesSheetId: "1-IRh5MTv8jQ6v5-dE0cGZx06ta8PJNzBSK_CHjKiefA",
  titlesTab: "Список тайтлів",
  donationsSheetId: "1YWCgKuVtZW4cEboKxrtvvVS2ItVNtzLE0sbnAqcFJSw",
  donationsTab: "Аркуш1",
  slidesId: "15kYfzc8W0iajrgBfPBG7zcWXI-FpTMc46p9OVSNGOPk",
};

const POSTERS_DIR = path.join(ROOT, "assets", "posters");
const DATA_DIR = path.join(ROOT, "data");
const CATALOG_PATH = path.join(DATA_DIR, "catalog.json");

function runCliJson(cmd, args) {
  const stdout = execFileSync(cmd, args, {
    encoding: "utf8",
    maxBuffer: 50 * 1024 * 1024,
  });
  return JSON.parse(stdout);
}

function normalizeText(value) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[\u2018\u2019\u02BC\u2032`]/g, "'")
    .replace(/[\u201C\u201D\u00AB\u00BB\u201E"]/g, '"')
    .replace(/[\u2013\u2014\u2212-]/g, " ")
    .replace(/[.,:;!?()[\]{}…]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseUahNumber(raw) {
  if (typeof raw === "number") return raw;
  const cleaned = String(raw ?? "")
    .replace(/[^\d,.-]/g, "")
    .replace(",", ".");
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function extractUrl(cell) {
  const s = String(cell ?? "").trim();
  if (!s) return "";
  const mdMatch = s.match(/\[[^\]]*\]\((https?:\/\/[^)]+)\)/i);
  if (mdMatch) return mdMatch[1];
  const urlMatch = s.match(/https?:\/\/\S+/i);
  return urlMatch ? urlMatch[0] : "";
}

function slugify(text, fallback) {
  const map = {
    а: "a", б: "b", в: "v", г: "h", ґ: "g", д: "d", е: "e", є: "ye",
    ж: "zh", з: "z", и: "y", і: "i", ї: "yi", й: "y", к: "k", л: "l",
    м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u",
    ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ь: "", ю: "yu",
    я: "ya",
  };
  const translit = String(text ?? "")
    .toLowerCase()
    .split("")
    .map((ch) => (map[ch] !== undefined ? map[ch] : ch))
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return translit || fallback;
}

function extractMalId(malUrl) {
  const match = String(malUrl ?? "").match(/myanimelist\.net\/anime\/(\d+)/i);
  return match ? match[1] : null;
}

function extractSlideText(shape) {
  const elements = shape?.text?.textElements || [];
  return elements
    .map((t) => t.textRun?.content || "")
    .join("")
    .replace(/\r/g, "")
    .trim();
}

function extractSlideLinks(shape) {
  const elements = shape?.text?.textElements || [];
  const links = [];
  for (const el of elements) {
    const url = el.textRun?.style?.link?.url;
    if (url) links.push(url);
  }
  return links;
}

function parseSlidesData(pres) {
  const slides = pres.slides || [];
  const parsed = [];
  let donationInfo = { note: "", link: "" };

  for (let i = 0; i < slides.length; i++) {
    const slide = slides[i];
    const elements = slide.pageElements || [];

    // Slide 1 often contains donation instructions and optional Monobank link
    if (i === 1) {
      const texts = [];
      const links = [];
      for (const el of elements) {
        if (el.shape?.text) {
          const txt = extractSlideText(el.shape);
          if (txt) texts.push(txt);
          links.push(...extractSlideLinks(el.shape));
        }
      }
      donationInfo = {
        note: texts.join(" ").replace(/\s+/g, " ").trim(),
        link: links[0] || "",
      };
      continue;
    }

    if (i === 0) continue; // cover slide

    const textBoxes = elements
      .filter((el) => el.shape?.text)
      .map((el) => ({
        id: el.objectId || "",
        y: el.transform?.translateY ?? 0,
        text: extractSlideText(el.shape),
      }))
      .filter((b) => b.text && !/^❄+$/u.test(b.text.replace(/\s+/g, "")));

    const images = elements
      .filter((el) => el.image?.contentUrl)
      .map((el) => ({
        url: el.image.contentUrl,
        area:
          (el.size?.width?.magnitude || 0) *
          (el.transform?.scaleX || 1) *
          (el.size?.height?.magnitude || 0) *
          (el.transform?.scaleY || 1),
      }))
      .sort((a, b) => b.area - a.area);

    if (textBoxes.length === 0 || images.length === 0) {
      continue;
    }

    textBoxes.sort((a, b) => a.y - b.y);
    let title = "";
    let bodyBlocks = [];

    const titleBox = textBoxes.find((b) => /title/i.test(b.id));
    if (titleBox) {
      title = titleBox.text.split("\n")[0].trim();
      bodyBlocks = textBoxes.filter((b) => b !== titleBox).map((b) => b.text);
    } else {
      const firstLines = textBoxes[0].text.split("\n").map((l) => l.trim()).filter(Boolean);
      title = firstLines[0] || "";
      const restFirst = firstLines.slice(1).join("\n");
      bodyBlocks = [restFirst, ...textBoxes.slice(1).map((b) => b.text)].filter(Boolean);
    }

    const fullBody = bodyBlocks
      .join("\n")
      .replace(/❄/gu, "")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    let originalTitle = "";
    let genres = [];
    const synopsisLines = [];

    for (const line of fullBody) {
      if (/^Оригінальна назва\s*:/i.test(line)) {
        originalTitle = line.replace(/^Оригінальна назва\s*:/i, "").trim();
      } else if (/^Жанри\s*:/i.test(line)) {
        genres = line
          .replace(/^Жанри\s*:/i, "")
          .split(",")
          .map((g) => g.trim().toLowerCase())
          .filter(Boolean);
      } else {
        synopsisLines.push(line);
      }
    }

    // Check next slide for trailer
    let trailer = null;
    const nextSlide = slides[i + 1];
    if (nextSlide) {
      const videoEl = (nextSlide.pageElements || []).find((el) => el.video);
      if (videoEl?.video) {
        const v = videoEl.video;
        const source = v.source || "";
        const id = v.id || "";
        let embedUrl = "";
        if (source === "YOUTUBE" && id) {
          embedUrl = `https://www.youtube-nocookie.com/embed/${id}`;
        } else if (source === "DRIVE" && id) {
          embedUrl = `https://drive.google.com/file/d/${id}/preview`;
        } else if (v.url) {
          embedUrl = v.url;
        }
        trailer = {
          source,
          id,
          url: v.url || "",
          embedUrl,
        };
      }
    }

    parsed.push({
      slideId: slide.objectId,
      title,
      originalTitle,
      genres,
      synopsis: synopsisLines.join("\n\n"),
      posterUrl: images[0].url,
      trailer,
    });
  }

  return { items: parsed, donationInfo };
}

function parseSheet1Grid(valuesGrid, linksGrid) {
  const entries = [];
  for (let r = 0; r < valuesGrid.length; r += 3) {
    const titleRow = valuesGrid[r] || [];
    const statusRow = valuesGrid[r + 2] || [];
    const linkRow = linksGrid[r] || [];

    for (let c = 0; c < titleRow.length; c++) {
      const title = String(titleRow[c] ?? "").trim();
      if (!title) continue;
      const status = String(statusRow[c] ?? "").trim() || "Не зібрано";
      const malUrl = extractUrl(linkRow[c]);
      entries.push({
        gridRow: r,
        gridCol: c,
        title,
        status,
        malUrl,
      });
    }
  }
  return entries;
}

function parseDonationsSheet(rows) {
  let totalDonations = 0;
  let freeJar = 0;
  const entries = [];

  if (rows[0]?.[6]) {
    totalDonations = parseUahNumber(rows[0][6]);
  }
  for (const row of rows) {
    for (let c = 0; c < row.length - 1; c++) {
      if (normalizeText(row[c]) === "вільна банка") {
        freeJar = parseUahNumber(row[c + 1]);
      }
    }
  }

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r] || [];
    const name = String(row[0] ?? "").trim();
    if (!name) continue;
    entries.push({
      name,
      direct: parseUahNumber(row[1]),
      fromJar: parseUahNumber(row[2]),
      total: parseUahNumber(row[3]),
    });
  }

  return { totalDonations, freeJar, entries };
}

// Explicit aliases for short/abbreviated donation sheet names vs full catalog titles
const DONATION_ALIASES = {
  "спокійне життя": "спокійне життя хіраясумі",
  "за столом під градом куль": "одного дня за столом під градом куль",
  "новий гурман": "новий смаколик",
  "переродження у світі гри данкатсу геймер починає з нуля": "життя в ігровому світі данкатсу геймер проходить складне підземелля з нуля",
  "arcanadea": "арканадія",
  "чіхаро ти що з прибабахом": "чіхара ти що з прибабахом",
  "маркер кайданки та цивільний шлюб": "ручка коробка і цивільний шлюб",
  "ван піс нова адаптація": "ван піс",
};

function findBestMatch(targetName, candidates, getNamesFn) {
  const normTarget = normalizeText(targetName);
  const aliased = DONATION_ALIASES[normTarget] || normTarget;

  // 1. Exact normalized match on any candidate name variant
  for (const item of candidates) {
    const names = getNamesFn(item).map(normalizeText).filter(Boolean);
    if (names.some((n) => n === normTarget || n === aliased)) return item;
  }

  // 2. Prefix or substring containment (only for longer strings to avoid short-word false positives)
  for (const item of candidates) {
    const names = getNamesFn(item).map(normalizeText).filter(Boolean);
    for (const normCand of names) {
      if (
        (normCand.length >= 5 && aliased.length >= 5 && (normCand.includes(aliased) || aliased.includes(normCand))) ||
        (normCand.length >= 5 && normTarget.length >= 5 && (normCand.includes(normTarget) || normTarget.includes(normCand)))
      ) {
        return item;
      }
    }
  }

  // 3. Token overlap (containment)
  const targetTokens = aliased.split(" ").filter((t) => t.length >= 3);
  let best = null;
  let bestScore = 0;
  for (const item of candidates) {
    const candTokens = getNamesFn(item)
      .map(normalizeText)
      .join(" ")
      .split(" ")
      .filter((t) => t.length >= 3);
    if (targetTokens.length === 0 || candTokens.length === 0) continue;
    const hits = targetTokens.filter((t) => candTokens.includes(t)).length;
    const score = hits / Math.max(targetTokens.length, 1);
    if (hits >= 1 && score > bestScore && score >= 0.5) {
      bestScore = score;
      best = item;
    }
  }
  return best;
}

async function downloadPoster(url, malUrl, destPath) {
  if (url) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > 1000) {
          fs.writeFileSync(destPath, buf);
          return true;
        }
      }
    } catch {
      // fall through to Jikan fallback
    }
  }

  const malId = extractMalId(malUrl);
  if (malId) {
    try {
      const apiRes = await fetch(`https://api.jikan.moe/v4/anime/${malId}`);
      if (apiRes.ok) {
        const json = await apiRes.json();
        const imgUrl = json?.data?.images?.jpg?.large_image_url || json?.data?.images?.jpg?.image_url;
        if (imgUrl) {
          const imgRes = await fetch(imgUrl);
          if (imgRes.ok) {
            const buf = Buffer.from(await imgRes.arrayBuffer());
            if (buf.length > 1000) {
              fs.writeFileSync(destPath, buf);
              return true;
            }
          }
        }
      }
    } catch {
      // ignore
    }
  }

  return false;
}

async function main() {
  fs.mkdirSync(POSTERS_DIR, { recursive: true });
  fs.mkdirSync(DATA_DIR, { recursive: true });

  console.log("Fetching Sheet 1 (Список тайтлів)...");
  const sheet1Values = runCliJson("gsheets", [
    "readonly",
    "read",
    CONFIG.titlesSheetId,
    `'${CONFIG.titlesTab}'!A1:G40`,
    "--json",
  ]);
  const sheet1Links = runCliJson("gsheets", [
    "readonly",
    "read-links",
    CONFIG.titlesSheetId,
    `'${CONFIG.titlesTab}'!A1:G40`,
    "--json",
  ]);
  const sheet1Items = parseSheet1Grid(sheet1Values, sheet1Links);

  console.log("Fetching Sheet 2 (Донати Зима 2027)...");
  const sheet2Values = runCliJson("gsheets", [
    "readonly",
    "read",
    CONFIG.donationsSheetId,
    `'${CONFIG.donationsTab}'!A1:H120`,
    "--json",
  ]);
  const donationsData = parseDonationsSheet(sheet2Values);

  console.log("Fetching Google Slides presentation...");
  const pres = runCliJson("gslides", [
    "readonly",
    "read",
    CONFIG.slidesId,
    "--json",
  ]);
  const slidesParsed = parseSlidesData(pres);

  console.log(
    `Raw counts -> Sheet1: ${sheet1Items.length}, Sheet2: ${donationsData.entries.length}, Slides: ${slidesParsed.items.length}`
  );

  // Build unified items anchored on Sheet 1 order, enriched by Slides & Sheet 2
  const usedSlideIndexes = new Set();
  const catalogItems = [];

  for (let idx = 0; idx < sheet1Items.length; idx++) {
    const s1 = sheet1Items[idx];
    const slideMatch = findBestMatch(s1.title, slidesParsed.items, (x) => [x.title]);
    if (slideMatch) {
      usedSlideIndexes.add(slidesParsed.items.indexOf(slideMatch));
    }

    const numPrefix = String(idx + 1).padStart(2, "0");
    const slug = slugify(slideMatch?.originalTitle || s1.title, `anime-${numPrefix}`);
    const id = `${numPrefix}-${slug}`;

    catalogItems.push({
      id,
      index: idx + 1,
      gridRow: s1.gridRow,
      gridCol: s1.gridCol,
      title: s1.title,
      slideTitle: slideMatch?.title || "",
      originalTitle: slideMatch?.originalTitle || "",
      status: s1.status,
      malUrl: s1.malUrl,
      genres: slideMatch?.genres || [],
      synopsis: slideMatch?.synopsis || "",
      posterUrlSource: slideMatch?.posterUrl || "",
      poster: `assets/posters/${id}.jpg`,
      trailer: slideMatch?.trailer || null,
      donations: { direct: 0, fromJar: 0, total: 0 },
      donationSheetName: "",
    });
  }

  // Attach any slide items not found in Sheet 1 (if any)
  slidesParsed.items.forEach((sl, sIdx) => {
    if (usedSlideIndexes.has(sIdx)) return;
    const idx = catalogItems.length;
    const numPrefix = String(idx + 1).padStart(2, "0");
    const slug = slugify(sl.originalTitle || sl.title, `anime-${numPrefix}`);
    const id = `${numPrefix}-${slug}`;
    catalogItems.push({
      id,
      index: idx + 1,
      gridRow: null,
      gridCol: null,
      title: sl.title,
      slideTitle: sl.title,
      originalTitle: sl.originalTitle,
      status: "Не зібрано",
      malUrl: "",
      genres: sl.genres,
      synopsis: sl.synopsis,
      posterUrlSource: sl.posterUrl,
      poster: `assets/posters/${id}.jpg`,
      trailer: sl.trailer,
      donations: { direct: 0, fromJar: 0, total: 0 },
      donationSheetName: "",
    });
  });

  // Match donations from Sheet 2 (prevent overwriting already-matched items)
  const unmatchedDonations = [];
  const availableForDonation = [...catalogItems];
  for (const d of donationsData.entries) {
    const match = findBestMatch(
      d.name,
      availableForDonation,
      (x) => [x.title, x.slideTitle, x.originalTitle]
    );
    if (match) {
      match.donations = {
        direct: d.direct,
        fromJar: d.fromJar,
        total: d.total,
      };
      match.donationSheetName = d.name;
      availableForDonation.splice(availableForDonation.indexOf(match), 1);
    } else {
      unmatchedDonations.push(d);
    }
  }

  // Download posters locally (skip re-downloading if valid file already exists unless --force)
  const forcePosters = process.argv.includes("--force");
  let downloaded = 0;
  let cached = 0;
  const missingPosters = [];

  for (const item of catalogItems) {
    const dest = path.join(ROOT, item.poster);
    if (!forcePosters && fs.existsSync(dest) && fs.statSync(dest).size > 1000) {
      cached++;
    } else {
      const ok = await downloadPoster(item.posterUrlSource, item.malUrl, dest);
      if (ok) {
        downloaded++;
      } else {
        missingPosters.push(item.title);
        item.poster = "";
      }
    }
    delete item.posterUrlSource;
  }

  const catalog = {
    season: CONFIG.season,
    studio: CONFIG.studio,
    updatedAt: new Date().toISOString(),
    sheets: {
      titlesSheetId: CONFIG.titlesSheetId,
      donationsSheetId: CONFIG.donationsSheetId,
      slidesId: CONFIG.slidesId,
    },
    donationInfo: slidesParsed.donationInfo,
    summary: {
      totalDonations: donationsData.totalDonations,
      freeJar: donationsData.freeJar,
    },
    items: catalogItems,
  };

  fs.writeFileSync(CATALOG_PATH, JSON.stringify(catalog, null, 2), "utf8");

  console.log("\n=== MERGE REPORT ===");
  console.log(`Total catalog items: ${catalogItems.length}`);
  console.log(`With slides metadata: ${catalogItems.filter((x) => x.originalTitle || x.synopsis).length}`);
  console.log(`With trailers: ${catalogItems.filter((x) => x.trailer?.embedUrl).length}`);
  console.log(`With donations matched: ${catalogItems.filter((x) => x.donationSheetName).length}/${donationsData.entries.length}`);
  console.log(`Posters -> downloaded: ${downloaded}, cached: ${cached}, missing: ${missingPosters.length}`);
  if (unmatchedDonations.length > 0) {
    console.log("Unmatched donations:", unmatchedDonations.map((u) => u.name));
  }
  if (missingPosters.length > 0) {
    console.log("Missing posters:", missingPosters);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
