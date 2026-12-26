/*
 * Norduo's subscription terms, one entry per version. A consent records the version it was given
 * under, and every version stays readable at its own address. The text below is a short interim
 * draft until the reviewed terms replace it (#217): add the reviewed text as the next version.
 */

export interface Terms {
  version: string
  /** "YYYY-MM-DD". */
  validFrom: string
  /** Not yet read through by the independent reviewer. */
  draft: boolean
  title: string
  sections: { heading: string; body: string }[]
}

export const TERMS: readonly Terms[] = [
  {
    version: 'v1',
    validFrom: '2026-12-01',
    draft: true,
    title: 'Skilmálar um vefáskrift',
    sections: [
      {
        heading: 'Þjónustan',
        body: 'Norduo hýsir og heldur við vef viðskiptavinar gegn föstu gjaldi á mánuði, eða fyrir 6 eða 12 mánuði í einu með afslætti.',
      },
      {
        heading: 'Greiðsla',
        body: 'Gjaldið er skuldfært sjálfkrafa af vistuðu korti á gjalddaga. Mistakist greiðsla er hún reynd aftur og viðskiptavinur fær tölvupóst.',
      },
      {
        heading: 'Kortið',
        body: 'Kortanúmerið er geymt hjá greiðsluveitunni en ekki hjá Norduo. Heimildin gildir þar til áskrift er sagt upp.',
      },
      {
        heading: 'Uppsögn',
        body: 'Hægt er að segja upp hvenær sem er. Uppsögn tekur gildi við lok greidds tímabils og engin frekari gjöld eru tekin.',
      },
    ],
  },
]

/** The version a new consent is given under: the last one. */
export function currentTerms(): Terms {
  const latest = TERMS.at(-1)
  if (!latest) throw new Error('No terms version is defined')
  return latest
}

export const termsFor = (version: string): Terms | undefined =>
  TERMS.find((terms) => terms.version === version)

/** What a consent stores to show exactly which words were agreed: a SHA-256 of both texts. */
export async function consentHash(consentText: string, terms: Terms): Promise<string> {
  const text = [consentText, terms.version, ...terms.sections.map((s) => `${s.heading}\n${s.body}`)]
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text.join('\n\n')))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}
