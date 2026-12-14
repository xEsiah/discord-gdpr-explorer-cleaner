import { useEffect, useRef, useState } from 'react'
import {
  CheckSquare,
  Inbox,
  Loader2,
  MessageSquare,
  MessagesSquare,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import Avatar from './Avatar.jsx'
import MessageItem from './MessageItem.jsx'
import {
  conversationDisplayName,
  cx,
  formatCount,
  groupByDay,
  typeLabel,
} from '../utils.js'

function MessageSkeleton() {
  return (
    <div className="message-skeleton" aria-hidden="true">
      {Array.from({ length: 6 }).map((_, index) => (
        <div key={index} className="message-skeleton-row">
          <div className="skeleton skeleton-avatar" />
          <div className="message-skeleton-lines">
            <div className="skeleton skeleton-line" style={{ width: `${30 + ((index * 11) % 25)}%`, height: 11 }} />
            <div className="skeleton skeleton-line" style={{ width: `${55 + ((index * 17) % 40)}%` }} />
            {index % 3 === 0 ? <div className="skeleton skeleton-line skeleton-line-sm" style={{ width: '38%' }} /> : null}
          </div>
        </div>
      ))}
    </div>
  )
}

export default function MessageList({
  conversation,
  messages,
  loading,
  hasMore,
  loadingOlder,
  onLoadOlder,
  messageQuery,
  onMessageQuery,
  selectedIds,
  onToggleSelect,
  onSelectAll,
  onClearSelection,
  onDeleteSelection,
  onOpenAttachment,
  onCopyId,
  onRefresh,
  focus,
  onFocusHandled,
}) {
  const scrollRef = useRef(null)
  const [flashId, setFlashId] = useState(null)
  const [focusAttempts, setFocusAttempts] = useState(0)
  const loadedForKey = useRef(null)
  const prevConversation = useRef(null)

  const focusId =
    focus && conversation && focus.channelId === conversation.id ? focus.messageId : null

  const visibleMessages = (messages || []).filter(
    (message) => !conversation || message.channel_id === conversation.id,
  )
  const visibleCount = visibleMessages.length

  useEffect(() => {
    if (!conversation?.id) return
    if (prevConversation.current !== conversation.id) {
      prevConversation.current = conversation.id
      loadedForKey.current = null
      setFlashId(null)
      setFocusAttempts(0)
    }
  }, [conversation?.id])

  useEffect(() => {
    setFocusAttempts(0)
  }, [focusId])

  const scrollToBottom = () => {
    const element = scrollRef.current
    if (element) element.scrollTop = element.scrollHeight
  }

  // Positionnement initial : arriver sur le message le plus récent.
  useEffect(() => {
    if (loading || !conversation) return
    const key = `${conversation.id}:${messageQuery || ''}`
    if (focusId) {
      // Une navigation ciblée est en cours : ne pas forcer le bas de page.
      loadedForKey.current = key
      return
    }
    if (loadedForKey.current === key) return
    if (visibleCount === 0) return
    loadedForKey.current = key
    if (!messageQuery) {
      scrollToBottom()
    } else if (scrollRef.current) {
      scrollRef.current.scrollTop = 0
    }
  }, [loading, conversation, messageQuery, focusId, visibleCount])

  // Cible de focus : scroller vers le message, charger les pages plus anciennes si besoin.
  useEffect(() => {
    if (!focusId || loading) return
    const container = scrollRef.current
    if (!container) return

    const element = container.querySelector(`[data-message-id="${focusId}"]`)
    if (element) {
      element.scrollIntoView({ block: 'center', behavior: 'smooth' })
      setFlashId(focusId)
      onFocusHandled?.()
      return
    }

    if (hasMore && !loadingOlder && focusAttempts < 6) {
      setFocusAttempts((attempt) => attempt + 1)
      onLoadOlder?.()
    } else if (!hasMore && focusAttempts < 7) {
      onFocusHandled?.()
    }
  }, [focusId, loading, visibleCount, hasMore, loadingOlder, focusAttempts, onLoadOlder, onFocusHandled])

  useEffect(() => {
    if (!flashId) return undefined
    const timer = setTimeout(() => setFlashId(null), 2200)
    return () => clearTimeout(timer)
  }, [flashId])

  const handleLoadOlder = async () => {
    const container = scrollRef.current
    const previousHeight = container?.scrollHeight ?? 0
    const previousTop = container?.scrollTop ?? 0
    await onLoadOlder?.()
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const next = scrollRef.current
        if (!next) return
        next.scrollTop = next.scrollHeight - previousHeight + previousTop
      })
    })
  }

  if (!conversation) {
    return (
      <section className="chat chat-empty">
        <div className="empty empty-center">
          <span className="empty-icon empty-icon-lg">
            <MessagesSquare size={34} />
          </span>
          <h2>Sélectionnez une conversation</h2>
          <p>Choisissez un MP, un groupe ou un salon de serveur dans la colonne de gauche.</p>
          <p className="hint">
            Astuce : la recherche globale permet d'ouvrir directement un message précis.
          </p>
        </div>
      </section>
    )
  }

  const groups = groupByDay(visibleMessages)
  const allSelected = visibleMessages.length > 0 && visibleMessages.every((m) => selectedIds.has(m.id))
  let previousMessage = null

  return (
    <section className="chat" aria-label={`Messages de ${conversationDisplayName(conversation)}`}>
      <header className="chat-header">
        <Avatar
          url={conversation.avatar_url}
          name={conversationDisplayName(conversation)}
          id={conversation.id}
          type={conversation.type}
          className={cx('chat-header-avatar', `conv-avatar-${conversation.type}`)}
          iconSize={17}
        />
        <div className="chat-header-text">
          <h2>{conversationDisplayName(conversation)}</h2>
          <span className="chat-header-sub">
            <span className="chat-type-chip">{typeLabel(conversation.type)}</span>
            <span>{formatCount(conversation.message_count)} messages</span>
            <span>·</span>
            <span>{formatCount(conversation.attachment_count)} pièces jointes</span>
            {conversation.guild_name ? (
              <>
                <span>·</span>
                <span className="chat-guild">{conversation.guild_name}</span>
              </>
            ) : null}
          </span>
        </div>

        <div className="chat-header-actions">
          <div className="chat-search">
            <Search size={14} />
            <input
              type="search"
              className="input input-flat input-sm"
              placeholder="Filtrer ces messages…"
              value={messageQuery}
              onChange={(event) => onMessageQuery(event.target.value)}
              aria-label="Filtrer les messages de la conversation"
            />
            {messageQuery ? (
              <button type="button" className="input-clear" onClick={() => onMessageQuery('')} aria-label="Effacer le filtre">
                <X size={13} />
              </button>
            ) : null}
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onRefresh}
            title="Recharger les messages"
            aria-label="Recharger les messages"
          >
            <RefreshCw size={16} className={loading ? 'spin' : undefined} />
          </button>
        </div>
      </header>

      <div className="chat-scroll" ref={scrollRef}>
        {loading ? <MessageSkeleton /> : null}

        {!loading && hasMore ? (
          <div className="load-older">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleLoadOlder}
              disabled={loadingOlder}
            >
              {loadingOlder ? <Loader2 size={14} className="spin" /> : null}
              {loadingOlder ? 'Chargement…' : 'Charger les messages plus anciens'}
            </button>
          </div>
        ) : null}

        {!loading && visibleMessages.length === 0 ? (
          <div className="empty empty-center">
            <span className="empty-icon">
              {messageQuery ? <Search size={26} /> : <Inbox size={26} />}
            </span>
            <p>{messageQuery ? 'Aucun message ne correspond à ce filtre' : 'Aucun message dans cette conversation'}</p>
            <span className="hint">
              {messageQuery
                ? 'Essayez un autre terme ou effacez le filtre.'
                : 'Le pack ne contient que les messages envoyés par le propriétaire du compte.'}
            </span>
          </div>
        ) : null}

        {!loading &&
          groups.map((group) => {
            previousMessage = null
            return (
              <div key={group.key} className="message-group">
                <div className="date-sep">
                  <span>{group.label}</span>
                </div>
                {group.messages.map((message) => {
                  const previous = previousMessage
                  const previousTime = previous ? new Date(previous.timestamp).getTime() : 0
                  const currentTime = new Date(message.timestamp).getTime()
                  const grouped =
                    Boolean(previous) &&
                    previous.author_id === message.author_id &&
                    Number.isFinite(previousTime) &&
                    Number.isFinite(currentTime) &&
                    currentTime - previousTime < 5 * 60 * 1000
                  previousMessage = message
                  return (
                    <MessageItem
                      key={message.id}
                      message={message}
                      grouped={grouped}
                      selected={selectedIds.has(message.id)}
                      flash={flashId === message.id}
                      onToggleSelect={onToggleSelect}
                      onOpenAttachment={onOpenAttachment}
                      onCopyId={onCopyId}
                    />
                  )
                })}
              </div>
            )
          })}
      </div>

      <footer className="chat-footer">
        <MessageSquare size={13} />
        <span>
          Seuls vos propres messages figurent dans le pack. Les messages des autres participants ne sont
          pas disponibles.
        </span>
      </footer>
    </section>
  )
}
