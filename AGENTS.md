# AGENTS.md: Human Timeline Project (HTP)

This file is the evolving source of truth for the Human Timeline Project, HTP for short. Update it as the project grows.

---

## Overview

A minimal, museum-quality website displaying an infinite horizontal timeline of human history. No images. Just a precision ruler of time: text, dates, and geometry on a paper-white ground.

The aesthetic goal: something that would belong in a natural history museum or science institution. Think CERN, MoMA, or a high-end atlas.

---

## Tech Stack

- **Language:** TypeScript. **Bundler:** Vite, multi-page (`vite.config.ts`).
- **Rendering:** the ruler (`src/line/timeline.ts`) and the map (`src/map/world.ts`) are Canvas 2D; everything else is DOM.
- **Motion:** GSAP. One clock: the canvas draws on `gsap.ticker`, never its own rAF loop.
- **Fonts:** Instrument Sans (variable 400 to 700) and IBM Plex Mono 400/500, self-hosted in `public/fonts`.
- **No frameworks.** Dependencies are GSAP only (Playwright and axe-core for QA).

Design plan, concept card, palette and motion rules: `DESIGN.md` (from the /awwwards pass, 2026-12-09).

### Commands

```bash
npm run dev      # http://localhost:5173. Reads data/events again whenever a file there changes
npm run build    # dist/, all pages, a record page for every entry, the downloads and the sitemap. Stops if an event file is wrong, has no source or goes beyond its best source
npm run events   # check data/events and write src/data/events.json (dev and build run it first)
npm run sources-check # open every source and look for its quote. Add ids to check only those, --fresh to skip the cache
node scripts/source.mjs # read a page, find papers, see who cites one, list what a Wikipedia article cites, search UNESCO text. `cites` lists what a paper cites
npm run bibliography # citation details for every source, from Crossref, into data/bibliography.json. Run after adding a source
npm run rank-report # which source sets each date, and every date that goes beyond it. Add events/<id>, peoples/<id> or routes/<id>
npm test         # the source ranking rules, one case each
npm run papers-check # retractions, corrections and concerns for every paper we cite
npm run gaps     # where events, peoples and states are thin
npm run research-check # record pages, index search, date bars, Research page, compare and dates, in Chrome. Build first
npm run release-check # checks the site address and robots.txt agree
npm run map-data # rebuild public/map-data from Cliopatria, Natural Earth and data/peoples
npm run map-layers # rebuild old coasts, ice, finds, named remains, routes, World Heritage (name one to build only that)
npm run map-check # true area, peoples, neighbor colors, contrast, size, land bridges, World Heritage
npm run moments-check # projection inverse, continents, capitals, moments, who is alive together
npm run page-check # the built map in Chrome: shared land, phone screens, the exports, state names. Build first
npm run share-image # reshoot public/og.png from the built map
```

---

## Architecture

