/** The site's name and address, in one place. Used by the build and in the browser. */
export const SITE_NAME = 'Human Timeline Project'
/** Shown on phones, where the full name does not fit beside the menu. */
export const SITE_SHORT = 'HTP'
/** The hosted address. robots.txt repeats it, and "npm run release-check" checks both. */
export const SITE_URL = 'https://humantimelineproject.pages.dev'

/** The public repository, where corrections are sent. */
export const SITE_REPO = 'https://github.com/jsabutis/human-timeline-project'
/** The site's own form, with the entry's name filled in. No account needed. */
export const fixPath = (entry: string) => `/submit/?entry=${encodeURIComponent(entry)}`

/** Public by design. This is Cloudflare's test key: release-check fails until the real widget key is here. */
export const TURNSTILE_SITE_KEY = '1x00000000000000000000AA'

export type RecordKind = 'events' | 'peoples' | 'routes'
/** The address of an entry's own page. It is cited, so it must not change once the site is live. */
export const recordPath = (kind: RecordKind, id: string) => `/${kind}/${id}/`
