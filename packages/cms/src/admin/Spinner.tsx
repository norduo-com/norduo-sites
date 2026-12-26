/**
 * The ring that stands for "working" everywhere in Vefstjórn, in place of the words "Hleður…".
 * It says nothing to a screen reader: the part of the screen that holds it names what is
 * happening (a status region, a busy button's label).
 */
export function Spinner() {
  return <span aria-hidden="true" className="vs-spinner" />
}