```
index.html              Landing: map of peoples, a full-screen true-scale world map with a year control
line/index.html         The line (canvas ruler, readout, event panel, controls)
events/index.html       Index of every event, grouped into seven eras (HTML built at compile time)
research/index.html     Research hub: tools, downloads, field guide, how to cite, terms
research/compare/       Peoples and states side by side on one time axis
research/dates/         Year conversion and radiocarbon calibration
record/index.html       Template for the record pages, filled for every entry by recordPages() in vite.config.ts
submit/index.html       Form for corrections and additions, posting to functions/api/submit.js (mailed, never stored)
method/index.html       How to read the ruler and the map, keys, how sure we are, sources and licenses
404.html                Off the line
vite.config.ts          Injects meta, header, footer and page bodies from src/shared/render.ts
src/data/events.ts      Types, sortedEvents, formatYear, whenText, agoText, TIMELINE_START/END, WRITING_YEAR. Reads the generated events.json (not in git); records before the line go to before.json, read only at build time
src/line/timeline.ts    Ruler engine: view state, input, hit testing, drawing, flyTo
src/line/main.ts        Line page: pull-back intro, readout, panel, keyboard, URL hash
src/map/world.ts        Map view, drawing, labels, hit testing. Loads public/map-data/*.json
src/map/layers.ts       Old coasts, ice, dated finds, named remains, routes and World Heritage marks, drawn by world.ts
src/map/svg.ts          Shape and SvgContext: stand-ins for Path2D and the canvas that write SVG, for Save SVG
src/map/scrubber.ts     Year control: three stretches of time, each with its own scale, no year 0
src/map/moments.ts      The eight moments as dots on the year control: placing, name on hover, keys, drag
src/map/main.ts         Map page: caption, controls, keyboard, URL hash (#y=500&who=nazca, &site=274, &route=bantu, &e=<event id> for remains), loading and errors
src/map/export.ts       The Export menu's PNG, JPEG, PDF and CSV, all made from the Save SVG drawing
src/map/panel.ts        Side panel: the picked people or state, who else was alive, a moment, events nearby
src/map/alive.ts        Continents, capitals, distances and the "Alive at the same time" choice
src/map/nearby.ts       Events near a year, for the panel
src/data/moments.ts     The eight moments, and wellKnown: the names the panel prefers on each continent
src/data/groups.ts      Region colors for the map
data/events/<id>.json   Events, one file each: year, label, tier, text, and sources with the words they rest on
data/peoples/<id>.json  Peoples without state borders, one file each: our own outlines, two sources or more
data/routes/<id>.json   Movements of people, one file each: our own sketched lines, two sources or more
data/kinds.json         The groups human remains belong to: plain name, the word for one, formal name, and its people record
data/heritage-dates.json The first year of every World Heritage site people made, with the words it rests on
scripts/heritage-dates.mjs Reads it, explains the fields and says what is wrong. Used by map-layers
scripts/events.mjs      Reads data/events, says what is wrong with a bad file, writes src/data/events.json
scripts/check-sources.mjs  Opens every source and fails when the quoted words are not on the page
scripts/source-rank.mjs Which source wins: ranks, `gives`, and the date the best source allows. The record pages use it too
scripts/rank-report.mjs Prints what source-rank.mjs decides for every entry
data/source-ranks.json  The rank of each journal, publisher and site, with the reason
src/shared/wiki.ts      The one test for a wiki, which is further reading and never a source
scripts/source.mjs      Research tool: read, find, links, cites, unesco. Pages are cached in .cache/sources
scripts/peoples.mjs     Reads data/peoples, explains the fields and says what is wrong with a bad file
scripts/                Map data build and check. MAP_OUT=<folder> builds elsewhere first. Raw downloads sit in .cache (ignored)
src/shared/render.ts    Build-time HTML (meta, JSON-LD, header, footer, index and method bodies)
src/shared/site.ts      SITE_NAME, SITE_SHORT and SITE_URL: the only place the name is set. recordPath() gives an entry's address
src/shared/cite.ts      APA, Chicago, MLA, BibTeX, RIS and CSL-JSON. No browser or Node calls
src/shared/csv.ts       CSV quoting, with a guard against spreadsheet formulas
src/record/             Record pages: sources by kind, passages, citations
src/pages/              Index search (filter.ts holds the rules) and export
data/bibliography.json  Citation details for every source, keyed by its address. Written by a script
scripts/downloads.mjs   The files at /research/data/, made at build time and never committed
src/shared/counts.ts    Numbers for the method page, read from public/map-data at build time
src/shared/lines.ts     House 5-words-per-line breaker for prose
src/shared/base.css     Tokens, header, buttons, curtain
src/shared/wipe.ts      Page change curtain (one GSAP tween each way)
```

### Key Concepts

- **`centerYear` / `ppy`**: the year under the red needle and the zoom (pixels per year). Every view change runs `onChange`, which drives the readout, scale and URL hash.
- **URL hash**: `#e=<id>` opens an event, and the id is its file name in `data/events`; `#y=<year>&z=<ppy>` restores a view. The index links use `#e=`.
- **Pull-back intro**: opens at one year per 107 px at today, recedes to the whole line, then draws the before/after writing brackets. Skipped under reduced motion.
- **Keys** (ruler focused): arrows pan, + and - zoom, [ and ] step events, 0 fits, Home/End, Escape closes the panel.

