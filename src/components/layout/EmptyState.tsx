import type { ReactNode } from 'react'
import { SouqosMark } from '@/components/brand/Logo'

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-card border border-line bg-surface px-6 py-14 text-center">
      <SouqosMark size={48} tone="muted" />
      <h2 className="mt-1 text-lg text-fg">{title}</h2>
      <p className="max-w-sm text-sm leading-relaxed text-fg-muted">{body}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}
