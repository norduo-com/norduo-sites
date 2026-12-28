/*
 * A ZIP written as it goes. Each file is stored as it is (PDFs are compressed already) and its
 * checksum follows its bytes, in a "data descriptor"; the directory comes last. So nothing is
 * held but the chunk passing through, and a file is opened only once the one before it has been
 * read. No ZIP64: up to 4 GB and 65 535 files.
 */

// Native, so a checksum costs next to no CPU.
import { crc32 } from 'node:zlib'

export interface ZipFile {
  name: string
  /** "YYYY-MM-DD", the date the unpacked file gets. */
  day: string
  body: AsyncIterable<Uint8Array>
}

const LOCAL_HEADER = 0x04034b50
const DATA_DESCRIPTOR = 0x08074b50
const DIRECTORY_ENTRY = 0x02014b50
const DIRECTORY_END = 0x06054b50
/** The version of the format needed to unpack it: 2.0. */
const VERSION = 20
/** Checksum and sizes follow the bytes (bit 3), and names are UTF-8 (bit 11). */
const FLAGS = 0x0808

/** A record of little-endian numbers, each `[bytes, value]`, then the name if it has one. */
function record(fields: [2 | 4, number][], name = new Uint8Array()): Uint8Array {
  const length = fields.reduce((sum, [bytes]) => sum + bytes, 0)
  const out = new Uint8Array(length + name.length)
  const view = new DataView(out.buffer)
  let at = 0
  for (const [bytes, value] of fields) {
    if (bytes === 2) view.setUint16(at, value, true)
    else view.setUint32(at, value, true)
    at += bytes
  }
  out.set(name, at)
  return out
}

/** The date as MS-DOS wrote it, which ZIP still does. */
const dosDate = (day: string) =>
  ((Number(day.slice(0, 4)) - 1980) << 9) |
  (Number(day.slice(5, 7)) << 5) |
  Number(day.slice(8, 10))

async function* parts(files: AsyncIterable<ZipFile>): AsyncGenerator<Uint8Array, void> {
  const directory: Uint8Array[] = []
  let offset = 0
  for await (const file of files) {
    const name = new TextEncoder().encode(file.name)
    const date = dosDate(file.day)
    const header = record(
      [
        [4, LOCAL_HEADER],
        [2, VERSION],
        [2, FLAGS],
        [2, 0], // stored
        [2, 0], // time
        [2, date],
        [4, 0], // checksum and both sizes: in the descriptor
        [4, 0],
        [4, 0],
        [2, name.length],
        [2, 0], // extra field
      ],
      name,
    )
    yield header

    let crc = 0
    let size = 0
    for await (const chunk of file.body) {
      crc = crc32(chunk, crc)
      size += chunk.byteLength
      yield chunk
    }

    const descriptor = record([
      [4, DATA_DESCRIPTOR],
      [4, crc],
      [4, size],
      [4, size],
    ])
    yield descriptor

    directory.push(
      record(
        [
          [4, DIRECTORY_ENTRY],
          [2, VERSION],
          [2, VERSION],
          [2, FLAGS],
          [2, 0], // stored
          [2, 0], // time
          [2, date],
          [4, crc],
          [4, size],
          [4, size],
          [2, name.length],
          [2, 0], // extra field
          [2, 0], // comment
          [2, 0], // disk
          [2, 0], // internal attributes
          [4, 0], // external attributes
          [4, offset],
        ],
        name,
      ),
    )
    offset += header.length + size + descriptor.length
  }

  const length = directory.reduce((sum, entry) => sum + entry.length, 0)
  yield* directory
  yield record([
    [4, DIRECTORY_END],
    [2, 0], // this disk
    [2, 0], // the directory's disk
    [2, directory.length],
    [2, directory.length],
    [4, length],
    [4, offset],
    [2, 0], // comment
  ])
}

/**
 * The ZIP of `files` as a stream that only reads when it is read from. If a file fails, so does
 * the stream: a download breaks off rather than arriving with a file missing.
 */
export function zipStream(files: AsyncIterable<ZipFile>): ReadableStream<Uint8Array> {
  const output = parts(files)
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = await output.next()
        if (next.done) controller.close()
        else controller.enqueue(next.value)
      } catch (error) {
        // The response is already under way, so no error handler above will see this.
        console.error('zip', error instanceof Error ? error.message : String(error))
        throw error
      }
    },
    async cancel() {
      await output.return()
    },
  })
}
