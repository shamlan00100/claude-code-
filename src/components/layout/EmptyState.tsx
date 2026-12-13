import type { ReactNode } from 'react'

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-card border border-line bg-surface px-6 py-14 text-center">
      <h2 className="text-2xl text-fg">{title}</h2>
      <p className="max-w-sm text-sm leading-relaxed text-fg-muted">{body}</p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}