---

## Requirements & Features

### Core

- [x] Infinite horizontal timeline: pan left/right without bounds
- [x] Zoom in/out with scroll wheel, anchored to mouse position
- [x] Pinch-to-zoom on touch devices
- [x] Momentum scrolling after drag release
- [x] Tick marks adapt to zoom level (decades → centuries → millennia)
- [x] Major and minor tick differentiation
- [x] Micro and nano tick tiers at deep zoom (hair-density ruler)
- [x] Year labels in BC/AD format below the line
- [x] Historical events with labels, dates and sources (317, one of them Today, ten of them before the line)
- [x] Two event tiers: `major` (prominent) and `minor` (subtle)
- [x] Timeline spans 100,000 BC to today
- [x] Major wars covered: Trojan War, Greco-Persian Wars, Peloponnesian War, Punic Wars, Arab Conquests, Crusades, Mongol Conquests, Hundred Years' War, Thirty Years' War, Seven Years' War, Napoleonic Wars, American Civil War, Franco-Prussian War, WWI, WWII, Korean War, Vietnam War, Gulf War, Iraq War, Ukraine
- [x] Oldest known sites: Blombos Cave (-75,000), Sulawesi & Chauvet cave art, Göbekli Tepe (-9,600), Jericho (-9,000), Çatalhöyük (-7,500), Indus Valley / Mohenjo-daro
- [x] Major archaeological discoveries: Rosetta Stone (1799), Knossos (1900), Antikythera Mechanism (1901), Machu Picchu (1911), Tutankhamun's Tomb (1922), Lascaux (1940), Dead Sea Scrolls (1947), Terracotta Army (1974), Ötzi (1991), Chauvet Cave (1994), Göbekli Tepe excavation (1994), Homo floresiensis (2003), Denisovans (2010). Olduvai Gorge is not covered yet
- [x] Named human remains: 52 records with a `remains` block, from Feldhofer 1 (1856) to Xiahe 2, and four other human groups as peoples: Neanderthals, Denisovans, Homo floresiensis, Homo luzonensis
- [x] Before the line: ten fossils older than 100,000 years ago, among them Lucy (1974), the Laetoli footprints (1978) and Homo naledi (2013), with full records in the index and no place on the ruler or the map
- [x] Hint text fades after 4s or first interaction
- [x] Device pixel ratio aware (crisp on Retina displays)
- [x] Hover on event labels (-45° text), not only the vertical stem

### Design

- [x] White background, black type
- [x] Instrument Sans font throughout
- [x] Precision ruler aesthetic: thin lines, minimal ornamentation
- [x] Small dot at event stem tops

---

## Conventions & Rules

