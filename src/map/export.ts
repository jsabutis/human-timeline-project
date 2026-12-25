// Turns the SVG of the view into the other formats of the Export menu.

const dataUrl = (blob: Blob) => new Promise<string>((done, fail) => {
  const r = new FileReader()
  r.onload = () => done(r.result as string)
  r.onerror = () => fail(r.error)
  r.readAsDataURL(blob)
})

/** An SVG drawn as a picture cannot reach the page's fonts, so they travel inside it. */
async function withFonts(svg: string) {
  const faces = [['Instrument Sans', '400 700', 'instrument-400_700-normal'], ['IBM Plex Mono', '400', 'plex-mono-400-normal'], ['IBM Plex Mono', '500', 'plex-mono-500-normal']]
  const css = await Promise.all(faces.map(async ([family, weight, file]) => {
    const res = await fetch(`/fonts/${file}.woff2`)
    if (!res.ok) throw new Error(`${res.status} ${file}`)
    return `@font-face{font-family:'${family}';font-weight:${weight};src:url(${await dataUrl(await res.blob())})}`
  }))
  return svg.replace(/<svg[^>]*>/, (tag) => `${tag}<style>${css.join('')}</style>`)
}

/** Twice the size on screen, held under what a canvas can take. */
export async function raster(svg: string, type: 'image/png' | 'image/jpeg') {
  const url = URL.createObjectURL(new Blob([await withFonts(svg)], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const scale = Math.min(2, Math.sqrt(16e6 / (image.width * image.height)))
    const c = document.createElement('canvas')
    c.width = Math.round(image.width * scale)
    c.height = Math.round(image.height * scale)
    const x = c.getContext('2d')!
    x.fillStyle = '#FAFAF8'
    x.fillRect(0, 0, c.width, c.height)
    x.drawImage(image, 0, 0, c.width, c.height)
    const blob = await new Promise<Blob>((done, fail) => c.toBlob((b) => (b ? done(b) : fail(new Error('no image'))), type, 0.92))
    return { blob, width: c.width, height: c.height }
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** One page holding the picture, at the size the view had on screen. */
export async function pdf(svg: string) {
  const { blob, width, height } = await raster(svg, 'image/jpeg')
  const jpeg = new Uint8Array(await blob.arrayBuffer())
  const w = width / 2, h = height / 2
  const enc = new TextEncoder(), parts: Uint8Array<ArrayBuffer>[] = [], offsets: number[] = []
  let length = 0
  const put = (p: string | Uint8Array<ArrayBuffer>) => { const b = typeof p === 'string' ? enc.encode(p) : p; parts.push(b); length += b.length }
  const object = (body: () => void) => { offsets.push(length); put(`${offsets.length} 0 obj\n`); body(); put('\nendobj\n') }
  const draw = `q ${w} 0 0 ${h} 0 0 cm /Map Do Q`
  put('%PDF-1.4\n')
  object(() => put('<< /Type /Catalog /Pages 2 0 R >>'))
  object(() => put('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'))
  object(() => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Map 4 0 R >> >> /Contents 5 0 R >>`))
  object(() => {
    put(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`)
    put(jpeg)
    put('\nendstream')
  })
  object(() => put(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`))
  const xref = length
  put(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`)
  put(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return new Blob(parts, { type: 'application/pdf' })
}

export function csv(rows: (string | number)[][]) {
  const cell = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replaceAll('"', '""')}"` : String(v))
  return new Blob([rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'], { type: 'text/csv' })
}
