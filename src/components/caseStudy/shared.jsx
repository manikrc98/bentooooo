import { useEffect, useRef, useState } from 'react'

// Shared pieces of the project page: bento tile grids, the section index and
// the paywall ending. Used by the public page and by the owner's editor.

export const GAP = 12

export function useColumns(ref) {
  const [state, setState] = useState({ cols: 4, unit: 200 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      const w = entry.contentRect.width
      const cols = w < 560 ? 2 : 4
      setState({ cols, unit: (w - GAP * (cols - 1)) / cols })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return state
}

// Captions sit under each tile in grey, like figure captions in the article
// (no pills on the artwork). Leading emoji are dropped to match that style.
export const CAPTION_SPACE = 30
export const cleanCaption = c => String(c || '').replace(/^(\p{Extended_Pictographic}|️|‍|\s)+/u, '')

export const tileKind = t => (t.stat !== undefined ? 'stat' : t.quote !== undefined ? 'quote' : 'image')

export function Tile({ tile, cols, captioned, editable, selected, onSelect }) {
  const [w, h] = String(tile.size || '1x1').split('x').map(Number)
  const span = Math.min(w, cols)
  const base = 'relative overflow-hidden rounded-2xl'
  const cell = { gridColumn: `span ${span}`, gridRow: `span ${h}` }
  const box = { background: tile.bg || '#f4f4f5', height: captioned ? `calc(100% - ${CAPTION_SPACE}px)` : '100%' }
  const kind = tileKind(tile)
  let inner
  if (kind === 'stat') {
    inner = (
      <div className={`${base} flex flex-col justify-end p-5`} style={box}>
        <span className={`${String(tile.stat).length > 6 ? 'text-3xl sm:text-4xl' : 'text-4xl sm:text-5xl'} font-bold tracking-tight text-zinc-900 leading-none whitespace-nowrap`}>{tile.stat}</span>
        {tile.label && <span className="mt-2 text-sm leading-snug text-zinc-600">{tile.label}</span>}
      </div>
    )
  } else if (kind === 'quote') {
    inner = (
      <div className={`${base} flex items-end p-5`} style={box}>
        <span className="text-lg sm:text-xl font-semibold leading-snug text-zinc-800">“{tile.quote}”</span>
      </div>
    )
  } else {
    inner = (
      <div className={base} style={box}>
        {tile.img
          ? (/\.(mp4|webm|mov|quicktime)([?#]|$)/i.test(tile.img)
            ? <video src={tile.img} autoPlay loop muted playsInline className="absolute inset-0 h-full w-full object-contain" />
            : <img src={tile.img} alt={cleanCaption(tile.caption)} loading="lazy" className="absolute inset-0 h-full w-full object-contain" />)
          : editable && <span className="absolute inset-0 grid place-items-center text-sm font-medium text-zinc-400">Add an image</span>}
      </div>
    )
  }
  return (
    <div style={cell} className={editable ? 'relative cursor-pointer' : undefined}
      onClick={editable ? e => { e.stopPropagation(); onSelect?.() } : undefined}>
      {inner}
      {editable && (
        <div className={`pointer-events-none absolute inset-x-0 top-0 rounded-2xl ring-2 transition ${selected ? 'ring-blue-500' : 'ring-transparent hover:ring-blue-300'}`}
          style={{ height: box.height }} />
      )}
      {captioned && (
        <p className="mt-2 truncate text-center text-[13px] text-zinc-400">{cleanCaption(tile.caption)}</p>
      )}
    </div>
  )
}

export function Tiles({ tiles, editable, selected, onSelect, onAdd }) {
  const ref = useRef(null)
  const { cols, unit } = useColumns(ref)
  const captioned = editable || tiles.some(t => t.caption)
  return (
    <div className="my-10">
      <div ref={ref} className="grid" style={{ gap: GAP, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: captioned ? unit + CAPTION_SPACE : unit }}>
        {tiles.map((t, i) => <Tile key={i} tile={t} cols={cols} captioned={captioned} editable={editable} selected={selected === i} onSelect={() => onSelect?.(i)} />)}
        {editable && onAdd && (
          <button type="button" onClick={e => { e.stopPropagation(); onAdd() }}
            className="rounded-2xl border-2 border-dashed border-zinc-300 text-sm font-medium text-zinc-400 hover:border-blue-400 hover:text-blue-500"
            style={{ height: `calc(100% - ${CAPTION_SPACE}px)` }}>+ Add tile</button>
        )}
      </div>
    </div>
  )
}

export const textOf = node => typeof node === 'string' ? node : Array.isArray(node) ? node.map(textOf).join('') : node?.props ? textOf(node.props.children) : ''
export const slugify = t => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')

// Index of the page's key sections, built from its ## headings.
export function SectionIndex({ sections, active, compact }) {
  if (sections.length < 2) return null
  const go = (e, id) => {
    e.preventDefault()
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    history.replaceState(null, '', `#${id}`)
  }
  if (compact) {
    return (
      <nav aria-label="On this page" className="mt-6 flex flex-wrap gap-2 xl:hidden">
        {sections.map(s => (
          <a key={s.id} href={`#${s.id}`} onClick={e => go(e, s.id)}
            className="rounded-full bg-white px-3 py-1 text-sm text-zinc-600 shadow-sm ring-1 ring-zinc-200 hover:text-zinc-900">{s.title}</a>
        ))}
      </nav>
    )
  }
  return (
    <nav aria-label="On this page" className="hidden xl:block fixed top-28 w-44" style={{ left: 'calc(50% - 24rem - 13rem)' }}>
      <p className="mb-3 text-xs font-medium uppercase tracking-wide text-zinc-400">On this page</p>
      <ul className="space-y-1 border-l border-zinc-200">
        {sections.map(s => (
          <li key={s.id}>
            <a href={`#${s.id}`} onClick={e => go(e, s.id)}
              className={`-ml-px block border-l-2 py-1 pl-3 text-sm transition-colors ${active === s.id ? 'border-zinc-900 font-medium text-zinc-900' : 'border-transparent text-zinc-500 hover:text-zinc-800'}`}>
              {s.title}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}

// Medium/NYT-style ending: a blurred teaser of what comes next, with a card on top.
// The blurred part is deliberately filler (no real content ships in the page source).
export const FILLER = [
  'We tested the first version with a handful of admins and watched where they paused, backtracked or asked for help.',
  'Each round changed something specific, from the order of the steps to how much the guide panel said at each point.',
  'The final screens brought the pieces together into one flow that a first-time admin could finish in a single sitting.',
]
export function Paywall({ title, body, sections = ['Iterations', 'Final screens'], img, email }) {
  return (
    <div className="relative my-16">
      <div aria-hidden="true" className="pointer-events-none select-none blur-[6px] opacity-70">
        {sections.map((h, i) => (
          <div key={h} className="mb-10">
            <h2 className="text-2xl font-semibold text-zinc-900 mb-3 tracking-tight">{h}</h2>
            <p className="text-[17px] leading-relaxed text-zinc-600 mb-4">{FILLER[i % FILLER.length]} {FILLER[(i + 1) % FILLER.length]}</p>
            {i === 0 && img && <img src={img} alt="" className="w-full rounded-2xl" />}
          </div>
        ))}
      </div>
      <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-gray-50 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-gray-50 to-transparent" />
      <div className="absolute inset-0 flex items-start justify-center pt-16 sm:pt-24">
        <div className="mx-4 max-w-md rounded-2xl bg-white p-7 text-center shadow-xl ring-1 ring-zinc-200">
          <div className="mx-auto mb-4 grid h-11 w-11 place-items-center rounded-full bg-zinc-900 text-white">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
          </div>
          <h3 className="text-xl font-semibold text-zinc-900">{title}</h3>
          <p className="mt-2 text-[15px] leading-relaxed text-zinc-600">{body}</p>
          {email && (
            <a href={`mailto:${email}`} className="mt-5 inline-block rounded-full bg-zinc-900 px-5 py-2.5 text-sm font-medium text-white hover:bg-zinc-700">Let's talk</a>
          )}
        </div>
      </div>
    </div>
  )
}

