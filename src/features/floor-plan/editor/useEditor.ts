import { useCallback, useMemo, useReducer } from 'react'
import { renumber, type EdLayout, type Selection } from './model'

const LIMIT = 100

interface State {
  past: EdLayout[]
  present: EdLayout
  future: EdLayout[]
  selection: Selection
  /** The layout as last saved, to tell whether there are unsaved changes. */
  saved: EdLayout
  /** Layout before a drag started; the drag commits as one undo step. */
  dragBase: EdLayout | null
}

type Action =
  | { type: 'commit'; layout: EdLayout; selection?: Selection }
  | { type: 'preview'; layout: EdLayout }
  | { type: 'beginDrag' }
  | { type: 'endDrag' }
  | { type: 'select'; selection: Selection }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'saved'; layout: EdLayout }
  | { type: 'reset'; layout: EdLayout }

function reducer(locked: boolean) {
  return (s: State, a: Action): State => {
    switch (a.type) {
      case 'commit': {
        const present = renumber(a.layout, locked)
        return { ...s, past: [...s.past, s.present].slice(-LIMIT), present, future: [], selection: a.selection === undefined ? s.selection : a.selection, dragBase: null }
      }
      case 'preview':
        return { ...s, present: a.layout }
      case 'beginDrag':
        return { ...s, dragBase: s.present }
      case 'endDrag': {
        if (!s.dragBase) return s
        if (s.dragBase === s.present) return { ...s, dragBase: null }
        return { ...s, past: [...s.past, s.dragBase].slice(-LIMIT), present: renumber(s.present, locked), future: [], dragBase: null }
      }
      case 'select':
        return { ...s, selection: a.selection }
      case 'undo': {
        const prev = s.past[s.past.length - 1]
        if (!prev) return s
        return { ...s, past: s.past.slice(0, -1), present: prev, future: [s.present, ...s.future], selection: null }
      }
      case 'redo': {
        const next = s.future[0]
        if (!next) return s
        return { ...s, past: [...s.past, s.present], present: next, future: s.future.slice(1), selection: null }
      }
      case 'saved':
        return { ...s, saved: a.layout, present: a.layout }
      case 'reset':
        return { past: [], present: a.layout, future: [], selection: null, saved: a.layout, dragBase: null }
    }
  }
}

export function useEditor(initial: EdLayout, locked: boolean) {
  const reduce = useMemo(() => reducer(locked), [locked])
  const [s, dispatch] = useReducer(reduce, initial, (layout) => {
    const present = renumber(layout, locked)
    return { past: [], present, future: [], selection: null, saved: present, dragBase: null }
  })
  const commit = useCallback((layout: EdLayout, selection?: Selection) => dispatch({ type: 'commit', layout, selection }), [])
  const preview = useCallback((layout: EdLayout) => dispatch({ type: 'preview', layout }), [])
  const beginDrag = useCallback(() => dispatch({ type: 'beginDrag' }), [])
  const endDrag = useCallback(() => dispatch({ type: 'endDrag' }), [])
  const select = useCallback((selection: Selection) => dispatch({ type: 'select', selection }), [])
  const undo = useCallback(() => dispatch({ type: 'undo' }), [])
  const redo = useCallback(() => dispatch({ type: 'redo' }), [])
  const markSaved = useCallback((layout: EdLayout) => dispatch({ type: 'saved', layout }), [])
  const reset = useCallback((layout: EdLayout) => dispatch({ type: 'reset', layout }), [])
  return {
    layout: s.present,
    selection: s.selection,
    dirty: s.present !== s.saved,
    canUndo: s.past.length > 0,
    canRedo: s.future.length > 0,
    dragging: s.dragBase !== null,
    commit, preview, beginDrag, endDrag, select, undo, redo, markSaved, reset,
  }
}
export type Editor = ReturnType<typeof useEditor>
