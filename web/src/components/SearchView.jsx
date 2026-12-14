import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  Hash,
  Inbox,
  Loader2,
  Paperclip,
  Pin,
  RotateCcw,
  Search,
  Sparkles,
} from 'lucide-react'
import AttachmentCard from './AttachmentCard.jsx'
import Avatar from './Avatar.jsx'
import { searchMessages } from '../api.js'
import {
  conversationDisplayName,
  cx,
  escapeRegExp,
  formatCount,
  formatDateTime,
  shorten,
} from '../utils.js'

const EMPTY = {
  q: '',
  type: 'all',
  channel_id: '',
  from: '',
  to: '',
  has: 'all',
}

function Highlight({ text, query }) {
  const raw = String(text || '')
  if (!query || !raw) return raw
  const pattern = new RegExp(`(${escapeRegExp(query)})`, 'ig')
  const parts = raw.split(pattern)
  const needle = query.toLowerCase()
  return parts.map((part, index) =>
    part.toLowerCase() === needle ? <mark key={index}>{part}</mark> : <span key={index}>{part}</span>,
  )
}

export default function SearchView({ conversations, onOpenResult, onOpenAttachment }) {
  const [draft, setDraft] = useState(EMPTY)
  const [applied, setApplied] = useState(null)
  const [items, setItems] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!applied) return undefined
    const controller = new AbortController()
    setLoading(true)
    setError('')
    searchMessages(
      {
        q: applied.q || undefined,
        type: applied.type,
        channel_id: applied.channel_id || undefined,
        from: applied.from || undefined,
        to: applied.to || undefined,
        has: applied.has,
        limit: 50,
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
        setError(err.message || 'Recherche impossible.')
        setItems([])
        setTotal(0)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [applied, reloadKey])

  const submit = (event) => {
    event?.preventDefault()
    setApplied({ ...draft })
  }

  const reset = () => {
    setDraft(EMPTY)
    setApplied(null)
    setItems([])
    setTotal(0)
    setError('')
  }

  const loadMore = async () => {
    if (!applied || loadingMore) return
    setLoadingMore(true)
    try {
      const data = await searchMessages({
        q: applied.q || undefined,
        type: applied.type,
        channel_id: applied.channel_id || undefined,
        from: applied.from || undefined,
        to: applied.to || undefined,
        has: applied.has,
        limit: 50,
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

  const hasMore = items.length < total

  return (
    <div className="main-view">
      <div className="page">
        <header className="view-header">
          <div>
            <h1>
              <Search size={20} /> Recherche globale
            </h1>
            <p>Trouvez un message dans tout le pack, puis ouvrez-le directement dans sa conversation.</p>
          </div>
          <span className="view-count">{applied ? `${formatCount(total)} résultat${total > 1 ? 's' : ''}` : 'Tous les messages'}</span>
        </header>

        <form className="search-form" onSubmit={submit}>
          <div className="search-main">
            <Search size={18} />
            <input
              type="search"
              className="input input-xl"
              placeholder="Texte à rechercher… (vide = tous les messages)"
              value={draft.q}
              onChange={(event) => setDraft((previous) => ({ ...previous, q: event.target.value }))}
              autoFocus
            />
            <button type="submit" className="btn btn-primary" disabled={loading}>
              {loading ? <Loader2 size={16} className="spin" /> : <Search size={16} />}
              Rechercher
            </button>
          </div>

          <div className="filter-grid">
            <label className="field">
              <span className="label">Type de conversation</span>
              <select
                className="select"
                value={draft.type}
                onChange={(event) => setDraft((previous) => ({ ...previous, type: event.target.value }))}
              >
                <option value="all">Tous</option>
                <option value="dm">MP</option>
                <option value="group">Groupes</option>
                <option value="server">Serveurs</option>
              </select>
            </label>

            <label className="field">
              <span className="label">Salon / conversation</span>
              <select
                className="select"
                value={draft.channel_id}
                onChange={(event) => setDraft((previous) => ({ ...previous, channel_id: event.target.value }))}
              >
                <option value="">Toutes les conversations</option>
                {conversations.map((conversation) => (
                  <option key={conversation.id} value={conversation.id}>
                    {conversationDisplayName(conversation)}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span className="label">
                <CalendarDays size={13} /> Du
              </span>
              <input
                type="date"
                className="input"
                value={draft.from}
                onChange={(event) => setDraft((previous) => ({ ...previous, from: event.target.value }))}
              />
            </label>

            <label className="field">
              <span className="label">
                <CalendarDays size={13} /> Au
              </span>
              <input
                type="date"
                className="input"
                value={draft.to}
                onChange={(event) => setDraft((previous) => ({ ...previous, to: event.target.value }))}
              />
            </label>

            <label className="field">
              <span className="label">Contenu</span>
              <select
                className="select"
                value={draft.has}
                onChange={(event) => setDraft((previous) => ({ ...previous, has: event.target.value }))}
              >
                <option value="all">Tous</option>
                <option value="file">Avec fichier</option>
                <option value="image">Avec image</option>
                <option value="link">Avec lien</option>
              </select>
            </label>

            <div className="field filter-actions">
              <button type="button" className="btn btn-ghost btn-block" onClick={reset}>
                <RotateCcw size={15} />
                Réinitialiser
              </button>
            </div>
          </div>
        </form>

        {error ? (
          <div className="inline-alert inline-alert-error search-error">
            <AlertTriangle size={17} />
            <span>{error}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setReloadKey((key) => key + 1)}>
              Réessayer
            </button>
          </div>
        ) : null}

        {!applied && !loading ? (
          <div className="empty search-empty">
            <span className="empty-icon empty-icon-lg">
              <Sparkles size={30} />
            </span>
            <h2>Que cherchez-vous ?</h2>
            <p>Entrez un texte, choisissez un salon ou filtrez par date et par type de contenu.</p>
            <span className="hint">
              La recherche ne porte que sur votre côté de l'historique : les messages envoyés par les autres
              participants ne sont pas dans le pack.
            </span>
          </div>
        ) : null}

        {loading ? (
          <div className="result-list">
            {Array.from({ length: 5 }).map((_, index) => (
              <div key={index} className="skeleton skeleton-result" />
            ))}
          </div>
        ) : null}

        {!loading && applied && items.length === 0 && !error ? (
          <div className="empty search-empty">
            <span className="empty-icon">
              <Inbox size={26} />
            </span>
            <p>Aucun message trouvé</p>
            <span className="hint">Essayez un autre terme, une autre plage de dates ou un autre filtre.</span>
          </div>
        ) : null}

        {!loading && items.length > 0 ? (
          <>
            <div className="result-list">
              {items.map((message) => {
                const attachments = Array.isArray(message.attachments) ? message.attachments : []
                return (
                  <div
                    key={message.id}
                    className="search-result"
                    role="button"
                    tabIndex={0}
                    onClick={() => onOpenResult(message)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        onOpenResult(message)
                      }
                    }}
                    title="Ouvrir dans la conversation"
                  >
                    <Avatar
                      url={message.author_avatar_url}
                      name={message.author_name}
                      id={message.author_id || message.author_name}
                      type="user"
                      className="search-avatar"
                      iconSize={16}
                    />
                    <div className="search-result-body">
                      <div className="search-result-top">
                        <span className="search-channel">
                          <Hash size={12} />
                          {message.channel_name || conversationDisplayName(
                            conversations.find((conversation) => conversation.id === message.channel_id),
                          ) || message.channel_id}
                        </span>
                        <span className="search-author">{message.author_name}</span>
                        <time className="search-date" dateTime={message.timestamp}>
                          {formatDateTime(message.timestamp)}
                        </time>
                        {message.pinned ? (
                          <span className="pinned-tag">
                            <Pin size={10} /> épinglé
                          </span>
                        ) : null}
                        <span className="search-open">
                          Ouvrir <ArrowUpRight size={13} />
                        </span>
                      </div>

                      {message.content ? (
                        <p className="search-content">{Highlight({ text: message.content, query: applied?.q })}</p>
                      ) : (
                        <p className="search-content muted">(sans contenu texte)</p>
                      )}

                      {attachments.length ? (
                        <div
                          className="search-attachments"
                          onClick={(event) => event.stopPropagation()}
                          onKeyDown={(event) => event.stopPropagation()}
                        >
                          <span className="search-attachment-count">
                            <Paperclip size={13} />
                            {attachments.length} pièce{attachments.length > 1 ? 's' : ''} jointe
                            {attachments.length > 1 ? 's' : ''}
                          </span>
                          <div className="search-thumbs">
                            {attachments.slice(0, 4).map((attachment) => (
                              <AttachmentCard
                                key={attachment.id}
                                attachment={attachment}
                                variant="inline"
                                onOpen={onOpenAttachment}
                              />
                            ))}
                          </div>
                        </div>
                      ) : null}

                      <span className="search-id mono" title={message.id}>
                        ID {shorten(message.id, 24)}
                      </span>
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="load-more-row">
              <span className="hint">
                {formatCount(items.length)} sur {formatCount(total)} résultats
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
    </div>
  )
}
