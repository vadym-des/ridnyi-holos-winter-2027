const CATALOG_URL = "data/catalog.json";

const STATUS_ORDER = new Map([
  ["Озвучуємо", 0],
  ["Перекладаємо", 1],
  ["Не зібрано", 2],
]);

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

const state = {
  catalog: null,
  items: [],
  summary: { totalDonations: 0, freeJar: 0 },
  search: "",
  status: "all",
  genre: "all",
  sort: "donations",
  view: "grid",
  syncMode: "loading",
  lastSyncAt: null,
};

const els = {
  refreshBtn: document.getElementById("refreshBtn"),
  donateJarBtn: document.getElementById("donateJarBtn"),
  linkTitlesSheet: document.getElementById("linkTitlesSheet"),
  linkDonationsSheet: document.getElementById("linkDonationsSheet"),
  linkSlides: document.getElementById("linkSlides"),
  syncStatus: document.getElementById("syncStatus"),
  syncStatusText: document.getElementById("syncStatusText"),
  kpiTotal: document.getElementById("kpiTotal"),
  kpiJar: document.getElementById("kpiJar"),
  kpiProgress: document.getElementById("kpiProgress"),
  kpiProgressHint: document.getElementById("kpiProgressHint"),
  searchInput: document.getElementById("searchInput"),
  genreSelect: document.getElementById("genreSelect"),
  sortSelect: document.getElementById("sortSelect"),
  viewGridBtn: document.getElementById("viewGridBtn"),
  viewTableBtn: document.getElementById("viewTableBtn"),
  statusFilters: document.getElementById("statusFilters"),
  resultsMeta: document.getElementById("resultsMeta"),
  catalogGrid: document.getElementById("catalogGrid"),
  catalogTableWrap: document.getElementById("catalogTableWrap"),
  catalogTableBody: document.getElementById("catalogTableBody"),
  emptyState: document.getElementById("emptyState"),
  resetFiltersBtn: document.getElementById("resetFiltersBtn"),
  donationNote: document.getElementById("donationNote"),
  dialog: document.getElementById("animeDialog"),
  dialogCloseBtn: document.getElementById("dialogCloseBtn"),
  dialogPoster: document.getElementById("dialogPoster"),
  dialogStatusBadge: document.getElementById("dialogStatusBadge"),
  dialogDirect: document.getElementById("dialogDirect"),
  dialogJar: document.getElementById("dialogJar"),
  dialogTotal: document.getElementById("dialogTotal"),
  dialogMalLink: document.getElementById("dialogMalLink"),
  dialogTitle: document.getElementById("dialogTitle"),
  dialogOriginalTitle: document.getElementById("dialogOriginalTitle"),
  dialogGenres: document.getElementById("dialogGenres"),
  dialogSynopsis: document.getElementById("dialogSynopsis"),
  dialogTrailerBlock: document.getElementById("dialogTrailerBlock"),
  dialogTrailerIframe: document.getElementById("dialogTrailerIframe"),
};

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

function formatUah(amount) {
  const value = Number.isFinite(amount) ? amount : 0;
  return `${new Intl.NumberFormat("uk-UA", {
    minimumFractionDigits: value % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value)} грн`;
}

