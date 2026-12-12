/** Eyebrow, heading and an optional lead beside it (below it on mobile), as the prototype's section head. */
export function SectionHead({
  eyebrow,
  heading,
  lead,
  leadClass = 'max-w-sm',
  dark = false,
}: {
  eyebrow?: string | undefined
  heading?: string | undefined
  lead?: string | undefined
  leadClass?: string
  dark?: boolean
}) {
  return (
    <div className="sechead" data-reveal="up">
      <div>
        {eyebrow && <p className={`eyebrow ${dark ? 'text-acc' : 'text-green'}`}>{eyebrow}</p>}
        {heading && <h2 className="h2">{heading}</h2>}
      </div>
      {lead && (
        <p className={`lead ${dark ? 'text-white/60' : 'text-muted'} ${leadClass}`}>{lead}</p>
      )}
    </div>
  )
}
