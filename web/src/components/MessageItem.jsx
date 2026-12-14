import { Check, Copy, ExternalLink, Pin, Square, CheckSquare } from 'lucide-react'
import AttachmentCard from './AttachmentCard.jsx'
import Avatar from './Avatar.jsx'
import {
  cx,
  formatDateTime,
  formatTime,
  isUrl,
  splitLinks,
} from '../utils.js'

function MessageContent({ content }) {
  const parts = splitLinks(content)
  if (!parts.length) return null
  return (
    <p className="message-text">
      {parts.map((part, index) =>
        isUrl(part) ? (
          <a key={index} href={part} target="_blank" rel="noreferrer">
            {part}
          </a>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </p>
  )
}

function EmbedCard({ embed, index }) {
  if (!embed || typeof embed !== 'object') return null
  const hasContent = embed.title || embed.description || embed.url || embed.image?.url
  if (!hasContent) return null
  return (
    <div className="embed-card">
      <span className="embed-bar" aria-hidden="true" />
      <div className="embed-body">
        {embed.provider?.name ? <span className="embed-provider">{embed.provider.name}</span> : null}
        {embed.title ? (
          embed.url ? (
            <a className="embed-title" href={embed.url} target="_blank" rel="noreferrer">
              {embed.title}
            </a>
          ) : (
            <span className="embed-title">{embed.title}</span>
          )
        ) : null}
        {embed.description ? <p className="embed-description">{embed.description}</p> : null}
        {embed.image?.url ? (
          <img className="embed-image" src={embed.image.url} alt={embed.title || `Embed ${index + 1}`} loading="lazy" />
        ) : null}
        {embed.url ? (
          <a className="embed-link" href={embed.url} target="_blank" rel="noreferrer">
            <ExternalLink size={12} /> Ouvrir le lien
          </a>
        ) : null}
      </div>
    </div>
  )
}

export default function MessageItem({
  message,
  grouped = false,
  selected = false,
  flash = false,
  onToggleSelect,
  onOpenAttachment,
  onCopyId,
}) {
  const attachments = Array.isArray(message.attachments) ? message.attachments : []
  const embeds = Array.isArray(message.embeds) ? message.embeds : []

  return (
    <article
      className={cx(
        'message',
        grouped && 'message-grouped',
        message.is_me && 'is-me',
        selected && 'selected',
        flash && 'flash',
      )}
      data-message-id={message.id}
    >
      <div className="message-check">
        <button
          type="button"
          className={cx('check-toggle', selected && 'checked')}
          onClick={() => onToggleSelect?.(message)}
          title={selected ? 'Désélectionner ce message' : 'Sélectionner ce message'}
          aria-pressed={selected}
          aria-label={selected ? 'Désélectionner ce message' : 'Sélectionner ce message'}
        >
          {selected ? <CheckSquare size={16} /> : <Square size={16} />}
        </button>
      </div>

      <div className="message-gutter">
        {!grouped ? (
          <Avatar
            url={message.author_avatar_url}
            name={message.author_name}
            id={message.author_id || message.author_name}
            type="user"
            className="message-avatar"
            iconSize={18}
          />
        ) : (
          <span className="message-time-hover" title={formatDateTime(message.timestamp)}>
            {formatTime(message.timestamp)}
          </span>
        )}
      </div>

      <div className="message-body">
        {!grouped ? (
          <header className="message-head">
            <span className="message-author">{message.author_name || 'Auteur inconnu'}</span>
            {message.is_me ? (
              <span className="me-tag" title="Message envoyé par le propriétaire du pack">
                moi
              </span>
            ) : null}
            <time className="message-time" dateTime={message.timestamp} title={formatDateTime(message.timestamp)}>
              {formatDateTime(message.timestamp)}
            </time>
            {message.pinned ? (
              <span className="pinned-tag" title="Message épinglé">
                <Pin size={11} /> épinglé
              </span>
            ) : null}
          </header>
        ) : null}

        {message.content ? <MessageContent content={message.content} /> : null}

        {attachments.length ? (
          <div className={cx('attachments-inline', attachments.length > 1 && 'attachments-multi')}>
            {attachments.map((attachment) => (
              <AttachmentCard
                key={attachment.id || `${attachment.url}-${attachment.filename}`}
                attachment={attachment}
                variant="inline"
                onOpen={onOpenAttachment}
              />
            ))}
          </div>
        ) : null}

        {embeds.length ? (
          <div className="embeds">
            {embeds.map((embed, index) => (
              <EmbedCard key={embed?.url || embed?.title || index} embed={embed} index={index} />
            ))}
          </div>
        ) : null}
      </div>

      <div className="message-actions">
        <button
          type="button"
          className="icon-btn icon-btn-sm"
          onClick={() => onToggleSelect?.(message)}
          title={selected ? 'Désélectionner' : 'Sélectionner'}
        >
          {selected ? <Check size={15} /> : <Square size={15} />}
        </button>
        <button
          type="button"
          className="icon-btn icon-btn-sm"
          onClick={() => onCopyId?.(message.id)}
          title="Copier l'ID du message"
          aria-label="Copier l'ID du message"
        >
          <Copy size={15} />
        </button>
      </div>
    </article>
  )
}
