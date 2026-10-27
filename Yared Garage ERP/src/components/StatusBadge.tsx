interface StatusBadgeProps {
  status: string
}

const styles: Record<string, string> = {
  'In Progress': 'bg-blue-100 text-blue-700 ring-blue-200',
  'Waiting for Parts': 'bg-amber-100 text-amber-700 ring-amber-200',
  Completed: 'bg-emerald-100 text-emerald-700 ring-emerald-200',
  Ready: 'bg-emerald-100 text-emerald-700 ring-emerald-200',
  'In service': 'bg-sky-100 text-sky-700 ring-sky-200',
  Inspection: 'bg-violet-100 text-violet-700 ring-violet-200',
  Overdue: 'bg-red-100 text-red-700 ring-red-200',
  'Partially Paid': 'bg-amber-100 text-amber-700 ring-amber-200',
  Paid: 'bg-emerald-100 text-emerald-700 ring-emerald-200',
}

export function StatusBadge({ status }: StatusBadgeProps) {
  const className = styles[status] ?? 'bg-slate-100 text-slate-700 ring-slate-200'

  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${className}`}>
      {status}
    </span>
  )
}
