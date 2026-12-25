# Human Timeline Project: design plan (/awwwards pass, 2026-12-09)

## Brief

- Subject: a precision ruler of human history, 100,000 BC to today, with 269 dated events.
- Audience: curious readers, teachers, people who share a link to one moment in time.
- Job: make the proportion of human time felt in one look, then let people read any event.
- Assets: the event data in `src/data/events.ts`. No images, by design.
- The site was called "Timeline of man" when this was written. It became Human Timeline Project (HTP on phones) on 2026-12-22; name and address live in `src/shared/site.ts`.

## Concepts

| Concept | Territory | Signature | Anchor | Orig | Fit | Code | Portable |
|---|---|---|---|---|---|---|---|
| The caliper | the material: a measuring tool | Opens on this year at one-year scale, then pulls back 50,000x to the whole line; a red index needle and a giant readout name the year under it | the line itself is a ruler, and writing covers only 5.4% of it | 4 | 5 | 5 | 1 |
| Strata | metaphor: digging down | Scroll down through layers of sediment, each a millennium | archaeology entries | 3 | 3 | 3 | 3 |
| The almanac | typographic system | Each event a printed index card | the descriptions | 2 | 3 | 5 | 4 |

Picked: the caliper. It is the only one that uses what the existing site already is, and it states a true fact (how little of the line writing covers) instead of decorating it.

## Concept card

```
Idea:        All of human time on one ruler; you read it like an instrument.
Metaphor:    A vernier caliper: a fixed scale, a red index needle, a big readout.
Signature:   The pull-back. The page opens at today, one year per 107 px, then recedes to
             the full 102,026 years while the readout races back through the millennia and
             two brackets measure "before writing" against "after writing".
Emotion:     Vertigo, then calm precision.
Motion verb: Slide and settle, like a caliper jaw: fast travel, long expo.out settle, no bounce.
Screenshot:  The full line, dense on the left, a red needle at center over a giant
             "48,987 BC", and a 5.4% bracket at the far right.
```

## System

- Palette: ground `#FAFAF8`, ink `#111111`, muted `#555555` (7.13:1), line `#C9C9C6`, accent index red `#C4211A` (5.6:1, text safe), curtain `#111111`.
- Type: Instrument Sans (variable 400 to 700) for labels and prose; IBM Plex Mono 400/500 for every number, readout and scale note. Display readout: Plex Mono 500, clamp(44px, 9vw, 136px), tracking -0.05em. Prose 17px / 1.55. Self-hosted in `public/fonts`.
- Grid: 12 columns, 28px outer margin desktop, 16px phone. Corners hold real information only: brand and nav on top, scale data and controls on the bottom.
- Alignment: below the header, a block starts at column 1 (headings, facts) or column 6 (intro, reading column, lists, footer note). No third start line. Under 900px everything is one column.
- Shape: square corners everywhere. Hairlines 1px.
- Motion: one ease family (expo.out to settle, expo.inOut for travel). Hover 0.3s. Flights 1.4 to 1.8s. One clock: `gsap.ticker` drives the canvas.
- Micro-interactions: nav and list rows get the index needle: a red hairline slides in and the label settles 8px right. Buttons invert (ink fill rises from the bottom). Inline links keep an underline.
- Idle: the Today ring sends out a slow red ping every 2.4s (the present keeps arriving). Off under reduced motion.
- Page transitions: `src/shared/wipe.ts`, a paper curtain with a red leading edge closes left to right, the next page opens it. Native cross-document View Transitions were dropped because Chrome threw aborted-transition errors on back navigation.
- Scroll: native scroll on inner pages, no Lenis. Decision: the inner pages are reading lists, and smooth scroll only adds latency there.

## Composition

```
LINE (/)                                       INDEX (/events/)
Timeline of man           Line Index Method    Timeline of man        Line Index Method
     labels at 45 degrees                      269 events            (display, 12vw)
-------------|needle|---------------------    [mini ruler showing this era's span]
  ticks + years   [before writing][after]      era title | span     rows: year | label | find
            48,987 BC                          ...
[event panel]         center of view           METHOD (/method/)
span / scale           [-][+][fit] [prev][next] two-column essay, big numerals as figures
```

## Map page (2026-12-22)

Equal Earth projection, so every area is true. Water `#E9EEF0`, land `#F6F4EC`. Fourteen region colors with eight shades each; shade separates neighbors. Red stays on the needle, the caption edge and the current page. States have a crisp edge; peoples have a soft halo with a dotted edge, and disputed years are hatched and dashed. A people on land held by a state lies over it in a lighter tint.

Phones, upright: the map buttons are one row under the menu, and nothing lies on the map but the year and its caption. On its side: one row for time, buttons in the empty corner beside the globe. Small maps carry fewer marks and names. A saved drawing is the view on screen above a red rule, then the year, notes and credits on paper.

## Research pages (2026-12-23)

Record pages, the index search, `/research/` and its tools share the method page's grid: heading left, reading column right. They are plain documents, so citations, passages and exports stay here and the ruler and map panels only link to them.

Dates on the ruler: a red bar for the picked event. Hatched is one date somewhere inside a range, solid is something that lasted, a fade to the left is a minimum age, and a soft mark of one width is "about". An unknown age draws nothing. The panel says the same in words, so the look is never the only sign.

## Genericness test

- A generic build would add a dark theme and glowing gradient line. Changed to paper ground and a single red index mark borrowed from measuring tools.
- A generic intro would fade the line in. Changed to the pull-back, which carries information (scale) instead of decoration.
