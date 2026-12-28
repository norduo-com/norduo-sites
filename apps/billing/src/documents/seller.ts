import { z } from 'zod'

/*
 * Who the invoice is from. It is a company's address and registration number, so it is set on
 * the Worker (the `SELLER` secret, JSON) and never written in this repo.
 */

const sellerSchema = z.object({
  name: z.string().min(1),
  careOf: z.string().optional(),
  address: z.string().min(1),
  cvr: z.string().min(1),
  /** Where clients write; replies to the receipt go here too. */
  email: z.email(),
  /** As printed, e.g. "example.com". */
  website: z.string().min(1),
})

export type Seller = z.infer<typeof sellerSchema>

/** The seller in `SELLER`, or null if it is missing or incomplete. */
export function sellerFrom(json: string | undefined): Seller | null {
  if (!json) return null
  try {
    return sellerSchema.parse(JSON.parse(json))
  } catch (error) {
    console.warn('seller', error instanceof Error ? error.name : 'unreadable')
    return null
  }
}
