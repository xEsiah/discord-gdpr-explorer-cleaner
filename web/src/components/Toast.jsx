import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'
import { cx } from '../utils.js'

const ICONS = {
  success: CheckCircle2,
  error: AlertTriangle,
  info: Info,
}

export default function ToastStack({ toasts, onDismiss }) {
  if (!toasts.length) return null
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((toast) => {
        const Icon = ICONS[toast.type] || Info
        return (
          <div key={toast.id} className={cx('toast', `toast-${toast.type}`)}>
            <span className="toast-icon">
              <Icon size={17} />
            </span>
            <p className="toast-text">{toast.message}</p>
            <button
              type="button"
              className="toast-close"
              onClick={() => onDismiss(toast.id)}
              aria-label="Fermer la notification"
            >
              <X size={14} />
            </button>
          </div>
        )
      })}
    </div>
  )
}
