import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  CheckSquare,
  Download,
  Images,
  Loader2,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react'
import AttachmentCard from './AttachmentCard.jsx'
import Lightbox from './Lightbox.jsx'
import { getAttachments } from '../api.js'
import { conversationDisplayName, formatCount } from '../utils.js'

const EMPTY_FILTERS = { q: '', kind: 'all', channel_id: '', from: '', to: '' }

export default function GalleryView({ conversations, initialChannelId = '', onCreateDownload }) {
  const [filters, setFilters] = useState({ ...EMPTY_FILTERS, channel_id: initialChannelId || '' })
  const [debouncedQ, setDebouncedQ] = useState('')
  const [items, setItems] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [selection, setSelection] = useState(() => new Set())
  const [lightbox, setLightbox] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [downloading, setDownloading] = useState(false)
  const selectionRef = useRef(selection)

  useEffect(() => {
    selectionRef.current = selection
  }, [selection])

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(filters.q.trim()), 350)
    return () => clearTimeout(timer)
  }, [filters.q])

  useEffect(() => {
    setSelection(new Set())
  }, [debouncedQ, filters.kind, filters.channel_id, filters.from, filters.to])

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    getAttachments(
      {
        channel_id: filters.channel_id || undefined,
        kind: filters.kind,
        q: debouncedQ || undefined,
        from: filters.from || undefined,
        to: filters.to || undefined,
        limit: 60,
        offset: 0,
      },
      { signal: controller.signal },
    )
      .then((data) => {
        setItems(data?.items || [])
        setTotal(data?.total || 0)
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return
        setError(err.message || 'Impossible de charger la galerie.')
        setItems([])
        setTotal(0)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [debouncedQ, filters.kind, filters.channel_id, filters.from, filters.to, reloadKey])

  const loadMore = async () => {
    if (loadingMore) return
    setLoadingMore(true)
    try {
      const data = await getAttachments({
        channel_id: filters.channel_id || undefined,
        kind: filters.kind,
        q: debouncedQ || undefined,
        from: filters.from || undefined,
        to: filters.to || undefined,
        limit: 60,
        offset: items.length,
      })
      setItems((previous) => [...previous, ...(data?.items || [])])
      setTotal(data?.total || 0)
    } catch (err) {
      setError(err.message || 'Impossible de charger la suite.')
    } finally {
      setLoadingMore(false)
    }
  }

  const toggleSelect = (attachment) => {
    setSelection((previous) => {
      const next = new Set(previous)
      if (next.has(attachment.id)) next.delete(attachment.id)
      else next.add(attachment.id)
      return next
    })
  }

  const togglePage = () => {
    const pageIds = items.map((item) => item.id)
    setSelection((previous) => {
      const allSelected = pageIds.length > 0 && pageIds.every((id) => previous.has(id))
      const next = new Set(previous)
      if (allSelected) pageIds.forEach((id) => next.delete(id))
      else pageIds.forEach((id) => next.add(id))
      return next
    })
  }

  const downloadSelection = async () => {
    if (!selection.size || downloading) return
    setDownloading(true)
    try {
      await onCreateDownload({ attachment_ids: [...selection] })
    } finally {
      setDownloading(false)
    }
  }

  const downloadAll = async () => {
    if (downloading) return
    setDownloading(true)
    try {
      await onCreateDownload({
        attachment_ids: null,
        channel_id: filters.channel_id || null,
        kind: filters.kind,
        q: debouncedQ || undefined,
      })
    } finally {
      setDownloading(false)
    }
  }

  const update = (key, value) => setFilters((previous) => ({ ...previous, [key]: value }))
  const reset = () => {
    setFilters({ ...EMPTY_FILTERS })
    setDebouncedQ('')
  }

  const hasMore = items.length < total
  const allPageSelected = items.length > 0 && items.every((item) => selection.has(item.id))

  return (
    <div className="main-view">
      <div className="page">
        <header className="view-header">
          <div>
            <h1>
              <Images size={20} /> Galerie des pièces jointes
            </h1>
            <p>Parcourez les fichiers du pack, sélectionnez ceux à conserver et lancez un téléchargement.</p>
          </div>
          <div className="view-header-actions">
            <button type="button" className="btn btn-secondary" onClick={downloadAll} disabled={downloading}>
              <Download size={16} />
              Tout télécharger
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={downloadSelection}
              disabled={!selection.size || downloading}
            >
              {downloading ? <Loader2 size={16} className="spin" /> : <Download size={16} />}
              Télécharger la sélection{selection.size ? ` (${selection.size})` : ''}
            </button>
          </div>
        </header>

        <form className="gallery-filters" onSubmit={(event) => event.preventDefault()}>
          <div className="gallery-search">
            <Search size={16} />
            <input
              type="search"
              className="input"
              placeholder="Filtrer par nom de fichier…"
              value={filters.q}
              onChange={(event) => update('q', event.target.value)}
            />
            {filters.q ? (
              <button
                type="button"
                className="input-clear"
                onClick={() => update('q', '')}
                aria-label="Effacer la recherche"
              >
                <Trash2 size={13} />
              </button>
            ) : null}
          </div>

          <select className="select" value={filters.kind} onChange={(event) => update('kind', event.target.value)}>
            <option value="all">Tous les types</option>
            <option value="image">Images</option>
            <option value="video">Vidéos</option>
            <option value="audio">Audio</option>
            <option value="file">Fichiers</option>
          </select>

          <select
            className="select select-wide"
            value={filters.channel_id}
            onChange={(event) => update('channel_id', event.target.value)}
          >
            <option value="">Toutes les conversations</option>
            {conversations.map((conversation) => (
              <option key={conversation.id} value={conversation.id}>
                {conversationDisplayName(conversation)}
              </option>
            ))}
          </select>

          <input
            type="date"
            className="input"
            value={filters.from}
            onChange={(event) => update('from', event.target.value)}
            title="Date de début"
          />
          <input
            type="date"
            className="input"
            value={filters.to}
            onChange={(event) => update('to', event.target.value)}
            title="Date de fin"
          />

          <button type="button" className="btn btn-ghost" onClick={reset}>
            <RotateCcw size={15} />
            Réinitialiser
          </button>
        </form>

        <div className="gallery-toolbar">
          <span className="view-count">
            {formatCount(total)} fichier{total > 1 ? 's' : ''} · {formatCount(items.length)} affiché
            {items.length > 1 ? 's' : ''}
          </span>
          <div className="gallery-toolbar-actions">
            {selection.size ? (
              <>
                <span className="selection-count selection-count-inline">
                  <CheckSquare size={14} />
                  {selection.size}
                </span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSelection(new Set())}>
                  Vider la sélection
                </button>
              </>
            ) : null}
            <button type="button" className="btn btn-ghost btn-sm" onClick={togglePage} disabled={!items.length}>
              <CheckSquare size={14} />
              {allPageSelected ? 'Désélectionner la page' : 'Tout sélectionner'}
            </button>
          </div>
        </div>

        {error ? (
          <div className="inline-alert inline-alert-error">
            <AlertTriangle size={17} />
            <span>{error}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReloadKey((key) => key + 1)}>
              Réessayer
            </button>
          </div>
        ) : null}

        {loading ? (
          <div className="gallery-grid" aria-hidden="true">
            {Array.from({ length: 12 }).map((_, index) => (
              <div key={index} className="skeleton skeleton-gallery" />
            ))}
          </div>
        ) : null}

        {!loading && items.length === 0 && !error ? (
          <div className="empty">
            <span className="empty-icon">
              <Images size={28} />
            </span>
            <p>Aucune pièce jointe</p>
            <span className="hint">Modifiez les filtres ou importez un autre pack.</span>
          </div>
        ) : null}

        {!loading && items.length > 0 ? (
          <>
            <div className="gallery-grid">
              {items.map((attachment) => (
                <AttachmentCard
                  key={attachment.id}
                  attachment={attachment}
                  variant="gallery"
                  selected={selection.has(attachment.id)}
                  onToggleSelect={toggleSelect}
                  onOpen={setLightbox}
                />
              ))}
            </div>
            <div className="load-more-row">
              <span className="hint">
                {formatCount(items.length)} sur {formatCount(total)} fichiers
              </span>
              {hasMore ? (
                <button type="button" className="btn btn-secondary" onClick={loadMore} disabled={loadingMore}>
                  {loadingMore ? <Loader2 size={15} className="spin" /> : null}
                  {loadingMore ? 'Chargement…' : 'Charger plus'}
                </button>
              ) : null}
            </div>
          </>
        ) : null}
      </div>

      <Lightbox item={lightbox} onClose={() => setLightbox(null)} />
    </div>
  )
}
