/** The site's name and address, in one place. Used by the build and in the browser. */
export const SITE_NAME = 'Human Timeline Project'
/** Shown on phones, where the full name does not fit beside the menu. */
export const SITE_SHORT = 'HTP'
/** The hosted address. robots.txt repeats it, and "npm run release-check" checks both. */
export const SITE_URL = 'https://humantimelineproject.pages.dev'

/** The public repository, where corrections are sent. */
export const SITE_REPO = 'https://github.com/jsabutis/human-timeline-project'
/** The correction form, with the entry's name filled in. `entry` is the field's id in .github/ISSUE_TEMPLATE/fix.yml. */
export const fixPath = (entry: string) => `${SITE_REPO}/issues/new?template=fix.yml&entry=${encodeURIComponent(entry)}`

export type RecordKind = 'events' | 'peoples' | 'routes'
/** The address of an entry's own page. It is cited, so it must not change once the site is live. */
export const recordPath = (kind: RecordKind, id: string) => `/${kind}/${id}/`
