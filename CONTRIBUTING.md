# Contributing

Corrections matter most. If you know one people, place or date well, tell us, with a source we can check.

## Without Git

[Open the form](https://github.com/jsabutis/human-timeline-project/issues/new?template=fix.yml). Name the entry, say what is wrong and link your source.

## With a pull request

Every entry is one file, and the file name is its link. Never rename a published file.

1. Events go in `data/events`. The fields are explained at the top of `scripts/events.mjs`.
2. Peoples without state borders go in `data/peoples`. See `scripts/peoples.mjs`, and draw outlines at https://geojson.io.
3. Movements of people go in `data/routes`. See `scripts/routes.mjs`.

Before you open the pull request, run these:

```bash
npm test
npm run events
npm run sources-check your-entry-id
npm run build
```

After changing a people or route, also run `npm run map-data` and `npm run map-check`.

## Source rules

1. Cite only sources you have opened and read. A wiki is never a source; list it under `reading`.
2. Rank 1 is peer reviewed papers, scholarly books and original documents. Rank 2 is museums, public bodies and signed reference works. Rank 3 is news and general reference.
3. The best ranked source sets the date. A lower rank cannot change or dispute it, and the build stops if a date goes beyond it.
4. When two sources of the best rank disagree, mark the entry disputed and say why we follow one.
5. Copy the quoted words from the page exactly. Never write them from memory.
6. A people or a route needs two sources or more.

## Outlines and borders

Draw your own outlines from what the sources describe. Never trace a copyrighted or GPL map, and never use Native Land data. State borders come from Cliopatria, so report border errors [to that project](https://github.com/Seshat-Global-History-Databank/cliopatria).

## People and remains

Name living peoples as they name themselves. Never add a reburial place or a location a community keeps private. The site shows no images of human remains.
