import type { CSSProperties } from 'react'
import { BRAND } from './brand-art'

const html = (s: string) => ({ __html: s })

const MARK = html(`<defs>${BRAND.mark.defs}</defs>${BRAND.mark.pit}${BRAND.mark.lip}<g class="wm-shell">${BRAND.mark.shell}</g>`)

function word(art: { defs: string; body: string; d: string; w: number; h: number }, id: string) {
  const h = art.h + BRAND.depth
  const band = 160
  const glint =
    `<linearGradient id="${id}-glint"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
    `<clipPath id="${id}-clip"><path d="${art.d}"/></clipPath>`
  const sweep = `<g clip-path="url(#${id}-clip)"><g class="wm-glint" style="--sweep:${art.w + band * 2}px"><path d="M${-band} 0H${-band / 2}L${-band} ${art.h}H${-band * 1.5}Z" fill="url(#${id}-glint)"/></g></g>`
  return {
    viewBox: `0 0 ${art.w} ${h}`,
    style: { width: `${art.w / 100}em`, height: `${h / 100}em` },
    inner: html(`<defs>${art.defs}${glint}</defs>${art.body}${sweep}`),
  }
}

const CRATER = word(BRAND.crater, 'wm1')
const FALL = word(BRAND.fall, 'wm2')
const FALL_BIG = word(BRAND.fallBig, 'wm3')

const SIZES = {
  '--wm-line': `${(BRAND.join + BRAND.fall.w) / 100}em`,
  '--wm-stack': `${BRAND.crater.w / 100}em`,
  '--wm-stack-h': `${(BRAND.line + BRAND.fallBig.h + BRAND.depth) / 100}em`,
  '--wm-join': `${BRAND.join / 100}em`,
  '--wm-row': `${BRAND.line / 100}em`,
} as CSSProperties

function Word({ art, name }: { art: typeof CRATER; name: string }) {
  return <svg className={`wm-word ${name}`} viewBox={art.viewBox} style={art.style} aria-hidden dangerouslySetInnerHTML={art.inner} />
}

/** The Craterfall mark and wordmark. One em is the height of a capital. */
export function Logo() {
  return (
    <h1 className="wordmark" aria-label="Craterfall" style={SIZES}>
      <svg className="wm-mark" viewBox={BRAND.mark.box} aria-hidden dangerouslySetInnerHTML={MARK} />
      <span className="wm-words" aria-hidden>
        <Word art={CRATER} name="wm-crater" />
        <Word art={FALL} name="wm-fall" />
        <Word art={FALL_BIG} name="wm-fall-big" />
      </span>
    </h1>
  )
}
