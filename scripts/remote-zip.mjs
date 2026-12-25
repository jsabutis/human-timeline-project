// Reads single files out of a large zip on a web server, without downloading the whole archive.
// The ice sheet archive is 3.7 GB and the map needs about 40 MB of it.
import { inflateRawSync } from 'node:zlib'

async function range(url, from, to) {
  const res = await fetch(url, { headers: { Range: `bytes=${from}-${to}` } })
  if (res.status !== 206) throw new Error(`${res.status} ${url}: the server does not send parts of files`)
  return Buffer.from(await res.arrayBuffer())
}

/** Every file in the archive: name to where its bytes start and how many there are. */
export async function openZip(url) {
  const size = Number((await fetch(url, { method: 'HEAD' })).headers.get('content-length'))
  if (!size) throw new Error(`${url}: no size given`)
  const tail = await range(url, Math.max(0, size - 65557), size - 1)
  const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
  if (end < 0) throw new Error(`${url}: not a zip`)
  const length = tail.readUInt32LE(end + 12), start = tail.readUInt32LE(end + 16)
  if (start === 0xffffffff) throw new Error(`${url}: zip64 is not supported`)
  const dir = await range(url, start, start + length - 1)
  const files = new Map()
  for (let p = 0; p + 46 <= dir.length && dir.readUInt32LE(p) === 0x02014b50;) {
    const name = dir.readUInt16LE(p + 28), extra = dir.readUInt16LE(p + 30), note = dir.readUInt16LE(p + 32)
    files.set(dir.toString('utf8', p + 46, p + 46 + name), { method: dir.readUInt16LE(p + 10), packed: dir.readUInt32LE(p + 20), at: dir.readUInt32LE(p + 42) })
    p += 46 + name + extra + note
  }
  return {
    names: [...files.keys()],
    async read(name) {
      const f = files.get(name)
      if (!f) throw new Error(`${name} is not in ${url}`)
      // The local header repeats the name and may carry a longer extra field.
      const raw = await range(url, f.at, f.at + 30 + name.length + 1024 + f.packed)
      const body = 30 + raw.readUInt16LE(26) + raw.readUInt16LE(28)
      const data = raw.subarray(body, body + f.packed)
      return f.method === 0 ? data : inflateRawSync(data)
    },
  }
}
