# Human Timeline Project

See who was alive at the same time, anywhere on Earth, on a map where every country is its true size.

**Live site:** https://humantimelineproject.pages.dev

![The year moving from 3000 BC to 2000 AD while states and peoples appear on the world map](docs/years.gif)

The site has a world map of states and peoples with a year control, a zoomable timeline from 100,000 BC to today, and a record page with sources and citations for every entry. It runs as static files, plus one small function that mails the submit form, with no accounts and no tracking.

## Ways to help

1. **Report a wrong date or claim.** [Send it from the site](https://humantimelineproject.pages.dev/submit/) and link a source we can check. You do not need a GitHub account.
2. **Add a people, a place or an event.** Each one is a single JSON file. [CONTRIBUTING.md](CONTRIBUTING.md) explains the fields and the source rules.
3. **Improve the code.** TypeScript, Vite, Canvas 2D and GSAP, with no framework.

## Run it

You need Node 22 or newer.

```bash
git clone https://github.com/jsabutis/human-timeline-project.git
cd human-timeline-project
npm ci
npm run dev
```

## How sure is it?

An AI model read the sources and wrote the entries, and no historian has reviewed them. Each entry keeps the words it rests on, so anyone can check them. Blank land on the map means we have no record there, not that nobody lived there.

## Licenses

The code is under the [MIT license](LICENSE). Our own events, peoples and routes are under [CC BY 4.0](LICENSE-DATA.md). Data from other projects keeps its own license, listed in [NOTICE.md](NOTICE.md).
