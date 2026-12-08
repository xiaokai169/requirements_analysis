import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react'
import { useUIStore } from '../stores/uiStore'

const ICONS = {
  info: <Info size={15} className="text-accent" />,
  success: <CheckCircle2 size={15} className="text-success" />,
  warning: <AlertTriangle size={15} className="text-warning" />,
  error: <XCircle size={15} className="text-danger" />
}

/** 右下角轻提示 */
export default function Toasts(): JSX.Element {
  const toasts = useUIStore((s) => s.toasts)
  const dismiss = useUIStore((s) => s.dismissToast)

  return (
    <div className="pointer-events-none fixed bottom-9 right-4 z-[60] flex w-[360px] flex-col gap-2">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="pointer-events-auto flex items-start gap-2 rounded-lg border border-line bg-surface-raised px-3 py-2.5 shadow-xl"
        >
          <div className="mt-0.5 shrink-0">{ICONS[toast.type]}</div>
          <div className="min-w-0 flex-1">
            <p className="text-[12px] text-content">{toast.message}</p>
            {toast.detail && (
              <p className="mt-0.5 break-words text-[11px] leading-4 text-content-muted">{toast.detail}</p>
            )}
          </div>
          <button
            className="shrink-0 rounded p-0.5 text-content-muted hover:bg-surface-muted"
            onClick={() => dismiss(toast.id)}
          >
            <X size={12} />
          </button>
        </div>
      ))}
    </div>
  )
}
