import { useEffect, useState } from 'react'
import { AlertTriangle, Download, ExternalLink, FileQuestion, X } from 'lucide-react'
import { formatBytes, formatDateTime, kindLabel, shorten } from '../utils.js'

/**
 * Visionneuse plein écran pour une pièce jointe (image, vidéo, audio, fichier).
 * Les URLs CDN Discord peuvent expirer : on affiche un état d'erreur propre.
 */
export default function Lightbox({ item, onClose }) {
  const [mediaFailed, setMediaFailed] = useState(false)

  useEffect(() => {
    setMediaFailed(false)
  }, [item?.url])

  useEffect(() => {
    if (!item) return undefined
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose?.()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [item, onClose])

  if (!item) return null

  const isImage = item.kind === 'image'
  const isVideo = item.kind === 'video'
  const isAudio = item.kind === 'audio'

  return (
    <div
      className="lightbox"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose?.()
      }}
      role="dialog"
      aria-modal="true"
      aria-label={`Aperçu de ${item.filename}`}
    >
      <div className="lightbox-panel">
        <header className="lightbox-header">
          <div className="lightbox-title">
            <span className="kind-chip">{kindLabel(item.kind)}</span>
            <strong title={item.filename}>{shorten(item.filename, 70)}</strong>
            <span className="lightbox-meta">
              {item.size ? formatBytes(item.size) : ''}
              {item.timestamp ? ` · ${formatDateTime(item.timestamp)}` : ''}
            </span>
          </div>
          <div className="lightbox-actions">
            <a className="icon-btn" href={item.url} target="_blank" rel="noreferrer" title="Ouvrir l'original">
              <ExternalLink size={17} />
            </a>
            <a className="icon-btn" href={item.url} download={item.filename} title="Télécharger le fichier">
              <Download size={17} />
            </a>
            <button type="button" className="icon-btn" onClick={onClose} title="Fermer" aria-label="Fermer">
              <X size={18} />
            </button>
          </div>
        </header>

        <div className="lightbox-stage">
          {isImage && !mediaFailed ? (
            <img src={item.url} alt={item.filename} onError={() => setMediaFailed(true)} />
          ) : isVideo && !mediaFailed ? (
            <video src={item.url} controls autoPlay />
          ) : isAudio ? (
            <div className="lightbox-file">
              <audio src={item.url} controls autoPlay />
              <strong>{item.filename}</strong>
            </div>
          ) : (
            <div className="lightbox-file">
              {mediaFailed ? <AlertTriangle size={46} /> : <FileQuestion size={46} />}
              <strong>{item.filename}</strong>
              <span className="hint">
                {mediaFailed
                  ? 'Ce lien CDN Discord est probablement expiré. Relancez un job de téléchargement pour récupérer le fichier.'
                  : "Aperçu non disponible pour ce type de fichier."}
              </span>
            </div>
          )}
        </div>

        <footer className="lightbox-footer">
          <span className="hint">
            Lien CDN Discord — il peut expirer. En cas d'échec, utilisez le job de téléchargement.
          </span>
          {item.url ? (
            <span className="lightbox-url mono" title={item.url}>
              {shorten(item.url, 90)}
            </span>
          ) : (
            <span className="inline-alert inline-alert-error">
              <AlertTriangle size={14} /> URL manquante
            </span>
          )}
        </footer>
      </div>
    </div>
  )
}
