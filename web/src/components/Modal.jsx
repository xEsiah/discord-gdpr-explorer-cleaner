import { useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'
import { cx } from '../utils.js'

/**
 * Modale accessible et réutilisable : fermeture par Échap, clic sur le fond,
 * focus initial dans le panneau.
 */
export default function Modal({
  title,
  subtitle,
  icon: Icon,
  onClose,
  children,
  footer,
  size = 'md',
  className,
  bodyClassName,
  closeLabel = 'Fermer',
}) {
  const titleId = useId()
  const panelRef = useRef(null)

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose?.()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    const preferred = panel.querySelector(
      'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled])',
    )
    const fallback = panel.querySelector('button:not([disabled]), [tabindex="0"]')
    const focusable = preferred || fallback
    if (focusable) focusable.focus({ preventScroll: true })
    else panel.focus({ preventScroll: true })
  }, [])

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.()
      }}
    >
      <div
        ref={panelRef}
        className={cx('modal', `modal-${size}`, className)}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header className="modal-header">
          {Icon ? (
            <span className="modal-header-icon">
              <Icon size={19} />
            </span>
          ) : null}
          <div className="modal-header-text">
            <h2 id={titleId}>{title}</h2>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={closeLabel} title={closeLabel}>
            <X size={18} />
          </button>
        </header>

        <div className={cx('modal-body', bodyClassName)}>{children}</div>

        {footer ? <footer className="modal-footer">{footer}</footer> : null}
      </div>
    </div>
  )
}
