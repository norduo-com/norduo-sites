/*
 * Invoice PDFs in R2. Each is written once and never again: the bucket is locked for six years
 * in production, and what a client was sent must be what is kept.
 */

/** `invoices/{year}/{number}.pdf`, the number as the running series has it, padded. */
export const invoiceKey = (number: string) =>
  `invoices/${number.slice(0, 4)}/${number.slice(5)}.pdf`

/** The stored PDF of `number`, built and stored first if there is none. */
export async function storedPdf(
  bucket: R2Bucket,
  number: string,
  build: () => Promise<Uint8Array>,
): Promise<Uint8Array> {
  const key = invoiceKey(number)
  const read = async () => {
    const object = await bucket.get(key)
    return object ? new Uint8Array(await object.arrayBuffer()) : null
  }
  const existing = await read()
  if (existing) return existing

  await bucket.put(key, await build(), {
    httpMetadata: { contentType: 'application/pdf' },
    // Only if no one else has written it meanwhile: what is there stays.
    onlyIf: new Headers({ 'if-none-match': '*' }),
  })
  const stored = await read()
  if (!stored) throw new Error(`the PDF of ${number} was not stored`)
  return stored
}
