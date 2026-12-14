import {
  CheckCircle2,
  Copy,
  Download,
  EyeOff,
  FolderDown,
  Images,
  MessageSquare,
  Paperclip,
  ShieldAlert,
  Trash2,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import Avatar from './Avatar.jsx'
import { api } from '../api.js'
import {
  conversationDisplayName,
  cx,
  formatCount,
  formatDateTime,
  formatShortDate,
  typeLabel,
} from '../utils.js'

function DetailAvatar({ conversation }) {
  const name = conversationDisplayName(conversation)
  if (conversation.type === 'server') {
    return (
      <Avatar
        url={conversation.avatar_url}
        name={name}
        id={conversation.id}
        type="server"
        className={cx('detail-avatar', 'conv-avatar-server')}
        iconSize={26}
      />
    )
  }
  return (
    <Avatar
      url={conversation.avatar_url}
      name={name}
      id={conversation.id}
      type={conversation.type}
      className={cx('detail-avatar', `conv-avatar-${conversation.type}`)}
      iconSize={26}
    />
  )
}

export default function ConversationDetails({
  conversation,
  selectionCount,
  onDownloadImages,
  onDownloadAll,
  onOpenGallery,
  onDeleteConversation,
  onDeleteSelection,
  onClearSelection,
  onCopyId,
  onImportClick,
  onRefreshConversations,
}) {
  if (!conversation) {
    return (
      <aside className="details" aria-label="Détails de la conversation">
        <div className="details-empty">
          <span className="empty-icon">
            <MessageSquare size={24} />
          </span>
          <p>Aucune conversation sélectionnée</p>
          <span className="hint">Les détails et les actions rapides apparaîtront ici.</span>
          {onImportClick ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onImportClick}>
              Importer un pack
            </button>
          ) : null}
        </div>
      </aside>
    )
  }

  const participants = Array.isArray(conversation.participants) ? conversation.participants : []
  const visibleParticipants = participants.slice(0, 8)

  return (
    <aside className="details" aria-label={`Détails de ${conversationDisplayName(conversation)}`}>
      <div className="details-hero">
        <DetailAvatar conversation={conversation} />
        <h2 title={conversationDisplayName(conversation)}>{conversationDisplayName(conversation)}</h2>
        <div className="details-badges">
          <span className={cx('conv-badge', `conv-badge-${conversation.type}`)}>{typeLabel(conversation.type)}</span>
          {conversation.guild_name ? <span className="detail-guild">{conversation.guild_name}</span> : null}
        </div>
        <button
          type="button"
          className="detail-id"
          onClick={() => onCopyId?.(conversation.id)}
          title="Copier l'ID de la conversation"
        >
          <span className="mono">{conversation.id}</span>
          <Copy size={12} />
        </button>
      </div>

      <div className="details-stats">
        <div className="detail-stat">
          <MessageSquare size={16} />
          <strong>{formatCount(conversation.message_count)}</strong>
          <span>messages</span>
        </div>
        <div className="detail-stat">
          <Paperclip size={16} />
          <strong>{formatCount(conversation.attachment_count)}</strong>
          <span>fichiers</span>
        </div>
        <div className="detail-stat">
          <Users size={16} />
          <strong>{formatCount(participants.length)}</strong>
          <span>participant{participants.length > 1 ? 's' : ''}</span>
        </div>
        <div className="detail-stat">
          <span className="detail-stat-dot" />
          <strong>{formatShortDate(conversation.last_message_at) || '—'}</strong>
          <span>dernier message</span>
        </div>
      </div>

      <section className="detail-section">
        <h3>Dernier message</h3>
        {conversation.last_message_at ? (
          <p className="detail-last-message">
            {conversation.last_message_preview || <span className="muted">Sans contenu texte</span>}
          </p>
        ) : (
          <p className="muted">Aucun message.</p>
        )}
        {conversation.last_message_at ? (
          <span className="hint">{formatDateTime(conversation.last_message_at)}</span>
        ) : null}
      </section>

      {visibleParticipants.length ? (
        <section className="detail-section">
          <h3>Participants</h3>
          <ul className="participant-list">
            {visibleParticipants.map((participant) => (
              <li key={participant.id || participant.name} className="participant-row">
                <Avatar
                  url={participant.avatar_url}
                  name={participant.name}
                  id={participant.id}
                  type="user"
                  className="participant-avatar"
                  iconSize={16}
                />
                <span className="participant-name" title={participant.name}>
                  {participant.name}
                </span>
                {participant.id ? <span className="participant-id mono">{participant.id.slice(-6)}</span> : null}
              </li>
            ))}
          </ul>
          {participants.length > visibleParticipants.length ? (
            <span className="hint">+ {participants.length - visibleParticipants.length} autres</span>
          ) : null}
        </section>
      ) : null}

      <section className="detail-section">
        <h3>Actions rapides</h3>
        <div className="detail-actions">
          <span className="hint">
            Les actions rapides sont disponibles via le menu ⋯ sur la conversation dans la barre latérale.
          </span>
        </div>
      </section>

      {conversation.discord_profile_url ? (
        <section className="detail-section">
          <h3>Profil</h3>
          <div className="detail-actions">
            <a
              className="btn btn-ghost btn-block btn-sm"
              href={conversation.discord_profile_url}
              target="_blank"
              rel="noopener noreferrer"
              title="Ouvre le profil du contact dans Discord : de là, tu peux reprendre la discussion."
            >
              <UserRound size={14} />
              Voir le profil du contact
            </a>
          </div>
        </section>
      ) : null}

      {selectionCount > 0 ? (
        <section className="detail-section detail-selection">
          <h3>Sélection en cours</h3>
          <p>
            <strong>{formatCount(selectionCount)}</strong> message{selectionCount > 1 ? 's' : ''} sélectionné
            {selectionCount > 1 ? 's' : ''} dans cette conversation.
          </p>
          <div className="detail-actions">
            <button type="button" className="btn btn-danger btn-block" onClick={onDeleteSelection}>
              <Trash2 size={15} />
              Supprimer la sélection
            </button>
            <button type="button" className="btn btn-ghost btn-block btn-sm" onClick={onClearSelection}>
              <X size={14} />
              Vider la sélection
            </button>
          </div>
        </section>
      ) : null}

      <section className="detail-section detail-danger">
        <h3>
          <ShieldAlert size={14} /> Zone sensible
        </h3>
        <p className="hint">
          La suppression utilise l'API Discord avec votre token. Cette opération est contraire aux CGU de
          Discord et peut entraîner une suspension du compte.
        </p>
        <button type="button" className="btn btn-danger-ghost btn-block" onClick={onDeleteConversation}>
          <Trash2 size={15} />
          Supprimer des messages…
        </button>
      </section>
    </aside>
  )
}
