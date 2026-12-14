import { useEffect, useState } from 'react'
import {
  CheckCircle2,
  Download,
  EyeOff,
  FolderDown,
  Hash,
  Images,
  Inbox,
  Loader2,
  MoreHorizontal,
  MessagesSquare,
  RefreshCw,
  Search,
  Trash2,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import Avatar from './Avatar.jsx'
import {
  conversationDisplayName,
  cx,
  formatCount,
  formatShortDate,
  shorten,
  typeLabel,
} from '../utils.js'

const TABS = [
  { key: 'all', label: 'Tous', icon: MessagesSquare },
  { key: 'dm', label: 'MP', icon: UserRound },
  { key: 'group', label: 'Groupes', icon: Users },
  { key: 'server', label: 'Serveurs', icon: Hash },
  { key: 'ignored', label: 'Ignorés', icon: EyeOff },
  { key: 'processed', label: 'Traités', icon: CheckCircle2 },
]

function ConversationSkeleton() {
  return (
    <div className="conv-skeleton" aria-hidden="true">
      {Array.from({ length: 7 }).map((_, index) => (
        <div key={index} className="conv-skeleton-row">
          <div className="skeleton skeleton-avatar" />
          <div className="conv-skeleton-lines">
            <div className="skeleton skeleton-line" style={{ width: `${55 + ((index * 13) % 35)}%` }} />
            <div className="skeleton skeleton-line skeleton-line-sm" style={{ width: `${35 + ((index * 17) % 40)}%` }} />
          </div>
        </div>
      ))}
    </div>
  )
}

export default function ConversationList({
  conversations,
  total,
  loading,
  loadingMore,
  typeTab,
  onTypeTab,
  query,
  onQuery,
  sort,
  onSort,
  selectedId,
  onSelect,
  status,
  onLoadMore,
  onRefresh,
  onToggleIgnored,
  onToggleProcessed,
  onDownloadImages,
  onDownloadAll,
  onOpenGallery,
  onDeleteConversation,
}) {
  const [openMenu, setOpenMenu] = useState(null)

  useEffect(() => {
    const close = () => setOpenMenu(null)
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [])

  const hasMore = conversations.length < (total || 0)

  return (
    <aside className="conv-sidebar" aria-label="Conversations">
      <div className="conv-sidebar-head">
        <div className="conv-sidebar-title">
          <h2>Conversations</h2>
          <span className="count-pill">{formatCount(total)}</span>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            onClick={onRefresh}
            title="Actualiser la liste"
            aria-label="Actualiser la liste"
          >
            <RefreshCw size={14} className={loading ? 'spin' : undefined} />
          </button>
        </div>

        <div className="conv-tabs" role="tablist" aria-label="Filtrer par type">
          {TABS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={typeTab === key}
              className={cx('conv-tab', typeTab === key && 'active')}
              onClick={() => onTypeTab(key)}
              title={label}
            >
              <Icon size={14} />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="conv-search">
          <Search size={15} />
          <input
            type="search"
            className="input input-flat"
            placeholder="Rechercher une conversation…"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            aria-label="Rechercher une conversation"
          />
          {query ? (
            <button type="button" className="input-clear" onClick={() => onQuery('')} aria-label="Effacer la recherche">
              <X size={14} />
            </button>
          ) : null}
        </div>

        <div className="conv-sort-row">
          <span className="hint">Trier par</span>
          <select className="select select-sm" value={sort} onChange={(event) => onSort(event.target.value)}>
            <option value="recent">Plus récents</option>
            <option value="count">Nb de messages</option>
            <option value="alpha">Alphabétique</option>
          </select>
        </div>
      </div>

      <div className="conv-list">
        {loading ? <ConversationSkeleton /> : null}

        {!loading && conversations.length === 0 ? (
          <div className="empty empty-compact">
            <span className="empty-icon">
              <Inbox size={26} />
            </span>
            <p>Aucune conversation</p>
            <span className="hint">
              {query ? 'Essayez un autre nom ou changez de filtre.' : 'Importez un pack pour commencer.'}
            </span>
          </div>
        ) : null}

        {!loading &&
          conversations.map((conversation) => {
            const active = conversation.id === selectedId
            const preview = conversation.last_message_preview
            return (
              <div key={conversation.id} className="conv-row-wrap">
                <button
                  type="button"
                  className={cx('conv-item', active && 'active')}
                  onClick={() => onSelect(conversation)}
                  title={conversationDisplayName(conversation)}
                >
                  <Avatar
                    url={conversation.avatar_url}
                    name={conversationDisplayName(conversation)}
                    id={conversation.id}
                    type={conversation.type}
                    className={cx('conv-avatar', `conv-avatar-${conversation.type}`)}
                    iconSize={18}
                  />
                  <span className="conv-main">
                    <span className="conv-top">
                      <span className="conv-name">{conversationDisplayName(conversation)}</span>
                      <span className={cx('conv-badge', `conv-badge-${conversation.type}`)}>
                        {typeLabel(conversation.type)}
                      </span>
                    </span>
                    <span className={cx('conv-preview', !preview && 'conv-preview-empty')}>
                      {preview ? shorten(preview, 74) : 'Aucun aperçu'}
                    </span>
                  </span>
                  <span className="conv-meta">
                    <span className="conv-date">{formatShortDate(conversation.last_message_at)}</span>
                    <span className="conv-count" title={`${formatCount(conversation.message_count)} messages`}>
                      {formatCount(conversation.message_count)}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className="conv-dots"
                  onClick={(event) => {
                    event.stopPropagation()
                    setOpenMenu(openMenu === conversation.id ? null : conversation.id)
                  }}
                  title="Actions rapides"
                >
                  <MoreHorizontal size={14} />
                </button>
                {openMenu === conversation.id ? (
                  <div className="conv-quick-menu" onClick={(event) => event.stopPropagation()}>
                    <button type="button" onClick={() => { onToggleIgnored?.(conversation.id, !conversation.ignored); setOpenMenu(null) }}>
                      <EyeOff size={14} /> {conversation.ignored ? 'Réactiver' : 'Ignorer'}
                    </button>
                    <button type="button" onClick={() => { onToggleProcessed?.(conversation.id, !conversation.processed); setOpenMenu(null) }}>
                      <CheckCircle2 size={14} /> {conversation.processed ? 'Retirer de Traités' : 'Marquer traité'}
                    </button>
                    <button type="button" onClick={() => { onDownloadImages?.(conversation); setOpenMenu(null) }}>
                      <Images size={14} /> Télécharger les images
                    </button>
                    <button type="button" onClick={() => { onDownloadAll?.(conversation); setOpenMenu(null) }}>
                      <FolderDown size={14} /> Télécharger tous les fichiers
                    </button>
                    <button type="button" onClick={() => { onOpenGallery?.(conversation); setOpenMenu(null) }}>
                      <Download size={14} /> Voir la galerie
                    </button>
                    <button type="button" className="danger" onClick={() => { onDeleteConversation?.(conversation.id); setOpenMenu(null) }}>
                      <Trash2 size={14} /> Supprimer
                    </button>
                  </div>
                ) : null}
              </div>
            )
          })}

        {!loading && hasMore ? (
          <button type="button" className="btn btn-ghost btn-block btn-sm" onClick={onLoadMore} disabled={loadingMore}>
            {loadingMore ? <Loader2 size={14} className="spin" /> : null}
            {loadingMore ? 'Chargement…' : 'Charger plus de conversations'}
          </button>
        ) : null}
      </div>

      <footer className="conv-sidebar-foot">
        {status?.archive_name ? (
          <>
            <span className="hint">Pack importé</span>
            <strong className="pack-name" title={status.archive_name}>
              {shorten(status.archive_name, 42)}
            </strong>
            <span className="hint">
              {formatCount(status.stats?.messages)} messages · {formatCount(status.stats?.attachments)} pièces jointes
            </span>
          </>
        ) : (
          <span className="hint">Aucun pack importé</span>
        )}
      </footer>
    </aside>
  )
}
