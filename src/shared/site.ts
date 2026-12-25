/** The site's name and address, in one place. Used by the build and in the browser. */
export const SITE_NAME = 'Human Timeline Project'
/** Shown on phones, where the full name does not fit beside the menu. */
export const SITE_SHORT = 'HTP'
/** The hosted address. robots.txt repeats it, and "npm run release-check" checks both. */
export const SITE_URL = 'https://humantimelineproject.pages.dev'

export type RecordKind = 'events' | 'peoples' | 'routes'
/** The address of an entry's own page. It is cited, so it must not change once the site is live. */
export const recordPath = (kind: RecordKind, id: string) => `/${kind}/${id}/`
