export interface TextBlock {
  type: 'text'
  id?: string
  heading?: string
  /** Escaped on the server (`richTextToHtml`). */
  html: string
}

/** A heading and rich text. `inProse`: inside a `.prose` column (privacy, cookies), which styles it itself. */
export function Text({ block, inProse }: { block: TextBlock; inProse: boolean }) {
  return (
    <section id={block.id} data-block="text" className={inProse ? undefined : 'max-w-prose'}>
      {block.heading && <h2 className={inProse ? undefined : 'text-3xl'}>{block.heading}</h2>}
      {block.html && (
        <div
          className={`gap-4 flex flex-col ${inProse ? '' : 'mt-4'}`}
          // richTextToHtml escapes every value, so this is never raw editor markup.
          dangerouslySetInnerHTML={{ __html: block.html }}
        />
      )}
    </section>
  )
}