function parseUahNumber(cell) {
  if (!cell) return 0;
  if (typeof cell.v === "number" && Number.isFinite(cell.v)) return cell.v;
  const raw = String(cell.v ?? cell.f ?? "")
    .replace(/[^\d,.-]/g, "")
    .replace(",", ".");
  const parsed = Number.parseFloat(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function statusClass(status) {
  const s = normalizeText(status);
  if (s.includes("озвуч")) return "status-dub";
  if (s.includes("переклад")) return "status-trans";
  return "status-none";
}

function parseGvizResponse(text) {
  const match = text.match(/google\.visualization\.Query\.setResponse\(([\s\S]*)\);?\s*$/);
  if (!match) throw new Error("Unexpected gviz response");
  return JSON.parse(match[1]);
}

async function fetchSheetGviz(sheetId) {
  const url = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:json&gid=0&headers=0&t=${Date.now()}`;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return parseGvizResponse(await res.text());
}

function extractLiveStatuses(table) {
  const rows = table?.rows || [];
  const statusMap = new Map();
  const isStatusCell = (val) => /^(озвучуємо|перекладаємо|не зібрано)$/i.test(String(val ?? "").trim());

  let lastTitleRow = null;
  for (const row of rows) {
    const cells = (row.c || []).map((c) => String(c?.v ?? "").trim());
    const nonEmpty = cells.filter(Boolean);
    if (nonEmpty.length === 0) continue;

    const statusHits = nonEmpty.filter(isStatusCell).length;
    if (statusHits >= 2 && lastTitleRow) {
      for (let c = 0; c < lastTitleRow.length; c++) {
        const title = lastTitleRow[c];
        const status = cells[c];
        if (title && status) {
          statusMap.set(normalizeText(title), status);
        }
      }
      lastTitleRow = null;
    } else if (statusHits === 0) {
      lastTitleRow = cells;
    }
  }
  return statusMap;
}

function extractLiveDonations(table) {
  const rows = table?.rows || [];
  let totalDonations = null;
  let freeJar = null;
  const entries = [];

  if (rows[0]?.c?.[6]) {
    totalDonations = parseUahNumber(rows[0].c[6]);
  }

  for (let r = 0; r < rows.length; r++) {
    const cells = rows[r]?.c || [];
    for (let c = 0; c < cells.length - 1; c++) {
      if (normalizeText(cells[c]?.v) === "вільна банка") {
        freeJar = parseUahNumber(cells[c + 1]);
      }
    }
    if (r === 0) continue;
    const name = String(cells[0]?.v ?? "").trim();
    if (!name || normalizeText(name) === "назва") continue;
    entries.push({
      name,
      direct: parseUahNumber(cells[1]),
      fromJar: parseUahNumber(cells[2]),
      total: parseUahNumber(cells[3]),
    });
  }

  return { totalDonations, freeJar, entries };
}

function matchDonationEntry(targetName, candidates) {
  const normTarget = normalizeText(targetName);
  const aliased = DONATION_ALIASES[normTarget] || normTarget;

  for (const item of candidates) {
    const variants = [item.donationSheetName, item.title, item.slideTitle, item.originalTitle]
      .map(normalizeText)
      .filter(Boolean);
    if (variants.some((v) => v === normTarget || v === aliased)) return item;
  }

  for (const item of candidates) {
    const variants = [item.title, item.slideTitle]
      .map(normalizeText)
      .filter((v) => v.length >= 5);
    if (
      aliased.length >= 5 &&
      variants.some((v) => v.includes(aliased) || aliased.includes(v))
    ) {
      return item;
    }
  }
  return null;
}

async function syncLiveSheets() {
  if (!state.catalog?.sheets) return;
  setSyncStatus("syncing", "Синхронізація з Google Таблицями...");

  try {
    const { titlesSheetId, donationsSheetId } = state.catalog.sheets;
    const [titlesGviz, donationsGviz] = await Promise.all([
      fetchSheetGviz(titlesSheetId),
      fetchSheetGviz(donationsSheetId),
    ]);

    const statusMap = extractLiveStatuses(titlesGviz.table);
    const liveDonations = extractLiveDonations(donationsGviz.table);

    for (const item of state.items) {
      const nextStatus = statusMap.get(normalizeText(item.title));
      if (nextStatus) {
        item.status = nextStatus;
      }
    }

    if (liveDonations.entries.length > 0) {
      const available = [...state.items];
      for (const d of liveDonations.entries) {
        const match = matchDonationEntry(d.name, available);
        if (match) {
          match.donations = {
            direct: d.direct,
            fromJar: d.fromJar,
            total: d.total,
          };
          available.splice(available.indexOf(match), 1);
        }
      }
    }

    if (liveDonations.totalDonations !== null) {
      state.summary.totalDonations = liveDonations.totalDonations;
    }
    if (liveDonations.freeJar !== null) {
      state.summary.freeJar = liveDonations.freeJar;
    }

    state.lastSyncAt = new Date();
    const timeStr = state.lastSyncAt.toLocaleTimeString("uk-UA", {
      hour: "2-digit",
      minute: "2-digit",
    });
    setSyncStatus("live", `Наживо з Google Таблиць (${timeStr})`);
    renderAll();
  } catch {
    const snapDate = state.catalog?.updatedAt
      ? new Date(state.catalog.updatedAt).toLocaleDateString("uk-UA")
      : "";
    setSyncStatus("fallback", `Локальний знімок${snapDate ? ` від ${snapDate}` : ""}`);
  }
}

function setSyncStatus(mode, text) {
  state.syncMode = mode;
  els.syncStatus.classList.remove("is-live", "is-fallback");
  if (mode === "live") els.syncStatus.classList.add("is-live");
  if (mode === "fallback") els.syncStatus.classList.add("is-fallback");

  const icon = els.refreshBtn.querySelector("svg");
  if (icon) icon.classList.toggle("is-spinning", mode === "syncing");
  els.syncStatusText.textContent = text;
}

function getFilteredItems() {
  const q = normalizeText(state.search);

  const filtered = state.items.filter((item) => {
    if (state.status !== "all" && item.status !== state.status) return false;
    if (state.genre !== "all" && !item.genres.includes(state.genre)) return false;
    if (q) {
      const hay = normalizeText(
        `${item.title} ${item.slideTitle} ${item.originalTitle} ${item.synopsis} ${item.genres.join(" ")}`
      );
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (state.sort === "donations") {
      const diff = (b.donations?.total || 0) - (a.donations?.total || 0);
      if (diff !== 0) return diff;
      return a.index - b.index;
    }
    if (state.sort === "status") {
      const sa = STATUS_ORDER.get(a.status) ?? 9;
      const sb = STATUS_ORDER.get(b.status) ?? 9;
      if (sa !== sb) return sa - sb;
      return (b.donations?.total || 0) - (a.donations?.total || 0);
    }
    if (state.sort === "alpha") {
      return a.title.localeCompare(b.title, "uk");
    }
    return a.index - b.index;
  });

  return filtered;
}

function renderKpis() {
  const total = state.items.length;
  const dubbing = state.items.filter((i) => i.status === "Озвучуємо").length;
  const translating = state.items.filter((i) => i.status === "Перекладаємо").length;

  els.kpiTotal.textContent = formatUah(state.summary.totalDonations);
  els.kpiJar.textContent = formatUah(state.summary.freeJar);
  els.kpiProgress.textContent = `${dubbing + translating} / ${total}`;
  els.kpiProgressHint.textContent = `${dubbing} озвучуємо, ${translating} перекладаємо`;
}

function renderStatusFilters() {
  const counts = {
    all: state.items.length,
    "Озвучуємо": state.items.filter((i) => i.status === "Озвучуємо").length,
    "Перекладаємо": state.items.filter((i) => i.status === "Перекладаємо").length,
    "Не зібрано": state.items.filter((i) => i.status === "Не зібрано").length,
  };

  const options = [
    { key: "all", label: "Усі" },
    { key: "Озвучуємо", label: "Озвучуємо" },
    { key: "Перекладаємо", label: "Перекладаємо" },
    { key: "Не зібрано", label: "Не зібрано" },
  ];

  els.statusFilters.replaceChildren();
  for (const opt of options) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `status-pill${state.status === opt.key ? " is-active" : ""}`;
    btn.setAttribute("aria-pressed", String(state.status === opt.key));
    btn.addEventListener("click", () => {
      state.status = opt.key;
      renderAll();
    });

    const labelSpan = document.createElement("span");
    labelSpan.textContent = opt.label;
    const countSpan = document.createElement("span");
    countSpan.className = "pill-count tabular-nums";
    countSpan.textContent = String(counts[opt.key] ?? 0);

    btn.append(labelSpan, countSpan);
    els.statusFilters.appendChild(btn);
  }
}

function populateGenresSelect() {
  const current = state.genre;
  const genresSet = new Set();
  for (const item of state.items) {
    for (const g of item.genres || []) genresSet.add(g);
  }
  const sorted = [...genresSet].sort((a, b) => a.localeCompare(b, "uk"));

  els.genreSelect.replaceChildren();
  const allOpt = document.createElement("option");
  allOpt.value = "all";
  allOpt.textContent = "Усі жанри";
  els.genreSelect.appendChild(allOpt);

  for (const g of sorted) {
    const opt = document.createElement("option");
    opt.value = g;
    opt.textContent = g.charAt(0).toUpperCase() + g.slice(1);
    els.genreSelect.appendChild(opt);
  }

  els.genreSelect.value = sorted.includes(current) ? current : "all";
}

function createCardElement(item, renderIndex) {
  const article = document.createElement("article");
  article.className = "anime-card";

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "card-trigger";
  trigger.addEventListener("click", () => openAnimeModal(item));

  const posterWrap = document.createElement("div");
  posterWrap.className = "card-poster-wrap";

  if (item.poster) {
    const img = document.createElement("img");
    img.src = item.poster;
    img.alt = item.title;
    img.width = 300;
    img.height = 450;
    img.decoding = "async";
    // Elevate priority ONLY on first 2 critical cards without loading="lazy"
    if (renderIndex < 2) {
      img.setAttribute("fetchpriority", "high");
    } else {
      img.loading = "lazy";
    }
    posterWrap.appendChild(img);
  }

  const badges = document.createElement("div");
  badges.className = "card-top-badges";

  const statusBadge = document.createElement("span");
  statusBadge.className = `status-badge ${statusClass(item.status)}`;
  statusBadge.textContent = item.status;
  badges.appendChild(statusBadge);

  if (item.trailer?.embedUrl) {
    const trailerChip = document.createElement("span");
    trailerChip.className = "trailer-chip";
    trailerChip.textContent = "Трейлер";
    badges.appendChild(trailerChip);
  }

  posterWrap.appendChild(badges);

  const body = document.createElement("div");
  body.className = "card-body";

  const titleEl = document.createElement("h2");
  titleEl.className = "card-title";
  titleEl.textContent = item.title;
  body.appendChild(titleEl);

  if (item.originalTitle) {
    const origEl = document.createElement("p");
    origEl.className = "card-original";
    origEl.textContent = item.originalTitle;
    body.appendChild(origEl);
  }

  if (item.genres?.length) {
    const genresWrap = document.createElement("div");
    genresWrap.className = "card-genres";
    for (const g of item.genres.slice(0, 3)) {
      const tag = document.createElement("span");
      tag.className = "genre-tag";
      tag.textContent = g;
      genresWrap.appendChild(tag);
    }
    body.appendChild(genresWrap);
  }

  const footer = document.createElement("div");
  footer.className = "card-footer";

  const donLabel = document.createElement("span");
  donLabel.className = "donation-label";
  donLabel.textContent = "Зібрано";

  const donAmount = document.createElement("strong");
  const total = item.donations?.total || 0;
  donAmount.className = `donation-amount tabular-nums${total === 0 ? " is-zero" : ""}`;
  donAmount.textContent = formatUah(total);

  footer.append(donLabel, donAmount);
  body.appendChild(footer);

  trigger.append(posterWrap, body);
  article.appendChild(trigger);
  return article;
}

function createTableRow(item) {
  const tr = document.createElement("tr");

  const tdTitle = document.createElement("td");
  const titleWrap = document.createElement("div");
  titleWrap.className = "table-title-cell";
  if (item.poster) {
    const thumb = document.createElement("img");
    thumb.className = "table-thumb";
    thumb.src = item.poster;
    thumb.alt = "";
    thumb.width = 38;
    thumb.height = 56;
    thumb.loading = "lazy";
    thumb.decoding = "async";
    titleWrap.appendChild(thumb);
  }
  const textCol = document.createElement("div");
  const mainName = document.createElement("div");
  mainName.className = "table-title-main";
  mainName.textContent = item.title;
  textCol.appendChild(mainName);
  if (item.originalTitle) {
    const subName = document.createElement("div");
    subName.className = "table-title-sub";
    subName.textContent = item.originalTitle;
    textCol.appendChild(subName);
  }
  titleWrap.appendChild(textCol);
  tdTitle.appendChild(titleWrap);

  const tdStatus = document.createElement("td");
  const badge = document.createElement("span");
  badge.className = `status-badge ${statusClass(item.status)}`;
  badge.textContent = item.status;
  tdStatus.appendChild(badge);

  const tdGenres = document.createElement("td");
  tdGenres.textContent = (item.genres || []).join(", ") || "—";

  const tdDirect = document.createElement("td");
  tdDirect.className = "num-col tabular-nums";
  tdDirect.textContent = formatUah(item.donations?.direct || 0);

  const tdJar = document.createElement("td");
  tdJar.className = "num-col tabular-nums";
  tdJar.textContent = formatUah(item.donations?.fromJar || 0);

  const tdTotal = document.createElement("td");
  tdTotal.className = "num-col tabular-nums";
  const strongTotal = document.createElement("strong");
  strongTotal.textContent = formatUah(item.donations?.total || 0);
  tdTotal.appendChild(strongTotal);

  const tdAction = document.createElement("td");
  const openBtn = document.createElement("button");
  openBtn.type = "button";
  openBtn.className = "table-action-btn";
  openBtn.textContent = "Детальніше";
  openBtn.addEventListener("click", () => openAnimeModal(item));
  tdAction.appendChild(openBtn);

  tr.append(tdTitle, tdStatus, tdGenres, tdDirect, tdJar, tdTotal, tdAction);
  return tr;
}

function renderCatalog() {
  const list = getFilteredItems();
  els.resultsMeta.textContent = `Показано: ${list.length} з ${state.items.length}`;

  const isEmpty = list.length === 0;
  els.emptyState.classList.toggle("hidden", !isEmpty);
  els.catalogGrid.classList.toggle("hidden", isEmpty || state.view !== "grid");
  els.catalogTableWrap.classList.toggle("hidden", isEmpty || state.view !== "table");

  if (isEmpty) {
    els.catalogGrid.replaceChildren();
    els.catalogTableBody.replaceChildren();
    return;
  }

  if (state.view === "grid") {
    const frag = document.createDocumentFragment();
    list.forEach((item, idx) => frag.appendChild(createCardElement(item, idx)));
    els.catalogGrid.replaceChildren(frag);
  } else {
    const frag = document.createDocumentFragment();
    list.forEach((item) => frag.appendChild(createTableRow(item)));
    els.catalogTableBody.replaceChildren(frag);
  }
}

function renderAll() {
  renderKpis();
  renderStatusFilters();
  renderCatalog();
}

/* Top-Layer Dialog Animation & Light-Dismiss Fallbacks (modern-web-guidance) */
let supportsDisplayTransition;
function canTransitionDisplay() {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (!window.CSS?.supports?.("transition-behavior", "allow-discrete") || !document.body) {
    return false;
  }
  const probe = document.createElement("div");
  probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = "none";
  supportsDisplayTransition = getComputedStyle(probe).display === "block";
  probe.remove();
  return supportsDisplayTransition;
}

function supportsTopLayerExit() {
  return window.CSS?.supports?.("overlay", "auto") && canTransitionDisplay();
}

async function closeTopLayer(dialogEl) {
  if (!dialogEl.open) return;
  if (!supportsTopLayerExit()) {
    dialogEl.setAttribute("data-closing", "");
    const animations = dialogEl.getAnimations({ subtree: true });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 2000)),
      ]);
    }
    if (!dialogEl.hasAttribute("data-closing")) return;
    dialogEl.removeAttribute("data-closing");
  }
  dialogEl.close();
}

function setupDialogControls() {
  const { dialog } = els;

  els.dialogCloseBtn.addEventListener("click", () => closeTopLayer(dialog));

  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeTopLayer(dialog);
  });

  // Clear trailer playback immediately when dialog closes
  dialog.addEventListener("close", () => {
    dialog.removeAttribute("data-closing");
    els.dialogTrailerIframe.src = "";
  });

  // Fallback for browsers without closedby="any" support (e.g., Safari)
  if (!("closedBy" in HTMLDialogElement.prototype)) {
    dialog.addEventListener("click", (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const isDialogContent =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (isDialogContent) return;
      closeTopLayer(dialog);
    });
  }
}

function openAnimeModal(item) {
  els.dialog.removeAttribute("data-closing");

  els.dialogTitle.textContent = item.title;
  els.dialogOriginalTitle.textContent = item.originalTitle || "";
  els.dialogOriginalTitle.classList.toggle("hidden", !item.originalTitle);

  els.dialogPoster.src = item.poster || "";
  els.dialogPoster.alt = item.title;

  els.dialogStatusBadge.className = `status-badge ${statusClass(item.status)}`;
  els.dialogStatusBadge.textContent = item.status;

  els.dialogDirect.textContent = formatUah(item.donations?.direct || 0);
  els.dialogJar.textContent = formatUah(item.donations?.fromJar || 0);
  els.dialogTotal.textContent = formatUah(item.donations?.total || 0);

  if (item.malUrl) {
    els.dialogMalLink.href = item.malUrl;
    els.dialogMalLink.classList.remove("hidden");
  } else {
    els.dialogMalLink.classList.add("hidden");
  }

  els.dialogGenres.replaceChildren();
  for (const g of item.genres || []) {
    const chip = document.createElement("span");
    chip.className = "genre-tag";
    chip.textContent = g;
    els.dialogGenres.appendChild(chip);
  }

  els.dialogSynopsis.textContent =
    item.synopsis || "Опис поки що відсутній у презентації.";

  if (item.trailer?.embedUrl) {
    els.dialogTrailerBlock.classList.remove("hidden");
    els.dialogTrailerIframe.src = item.trailer.embedUrl;
  } else {
    els.dialogTrailerBlock.classList.add("hidden");
    els.dialogTrailerIframe.src = "";
  }

  els.dialog.scrollTop = 0;
  els.dialog.showModal();
}

function bindEvents() {
  els.searchInput.addEventListener("input", (e) => {
    state.search = e.target.value;
    renderCatalog();
  });

  els.genreSelect.addEventListener("change", (e) => {
    state.genre = e.target.value;
    renderCatalog();
  });

  els.sortSelect.addEventListener("change", (e) => {
    state.sort = e.target.value;
    renderCatalog();
  });

  els.viewGridBtn.addEventListener("click", () => {
    state.view = "grid";
    els.viewGridBtn.classList.add("is-active");
    els.viewTableBtn.classList.remove("is-active");
    els.viewGridBtn.setAttribute("aria-pressed", "true");
    els.viewTableBtn.setAttribute("aria-pressed", "false");
    renderCatalog();
  });

  els.viewTableBtn.addEventListener("click", () => {
    state.view = "table";
    els.viewTableBtn.classList.add("is-active");
    els.viewGridBtn.classList.remove("is-active");
    els.viewTableBtn.setAttribute("aria-pressed", "true");
    els.viewGridBtn.setAttribute("aria-pressed", "false");
    renderCatalog();
  });

  els.resetFiltersBtn.addEventListener("click", () => {
    state.search = "";
    state.status = "all";
    state.genre = "all";
    els.searchInput.value = "";
    els.genreSelect.value = "all";
    renderAll();
  });

  els.refreshBtn.addEventListener("click", () => {
    syncLiveSheets();
  });
}

async function init() {
  setupDialogControls();
  bindEvents();

  try {
    const res = await fetch(CATALOG_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const catalog = await res.json();

    state.catalog = catalog;
    state.items = catalog.items || [];
    state.summary = {
      totalDonations: catalog.summary?.totalDonations || 0,
      freeJar: catalog.summary?.freeJar || 0,
    };

    if (catalog.sheets) {
      els.linkTitlesSheet.href = `https://docs.google.com/spreadsheets/d/${catalog.sheets.titlesSheetId}/edit`;
      els.linkDonationsSheet.href = `https://docs.google.com/spreadsheets/d/${catalog.sheets.donationsSheetId}/edit`;
      els.linkSlides.href = `https://docs.google.com/presentation/d/${catalog.sheets.slidesId}/edit`;
    }

    if (catalog.donationInfo?.link) {
      els.donateJarBtn.href = catalog.donationInfo.link;
      els.donateJarBtn.classList.remove("hidden");
    }
    if (catalog.donationInfo?.note) {
      els.donationNote.textContent = catalog.donationInfo.note;
    }

    populateGenresSelect();
    renderAll();
    await syncLiveSheets();
  } catch (err) {
    setSyncStatus("fallback", "Не вдалося завантажити каталог");
    console.error(err);
  }
}

init();
