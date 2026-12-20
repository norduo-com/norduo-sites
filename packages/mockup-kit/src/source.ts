import { Script } from 'node:vm'

/*
 * The designer's source file: one <template data-state data-title data-label> per state, plus
 * any <style>, <script> and <title>. Templates don't nest.
 */
export interface State {
  id: string
  title: string
  /** Who decided what the state shows: the owner's quoted answer, or the designer's reading. */
  label: string
  html: string
}

export interface Source {
  title: string
  styles: string
  script: string
  states: State[]
}

const ATTRS = `((?:[^>"']|"[^"]*"|'[^']*')*)`
const TEMPLATE = new RegExp(`<template\\b${ATTRS}>([\\s\\S]*?)</template>`, 'gi')
const ENTITIES: Record<string, string> = { quot: '"', '#39': "'", lt: '<', gt: '>', amp: '&' }
const WELL_FORMED = /^(\s+[\w-]+(\s*=\s*("[^"]*"|'[^']*'|[^\s"'=<>`]+))?(?=\s|\/|$))*\s*\/?$/

const CLASS_ATTR = /(?<![\w.-])class\s*=\s*(?:"([^"]*)"|'([^']*)')/g
const CLASS_SET = /\bclass(?:Name\s*\+?=(?!=)|List\.(?:add|toggle|replace)\()([^;\n]*)/g
const STRING = /(["'`])((?:(?!\1)[^\n])*)\1/g

/** The class names the mock-up puts on elements: in its markup, or set by its script. */
export function usedClasses({ states, script }: Pick<Source, 'states' | 'script'>): string[] {
  const markup = [...states.map((state) => state.html), script].join('\n')
  const values = [
    ...[...markup.matchAll(CLASS_ATTR)].map((match) => match[1] ?? match[2] ?? ''),
    ...[...script.matchAll(CLASS_SET)].flatMap(([, rest = '']) =>
      [...rest.matchAll(STRING)].map((match) => match[2] ?? ''),
    ),
  ]
  // Quotes and braces too: `class="a ${on ? 'b' : ''}"` in a script.
  return [...new Set(values.flatMap((value) => value.split(/[\s'"`{}$?()]+/)).filter(Boolean))]
}

const decode = (value: string) =>
  value.replace(/&(quot|#39|lt|gt|amp);/g, (all, name: string) => ENTITIES[name] ?? all)

function attribute(attrs: string, name: string): string {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs)
  return decode(match?.[1] ?? match?.[2] ?? '').trim()
}

export function parseSource(source: string): Source {
  const states: State[] = []
  let rest = source
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(TEMPLATE, (_all, attrs: string, html: string) => {
      // A quote inside a quoted owner answer would silently cut the label short.
      if (!WELL_FORMED.test(attrs)) {
        throw new Error(`Broken quotes in <template${attrs}>: use &quot; or the other quote`)
      }
      const id = attribute(attrs, 'data-state')
      if (!/^[\w-]+$/.test(id))
        throw new Error(`A <template> needs data-state (letters, digits, -)`)
      if (states.some((state) => state.id === id)) throw new Error(`State ${id} is declared twice`)
      const title = attribute(attrs, 'data-title')
      const label = attribute(attrs, 'data-label')
      if (!title) throw new Error(`State ${id} needs data-title`)
      if (!label)
        throw new Error(`State ${id} needs data-label: the owner's answer or your reading`)
      states.push({ id, title, label, html })
      return ''
    })
  if (states.length === 0) throw new Error('No <template data-state> found')

  const take = (tag: string) => {
    const bodies: string[] = []
    rest = rest.replace(
      new RegExp(`<${tag}\\b${ATTRS}>([\\s\\S]*?)</${tag}>`, 'gi'),
      (_all, attrs: string, body: string) => {
        if (/(^|\s)src\s*=/.test(attrs)) throw new Error(`Write the <${tag}> inline, not with src`)
        bodies.push(body)
        return ''
      },
    )
    return bodies.join('\n')
  }
  const styles = take('style')
  const script = take('script')
  const title = take('title').trim() || 'Mock-up'
  const stray = /<(?!\/?(?:html|head|body|meta)\b|!doctype)[a-z][^>]*>/i.exec(rest)
  if (stray) throw new Error(`Markup outside a <template data-state>: ${stray[0]}`)
  // A stray quote otherwise shows up only as a page that does nothing.
  new Script(script, { filename: 'mock-up script' })
  return { title, styles, script, states }
}
