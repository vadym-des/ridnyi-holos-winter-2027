# Паспорт проєкту: Зима 2027 — Рідний Голос

## 📌 Паспорт та Стек
- **Призначення:** Єдина адаптивна веб-оболонка (ПК, планшет, смартфон) для каталогу аніме-озвучення студії «Рідний Голос» (сезон Зима 2027), що об'єднує дві Google Таблиці та презентацію Google Slides на одній сторінці.
- **Стек:** Статичний HTML5 + CSS3 + Vanilla ESM JS (0 npm-залежностей), Node.js скрипт синхронізації (`scripts/sync_data.mjs`), клієнтський live-синк через Google Sheets `gviz` JSON API.
- **Джерела даних:**
  - Таблиця тайтлів (`Список тайтлів`): `1-IRh5MTv8jQ6v5-dE0cGZx06ta8PJNzBSK_CHjKiefA`
  - Таблиця донатів (`Аркуш1`): `1YWCgKuVtZW4cEboKxrtvvVS2ItVNtzLE0sbnAqcFJSw`
  - Презентація Google Slides: `15kYfzc8W0iajrgBfPBG7zcWXI-FpTMc46p9OVSNGOPk`
- **Деплой:** GitHub Pages або Cloudflare Pages (статичні файли з кореня проєкту).

## 🗺️ Карта файлів
- `index.html` — семантична розмітка дашборда, фільтрів і нативної модалки `<dialog id="animeDialog">`.
- `styles.css` — тема Obsidian Winter Slate, адаптивна CSS Grid сітка, top-layer анімації та scroll containment.
- `app.js` — рендер сітки й таблиці, пошук/фільтрація/сортування, живий `gviz`-синк із Google Таблиць, контролер `<dialog>` із фолбеками.
- `scripts/sync_data.mjs` — витягує тайтли, статуси, донати, описи, жанри, трейлери й локальні постери через `gsheets` / `gslides` CLI у `data/catalog.json` та `assets/posters/`.
- `data/catalog.json` — змерджений локальний знімок сезону (миттєвий старт і офлайн-фолбек).
- `assets/posters/` — локальні JPG-постери тайтлів (62 файли).
- `tests/verify.mjs` — автоперевірка цілісності каталогу, локальних постерів, UI-правил і паспорта.

## 🔒 Залізні інваріанти (Do Not Touch)
- **Без емодзі в UI:** у розмітці, стилях, скриптах і текстах сайту заборонені емодзі — лише inline SVG та чиста типографіка.
- **Локальні постери:** URL картинок із Google Slides протухають; усі постери мають зберігатись у `assets/posters/*.jpg` (жодних `googleusercontent.com` або `slides-images-rt` у `catalog.json`).
- **Модальне вікно `<dialog>`:** заборонено блокувати скрол через `overflow: hidden` на `html`/`body` — використовувати лише `overscroll-behavior: contain` на `dialog:modal` і `dialog::backdrop`. При закритті обов'язково очищати `iframe.src` трейлера.
- **Безпечний рендер та фолбек:** `app.js` будує DOM без небезпечного `innerHTML` і завжди коректно працює на `data/catalog.json`, якщо `gviz` недоступний.
- **Парсинг `gviz`:** у `Список тайтлів` `gviz` пропускає порожні рядки постерів, тому `extractLiveStatuses` зіставляє рядки статусів із попереднім рядком назв динамічно.
- **Безпека даних:** у Git не комітити жодних OAuth-токенів, `.env`, `.db` або приватних креденшалів.

## 🧪 Перевірка (1-Line Verify)
```bash
node --check scripts/sync_data.mjs && node --check app.js && node tests/verify.mjs
```
- **Локальний перегляд:** `python3 -m http.server 8080` (відкрити `http://localhost:8080`).

## 🚀 Реліз та Пуш
- **Local-Only by Default:** усі зміни, білди й коміти залишаються локальними; `git push` виконувати **тільки** після явної команди користувача `пуш` / `push` (або `/release`).
- **Оновлення сезону / контенту:** після змін у презентації або додавання нових тайтлів запустити `node scripts/sync_data.mjs`, перевірити `node tests/verify.mjs`, і за потреби оновити версію перед пушем.
