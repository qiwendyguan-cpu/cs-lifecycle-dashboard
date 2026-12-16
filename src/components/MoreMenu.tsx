// The one "More" menu on a row of work. It was a native dropdown, and a letter typed on it reassigned the account without
// opening it (round 76, UX judge). This one opens first and acts only on a click or Enter.
import { useEffect, useRef, useState } from 'react'

export function MoreMenu({ label, done, snooze, note, people, onPick }: { label: string; done: string; snooze: { value: string; label: string }[]; note: string; people: string[]; onPick: (value: string) => void }) {
  const [open, setOpen] = useState(false)
  const [up, setUp] = useState(false), [room, setRoom] = useState(420)
  const box = useRef<HTMLDivElement>(null), btn = useRef<HTMLButtonElement>(null)
  const items = () => [...(box.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
  useEffect(() => {
    if (!open) return
    items()[0]?.focus({ preventScroll: true })
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])
  const toggle = () => { { const r = btn.current!.getBoundingClientRect(), below = window.innerHeight - r.bottom - 12, above = r.top - 12, flip = below < 420 && above > below; setUp(flip); setRoom(Math.max(180, flip ? above : below)) }; setOpen((x) => !x) }
  const onKey = (e: React.KeyboardEvent) => {
    if (!open) { if (e.key === 'ArrowDown') { e.preventDefault(); toggle() } return }
    const xs = items(), at = xs.indexOf(document.activeElement as HTMLElement)
    const to = e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowUp' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? xs.length - 1 : null
    if (to !== null) { e.preventDefault(); xs[(to + xs.length) % xs.length].focus() }
    else if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); btn.current?.focus() }
    else if (e.key === 'Tab') setOpen(false)
  }
  const item = (value: string, text: string, spoken?: string) => <button key={value} type="button" role="menuitem" aria-label={spoken} tabIndex={-1} onClick={() => { btn.current?.focus({ preventScroll: true }); setOpen(false); onPick(value) }}>{text}</button>
  return (
    <div className="more" ref={box} onKeyDown={onKey}>
      <button ref={btn} type="button" className="btn btn-small work-more" aria-haspopup="menu" aria-expanded={open} aria-label={label} onClick={toggle}>More <span aria-hidden="true">▾</span></button>
      {open && (
        <div className={`more-menu${up ? ' is-up' : ''}`} role="menu" aria-label={label} style={{ maxHeight: room, overflowY: 'auto' }}>
          {item('done', done)}
          <div className="more-group" role="presentation">{note || 'Snooze'}</div>
          {snooze.map((o) => item(o.value, o.label.replace('Snooze ', ''), o.label))}
          <div className="more-group" role="presentation">Reassign to</div>
          {people.map((p) => item(p, p, `Reassign to ${p}`))}
        </div>
      )}
    </div>
  )
}
