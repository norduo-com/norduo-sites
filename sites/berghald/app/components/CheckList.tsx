import { Icon } from './Icon'

/** A tick and a text per item, in two columns from 640px. `dark`: the list sits on a dark box. */
export function CheckList({ items, dark }: { items: readonly string[]; dark: boolean }) {
  if (items.length === 0) return null
  return (
    <ul className="my-1 gap-x-5 gap-y-2.5 sm:grid-cols-2 font-normal grid text-[15px]">
      {items.map((item, i) => (
        <li key={i} className="gap-2.5 flex items-start wrap-anywhere">
          <span className={`mt-0.5 shrink-0 ${dark ? 'text-acc' : 'text-green'}`}>
            <Icon name="check" />
          </span>
          {item}
        </li>
      ))}
    </ul>
  )
}