- **No images or icons** in content: geometry and typography only. The map's zoom, Layers and Export controls are 44 px square icon buttons.
- **The name** is Human Timeline Project. Phones under 520 px show HTP in the header, and the full name stays there for screen readers.
- **One accent:** index red `#C4211A` marks the needle, Today, selection and the current page. Everything else is ink and grey, except region colors on the map, which come only from `src/data/groups.ts`.
- **Data lives in `data/events/*.json`, `data/peoples/*.json`, `data/routes/*.json`** and `public/map-data`: never hardcode history in the renderer or pages. The map credits Cliopatria (CC BY 4.0) on screen. No GPL or Native Land data. `heritage.json` and `heritage-text.json` are UNESCO data under CC BY-SA 4.0: keep them in their own files, with the credit.
- **One set of drawing code.** The map is drawn on a canvas, and Save SVG runs the same code on `SvgContext`. Make paths with `Shape`, not `Path2D`. A canvas call that `svg.ts` does not know throws when saving, so add it there and run `npm run page-check`.
- **A people on a state's land** is drawn over the state, so nobody is hidden by a border.
- **A state's name** never lies on another state. A small one listed in `wellKnown` or a moment is named beside itself, on sea or against its own land.
- **A new event** is one new file in `data/events`. Rules, in short (see CONTRIBUTING.md):
  - Sources that were opened and read. One strong source is enough when it covers every claim. A wiki is never a source: it goes in `reading`, shown as "Further reading".
  - **The best ranked source sets the date**. Rank 1 is peer reviewed papers, scholarly books and original documents. Rank 2 is museums, public bodies and signed reference works. Rank 3 is news and general reference. A lower rank cannot change, widen or dispute what a higher one gives, and the build stops when a date goes beyond it.
  - Each source that states the date has `gives`: `[y]`, `[from, to]`, `[from, null]` or `[null, to]`, and the quote must say it about the thing the entry names. A century is its round years, `[-300, -200]`. `read` says whether the abstract, the full text or a page was read.
  - `disputed` needs two sources of the best rank that disagree, or one of rank 1 or 2 with `argued: true`. `choice` is the sentence that says why we follow one of them. `estimate: true` is for a date no source gives: no `gives`, certainty `approximate`, and the text says it is our estimate.
  - A new journal, publisher or site needs a line in `data/source-ranks.json`, or it counts as rank 3. Then run `npm run bibliography`.
  - `says` is copied from the page, never written from memory. Join passages from one page with ` ... `, in page order; do not list a page twice. It shows only on the record page, closed until asked for, with its credit. It stays out of the ruler, the index and every download.
  - `checked` is the day the sources were last read. `when` holds the range, span or minimum age behind an early date; fields and kinds are explained in `scripts/events.mjs`. Never invent a range, and never show how long something lasted as if it were doubt.
  - Every claim in the text is in a source. "Oldest", "first", "largest" and death tolls are where entries were wrong most often.
  - "Years ago" becomes a BC year by taking off 2,000. The text says where the year comes from.
  - The file name is the link. Once the site is live, keep it even when the year is corrected, so old links still work.
  - Run `npm run events`, `npm run rank-report events/<id>` and `npm run sources-check <id>`. A link check that says "not opened" is a warning: sites refuse or limit scripts, and Wikipedia does so often.
- **Human remains** are an event with a `remains` block (fields in `scripts/events.mjs`, groups in `data/kinds.json`). Every value rests on a quote, except `at`, which is the named site's location rounded to 0.1 degree, from the paper or a gazetteer, never a nearby town. Leave out `at` when no source publishes the site, and `found` when no quote gives the year. A record older than 100,000 BC needs the block, and goes to the index's "Before the line", never the ruler or the map. Respect rules for ancestors (2026-12-24):
  - The name a descendant community uses comes first: "The Ancient One (Kennewick Man)", "Shuká Káa (Man Ahead of Us)".
  - `now` says where remains are held, or when and to whom they were returned. A reburial place is never given, and neither is a location a community keeps private.
  - No images, as everywhere.
  - Anatomy in plain words: "archaic" or "older", never "primitive"; no "caveman"; "tribe" only for a nation's own legal name.
- **A new people** is one new file in `data/peoples` (fields in `scripts/peoples.mjs`). It follows the same source rules as an event, and every source needs its quote. It needs two sources, an outline drawn by us, and `certainty` set honestly. Run `npm run map-data` and `npm run map-check` after any edit.
- **A World Heritage site** shows only from the year it was built, carved or first lived in, and natural sites always show. The years are in `data/heritage-dates.json`: UNESCO's words first, then Wikipedia, and `estimate: true` when neither gives a year. After an edit, or a new UNESCO list, run `npm run map-layers -- heritage` and `npm run map-check`.
- **No dashes** (em or en) in visible copy, including event descriptions.
- **Lines of 5+ words**: prose goes through `src/shared/lines.ts`; headings stay on one line (CSS nowrap and fluid size). Check every page at phone and desktop width after copy changes.
- **`CLAUDE.md` stays current**, and conflicts with it get flagged before proceeding.

---

## Out of Scope

- No photos or illustrations
- No dark mode
- No accounts, social features, database or CMS. The only server code is the submit form's mailer (`functions/api/submit.js`)
