// Edit a field in place. Each editable field names the Salesforce field it writes back to;
// read-only fields name their source instead. Saved in this browser in the demo.
import { useState, useEffect, useRef } from 'react'
import { SF_FIELD, EDITS_KEY, READ_ONLY_SOURCE, type EditKey, type EditStore } from '../data/edits.ts'
import { useLocalState } from '../localState.ts'

/** `binding` lets a field keep its own store (the CSM forecast call has one already). */
export function EditableField({ id, field, label, value, options, placeholder, binding }: {
  id: string; field: EditKey; label: string; value: string; options?: string[]; placeholder?: string
  binding?: { edited: boolean; save: (v: string) => void; revert: () => void }
}) {
  const [store, setStore] = useLocalState<EditStore>(EDITS_KEY, {})
  const [editing, setEditing] = useState(false)
  // Round 48 (judges): after Save, Cancel or Escape, focus returns to the field, not the page.
  const editBtn = useRef<HTMLButtonElement>(null)
  const wasEditing = useRef(false)
  useEffect(() => { if (wasEditing.current && !editing) editBtn.current?.focus(); wasEditing.current = editing }, [editing])
  // 48j (CS Ops): the name is selected on open, so typing replaces it instead of appending.
  const textInput = useRef<HTMLInputElement>(null)
  useEffect(() => { if (editing) textInput.current?.select() }, [editing])
  const [draft, setDraft] = useState(value)
  const edited = binding ? binding.edited : store[id]?.[field] !== undefined
  const save = (v: string, now: number) => {
    if (binding) binding.save(v)
    else setStore((s) => ({ ...s, [id]: { ...s[id], [field]: v, at: { ...s[id]?.at, [field]: now } } }))
    setEditing(false)
  }
  const revert = () =>
    binding
      ? binding.revert()
      : setStore((s) => {
          const next = { ...s[id] }
          delete next[field]
          if (next.at) delete next.at[field]
          return { ...s, [id]: next }
        })
  const inputId = `edit-${id}-${field}`
  return (
    <div className={`editable${editing ? ' editing' : ''}`}>
      <dt><label htmlFor={inputId}>{label}</label></dt>
      <dd>
        {editing ? (
          <form className="edit-form" onSubmit={(e) => { e.preventDefault(); save(draft.trim(), Date.now()) }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setEditing(false) } }}>
            {options ? (
              <select id={inputId} className="select" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus>
                {options.map((o) => <option key={o}>{o}</option>)}
              </select>
            ) : (
              <input id={inputId} className="input" value={draft} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), setEditing(false))} ref={textInput} autoFocus />
            )}
            <button className="btn btn-primary" type="submit">Save</button>
            <button className="btn" type="button" onClick={() => setEditing(false)}>Cancel</button>
          </form>
        ) : (
          <button ref={editBtn} className="edit-value" title={`Edit · saved in this browser; in production it writes back to Salesforce ${SF_FIELD[field]}`} onClick={() => { setDraft(value); setEditing(true) }} aria-label={`Edit ${label}: ${value || 'empty'}`}>
            <span>{value || <span className="muted">{placeholder ?? 'Add'}</span>}</span>
            <span className="edit-pencil" aria-hidden="true">✎</span>
          </button>
        )}
        {edited && (
          <div className="edit-meta small muted" title={`Writes back to Salesforce ${SF_FIELD[field]}`}>
            {/* 48i (CS Ops): short, since the section intro already says it syncs; the field name stays in the tooltip. */}
            Saved · <button className="link-btn" onClick={revert} aria-label={`Undo ${label} change`}>Undo</button>
          </div>
        )}
      </dd>
    </div>
  )
}

export function ReadOnlyField({ label, source, children }: { label: string; source: keyof typeof READ_ONLY_SOURCE; children: React.ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {children}
        <div className="edit-meta small muted" title="Read-only here: change it in the source system">From {READ_ONLY_SOURCE[source]}</div>
      </dd>
    </div>
  )
}
