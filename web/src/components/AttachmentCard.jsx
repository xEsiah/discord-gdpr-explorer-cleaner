import { useEffect, useState } from 'react'
import { AlertTriangle, FileText, ImageOff, Music, Play, Video, ZoomIn } from 'lucide-react'
import { cx, formatBytes, formatDateTime, kindLabel, shorten } from '../utils.js'

function KindIcon({ kind, size = 18 }) {
  if (kind === 'video') return <Video size={size} />
  if (kind === 'audio') return <Music size={size} />
  if (kind === 'file') return <FileText size={size} />
  return <ImageOff size={size} />
}

function ThumbImage({ attachment, alt, className }) {
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setFailed(false)
  }, [attachment.url])

  if (!attachment.url || failed) {
    return (
      <span className={cx('thumb-fallback', className)}>
        {failed ? <AlertTriangle size={22} /> : <KindIcon kind={attachment.kind} size={24} />}
        <span className="thumb-fallback-text">{failed ? 'Lien expiré' : kindLabel(attachment.kind)}</span>
      </span>
    )
  }

  return (
    <img
      src={attachment.url}
      alt={alt}
      loading="lazy"
      className={className}
      onError={() => setFailed(true)}
    />
  )
}

/**
 * Vignette de pièce jointe.
 * - variant="inline" : miniatures dans un message
 * - variant="gallery" : carte de la galerie, avec case de sélection
 */
export default function AttachmentCard({
  attachment,
  variant = 'inline',
  selected = false,
  onToggleSelect,
  onOpen,
}) {
  if (!attachment) return null
  const isImage = attachment.kind === 'image'
  const open = () => onOpen?.(attachment)

  if (variant === 'gallery') {
    return (
      <div
        className={cx('gallery-card', selected && 'selected')}
        role="button"
        tabIndex={0}
        onClick={open}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            open()
          }
        }}
        title={attachment.filename}
      >
        <span className="gallery-thumb">
          {isImage ? (
            <ThumbImage attachment={attachment} alt={attachment.filename} className="gallery-img" />
          ) : (
            <span className="gallery-file">
              <KindIcon kind={attachment.kind} size={34} />
              <span>{kindLabel(attachment.kind)}</span>
            </span>
          )}
          <span className="gallery-kind">
            <KindIcon kind={attachment.kind} size={13} />
            {kindLabel(attachment.kind)}
          </span>
          {isImage ? (
            <span className="gallery-zoom" aria-hidden="true">
              <ZoomIn size={16} />
            </span>
          ) : null}
          <label
            className="gallery-check"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
            title={selected ? 'Retirer de la sélection' : 'Sélectionner'}
          >
            <input
              type="checkbox"
              className="checkbox"
              checked={selected}
              onChange={() => onToggleSelect?.(attachment)}
            />
          </label>
        </span>
        <span className="gallery-meta">
          <span className="gallery-name" title={attachment.filename}>
            {shorten(attachment.filename, 46)}
          </span>
          <span className="gallery-sub">
            {attachment.size ? formatBytes(attachment.size) : kindLabel(attachment.kind)}
            {attachment.timestamp ? ` · ${formatDateTime(attachment.timestamp)}` : ''}
          </span>
          {attachment.channel_name ? (
            <span className="gallery-channel" title={attachment.channel_name}>
              #{attachment.channel_name}
            </span>
          ) : null}
        </span>
      </div>
    )
  }

  if (!isImage) {
    return (
      <button type="button" className="attachment-file" onClick={open} title={attachment.filename}>
        <span className="attachment-file-icon">
          {attachment.kind === 'video' ? (
            <span className="attachment-play">
              <Play size={18} fill="currentColor" />
            </span>
          ) : (
            <KindIcon kind={attachment.kind} size={20} />
          )}
        </span>
        <span className="attachment-file-body">
          <span className="attachment-file-name">{shorten(attachment.filename, 42)}</span>
          <span className="attachment-file-sub">
            {kindLabel(attachment.kind)}
            {attachment.size ? ` · ${formatBytes(attachment.size)}` : ''}
          </span>
        </span>
      </button>
    )
  }

  return (
    <button type="button" className="attachment-thumb" onClick={open} title={attachment.filename}>
      <ThumbImage attachment={attachment} alt={attachment.filename} className="attachment-thumb-img" />
      <span className="attachment-thumb-overlay">
        <ZoomIn size={16} />
      </span>
    </button>
  )
}
