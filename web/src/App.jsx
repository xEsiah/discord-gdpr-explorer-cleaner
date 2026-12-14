import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Images,
  KeyRound,
  Loader2,
  MessageSquare,
  MessagesSquare,
  PlugZap,
  RefreshCw,
  Search,
  ShieldAlert,
  Upload,
} from 'lucide-react'
import {
  api,
  getConversations,
  getJob,
  getMessages,
  getStatus,
  getToken,
  hasToken,
} from './api.js'
import {
  cx,
  formatCount,
  mergeMessages,
  sortMessagesAsc,
} from './utils.js'
import ConversationList from './components/ConversationList.jsx'
import MessageList from './components/MessageList.jsx'
import ConversationDetails from './components/ConversationDetails.jsx'
import SearchView from './components/SearchView.jsx'
import GalleryView from './components/GalleryView.jsx'
import ImportView from './components/ImportView.jsx'
import StatsView from './components/StatsView.jsx'
import DeletePanel from './components/DeletePanel.jsx'
import JobsPanel from './components/JobsPanel.jsx'
import TokenModal from './components/TokenModal.jsx'
import Lightbox from './components/Lightbox.jsx'
import ToastStack from './components/Toast.jsx'

const NAV_ITEMS = [
  { key: 'chat', label: 'Conversations', icon: MessageSquare },
  { key: 'search', label: 'Recherche', icon: Search },
  { key: 'gallery', label: 'Galerie', icon: Images },
  { key: 'stats', label: 'Statistiques', icon: BarChart3 },
  { key: 'import', label: 'Importer', icon: Upload },
]

function copyText(text) {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text))
  }
  return fallbackCopy(text)
}

function fallbackCopy(text) {
  return new Promise((resolve, reject) => {
    try {
      const area = document.createElement('textarea')
      area.value = text
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(area)
      if (ok) resolve()
      else reject(new Error('Copie refusée par le navigateur.'))
    } catch (error) {
      reject(error)
    }
  })
}

export default function App() {
  /* ------------------------------ statut ------------------------------ */
  const [status, setStatus] = useState(null)
  const [statusLoading, setStatusLoading] = useState(true)
  const [statusError, setStatusError] = useState('')
  const [view, setView] = useState('chat')

  /* --------------------------- conversations -------------------------- */
  const [typeTab, setTypeTab] = useState('all')
  const [convQuery, setConvQuery] = useState('')
  const [debouncedConvQuery, setDebouncedConvQuery] = useState('')
  const [sort, setSort] = useState('recent')
  const [conversations, setConversations] = useState([])
  const [convTotal, setConvTotal] = useState(0)
  const [convLoading, setConvLoading] = useState(false)
  const [convLoadingMore, setConvLoadingMore] = useState(false)
  const [allConversations, setAllConversations] = useState([])
  const [conversationsKey, setConversationsKey] = useState(0)
  const [selectedId, setSelectedId] = useState(null)
  const [fallbackChannel, setFallbackChannel] = useState(null)

  /* ------------------------------ messages ----------------------------- */
  const [messages, setMessages] = useState([])
  const [messagesLoading, setMessagesLoading] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [messageQuery, setMessageQuery] = useState('')
  const [debouncedMessageQuery, setDebouncedMessageQuery] = useState('')
  const [messagesKey, setMessagesKey] = useState(0)
  const [selection, setSelection] = useState(() => new Set())
  const [focus, setFocus] = useState(null)

  /* ------------------------- jobs / suppression ------------------------ */
  const [jobs, setJobs] = useState([])
  const [jobsOpen, setJobsOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteJobId, setDeleteJobId] = useState(null)
  const [deleteDefaults, setDeleteDefaults] = useState({ channelId: null, messageIds: [] })

  /* ------------------------------- token ------------------------------- */
  const [tokenModalOpen, setTokenModalOpen] = useState(false)
  const [tokenConfigured, setTokenConfigured] = useState(hasToken())

  /* ------------------------------ divers ------------------------------- */
  const [galleryChannel, setGalleryChannel] = useState('')
  const [lightboxItem, setLightboxItem] = useState(null)
  const [toasts, setToasts] = useState([])

  const messagesRef = useRef([])
  const hasMoreRef = useRef(false)
  const loadOlderLock = useRef(false)
  const jobsRef = useRef([])

  useEffect(() => {
    messagesRef.current = messages
  }, [messages])

  useEffect(() => {
    hasMoreRef.current = hasMore
  }, [hasMore])

  useEffect(() => {
    jobsRef.current = jobs
  }, [jobs])

  /* ------------------------------- toasts ------------------------------ */
  const pushToast = useCallback((message, type = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    setToasts((previous) => [...previous.slice(-4), { id, message, type }])
    setTimeout(() => {
      setToasts((previous) => previous.filter((toast) => toast.id !== id))
    }, 5200)
  }, [])

  const toast = useMemo(
    () => ({
      success: (message) => pushToast(message, 'success'),
      error: (message) => pushToast(message, 'error'),
      info: (message) => pushToast(message, 'info'),
    }),
    [pushToast],
  )

  const dismissToast = useCallback((id) => {
    setToasts((previous) => previous.filter((toast) => toast.id !== id))
  }, [])

  const copyId = useCallback(
    async (id) => {
      try {
        await copyText(id)
        toast.success(`ID copié : ${id}`)
      } catch {
        toast.error("Impossible de copier l'ID dans le presse-papiers.")
      }
    },
    [toast],
  )

  /* ---------------------------- chargement ----------------------------- */
  const loadStatus = useCallback(async () => {
    setStatusLoading(true)
    try {
      const data = await getStatus()
      setStatus(data)
      setStatusError('')
      if (!data?.imported) setView('import')
      return data
    } catch (error) {
      setStatusError(error.message || 'Statut indisponible.')
      return null
    } finally {
      setStatusLoading(false)
    }
  }, [])

  useEffect(() => {
    loadStatus()
  }, [loadStatus])

  const loadAllConversations = useCallback(async () => {
    try {
      const data = await getConversations({ limit: 500, sort: 'recent' })
      setAllConversations(data?.items || [])
    } catch {
      /* l'erreur principale est déjà affichée via le statut */
    }
  }, [])

  useEffect(() => {
    if (!status?.imported) {
      setAllConversations([])
      return
    }
    loadAllConversations()
  }, [status?.imported, conversationsKey, loadAllConversations])

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedConvQuery(convQuery.trim()), 300)
    return () => clearTimeout(timer)
  }, [convQuery])

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedMessageQuery(messageQuery.trim()), 320)
    return () => clearTimeout(timer)
  }, [messageQuery])

  /* ---------------------- liste des conversations ---------------------- */
  useEffect(() => {
    if (!status?.imported) return undefined
    const controller = new AbortController()
    setConvLoading(true)
    getConversations(
      {
        type: typeTab,
        q: debouncedConvQuery || undefined,
        sort,
        limit: 100,
        offset: 0,
      },
      { signal: controller.signal },
    )
      .then((data) => {
        setConversations(data?.items || [])
        setConvTotal(data?.total || 0)
      })
      .catch((error) => {
        if (error?.name === 'AbortError') return
        toast.error(error.message || 'Impossible de charger les conversations.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setConvLoading(false)
      })
    return () => controller.abort()
  }, [status?.imported, typeTab, debouncedConvQuery, sort, conversationsKey, toast])

  const loadMoreConversations = useCallback(async () => {
    if (convLoadingMore) return
    setConvLoadingMore(true)
    try {
      const data = await getConversations({
        type: typeTab,
        q: debouncedConvQuery || undefined,
        sort,
        limit: 100,
        offset: conversations.length,
      })
      setConversations((previous) => {
        const map = new Map(previous.map((conversation) => [conversation.id, conversation]))
        for (const conversation of data?.items || []) map.set(conversation.id, conversation)
        return [...map.values()]
      })
      setConvTotal(data?.total || 0)
    } catch (error) {
      toast.error(error.message || 'Impossible de charger plus de conversations.')
    } finally {
      setConvLoadingMore(false)
    }
  }, [convLoadingMore, typeTab, debouncedConvQuery, sort, conversations.length, toast])

  /* ------------------------- messages courants ------------------------- */
  useEffect(() => {
    if (!selectedId || !status?.imported) {
      setMessages([])
      setHasMore(false)
      return undefined
    }
    const controller = new AbortController()
    setMessagesLoading(true)
    setMessages([])
    setHasMore(false)
    getMessages(
      selectedId,
      { limit: 50, q: debouncedMessageQuery || undefined },
      { signal: controller.signal },
    )
      .then((data) => {
        setMessages(sortMessagesAsc(data?.items || []))
        setHasMore(Boolean(data?.has_more))
      })
      .catch((error) => {
        if (error?.name === 'AbortError') return
        toast.error(error.message || 'Impossible de charger les messages.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setMessagesLoading(false)
      })
    return () => controller.abort()
  }, [selectedId, debouncedMessageQuery, messagesKey, status?.imported, toast])

  const loadOlderMessages = useCallback(async () => {
    const current = messagesRef.current
    if (!selectedId || loadOlderLock.current || !hasMoreRef.current || !current.length) return
    loadOlderLock.current = true
    setLoadingOlder(true)
    try {
      const oldest = current[0]
      const data = await getMessages(selectedId, {
        limit: 50,
        before: oldest.id,
        q: debouncedMessageQuery || undefined,
      })
      setMessages((previous) => mergeMessages(data?.items || [], previous))
      setHasMore(Boolean(data?.has_more))
      hasMoreRef.current = Boolean(data?.has_more)
    } catch (error) {
      toast.error(error.message || 'Impossible de charger les messages plus anciens.')
    } finally {
      loadOlderLock.current = false
      setLoadingOlder(false)
    }
  }, [selectedId, debouncedMessageQuery, toast])

  const selectedConversation = useMemo(() => {
    if (!selectedId) return null
    const found =
      allConversations.find((conversation) => conversation.id === selectedId) ||
      conversations.find((conversation) => conversation.id === selectedId)
    if (found) return found
    if (fallbackChannel?.id === selectedId) {
      return {
        id: selectedId,
        type: 'server',
        name: fallbackChannel.name || selectedId,
        guild_name: null,
        participants: [],
        message_count: 0,
        attachment_count: 0,
        last_message_at: null,
        last_message_preview: null,
      }
    }
    return {
      id: selectedId,
      type: 'server',
      name: selectedId,
      guild_name: null,
      participants: [],
      message_count: 0,
      attachment_count: 0,
      last_message_at: null,
      last_message_preview: null,
    }
  }, [selectedId, allConversations, conversations, fallbackChannel])

  /* ------------------------------ sélection ---------------------------- */
  const selectConversation = useCallback((conversation) => {
    if (!conversation?.id) return
    setSelectedId(conversation.id)
    setSelection(new Set())
    setFocus(null)
    setFallbackChannel(null)
    setMessageQuery('')
    setDebouncedMessageQuery('')
    setView('chat')
  }, [])

  const openSearchResult = useCallback((message) => {
    if (!message?.channel_id) return
    setSelectedId(message.channel_id)
    setFallbackChannel({ id: message.channel_id, name: message.channel_name || message.channel_id })
    setSelection(new Set())
    setMessageQuery('')
    setDebouncedMessageQuery('')
    setFocus({ channelId: message.channel_id, messageId: message.id })
    setView('chat')
  }, [])

  const toggleMessageSelection = useCallback((message) => {
    setSelection((previous) => {
      const next = new Set(previous)
      if (next.has(message.id)) next.delete(message.id)
      else next.add(message.id)
      return next
    })
  }, [])

  const selectAllMessages = useCallback((list) => {
    setSelection(new Set((list || []).map((message) => message.id)))
  }, [])

  const clearSelection = useCallback(() => setSelection(new Set()), [])

  /* -------------------------------- jobs ------------------------------- */
  const addJob = useCallback((id, kind, meta) => {
    if (!id) return
    setJobs((previous) => {
      const next = [{ id, kind, meta: meta || {}, job: null, error: '' }, ...previous.filter((job) => job.id !== id)]
      jobsRef.current = next
      return next
    })
    setJobsOpen(true)
  }, [])

  const createDownloadJob = useCallback(
    async (payload, label) => {
      try {
        const data = await api('/jobs/download', { method: 'POST', body: payload })
        if (!data?.job_id) throw new Error('Le backend n’a pas renvoyé de job_id.')
        addJob(data.job_id, 'download', {
          label:
            label ||
            (payload?.attachment_ids?.length
              ? `Téléchargement · ${payload.attachment_ids.length} fichier(s)`
              : 'Téléchargement · galerie complète'),
        })
        toast.success('Job de téléchargement lancé.')
        return data.job_id
      } catch (error) {
        toast.error(error.message || 'Impossible de lancer le téléchargement.')
        throw error
      }
    },
    [addJob, toast],
  )

  const startDeleteJob = useCallback(
    async (payload) => {
      const token = getToken()
      if (!token) {
        setTokenModalOpen(true)
        throw new Error('Token Discord requis pour lancer un job de suppression.')
      }
      try {
        const data = await api('/jobs/delete', { method: 'POST', body: payload, token })
        if (!data?.job_id) throw new Error('Le backend n’a pas renvoyé de job_id.')
        addJob(data.job_id, 'delete', {
          label: payload.dry_run ? 'Suppression · dry-run' : 'Suppression réelle',
          mode: payload.mode,
        })
        setDeleteJobId(data.job_id)
        toast.success(payload.dry_run ? 'Aperçu de suppression lancé (dry-run).' : 'Job de suppression lancé.')
        return data.job_id
      } catch (error) {
        toast.error(error.message || 'Impossible de lancer la suppression.')
        throw error
      }
    },
    [addJob, toast],
  )

  const stopJob = useCallback(
    async (jobId) => {
      if (!jobId) return
      try {
        await api(`/jobs/${jobId}/stop`, { method: 'POST' })
        toast.info("Demande d'arrêt envoyée au backend.")
      } catch (error) {
        toast.error(error.message || "Impossible d'arrêter ce job.")
      }
    },
    [toast],
  )

  const clearFinishedJobs = useCallback(() => {
    setJobs((previous) => previous.filter((entry) => !entry.job || entry.job.status === 'running'))
  }, [])

  const hasActiveJobs = jobs.some((entry) => !entry.job || entry.job.status === 'running')
  const runningJobs = jobs.filter((entry) => !entry.job || entry.job.status === 'running').length

  useEffect(() => {
    if (!hasActiveJobs) return undefined
    let cancelled = false

    const tick = async () => {
      const activeIds = jobsRef.current
        .filter((entry) => !entry.job || entry.job.status === 'running')
        .map((entry) => entry.id)
      if (!activeIds.length) return
      const results = await Promise.allSettled(activeIds.map((id) => getJob(id)))
      if (cancelled) return
      setJobs((previous) =>
        previous.map((entry) => {
          const index = activeIds.indexOf(entry.id)
          if (index === -1) return entry
          const result = results[index]
          if (result.status === 'fulfilled') {
            return { ...entry, job: result.value, error: '' }
          }
          return {
            ...entry,
            error: result.reason?.message || 'Suivi du job impossible.',
          }
        }),
      )
    }

    tick()
    const interval = setInterval(tick, 700)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [hasActiveJobs])

  /* ------------------------------ actions ------------------------------ */
  const openDeletePanel = useCallback(
    (options = {}) => {
      setDeleteDefaults({
        channelId: options.channelId !== undefined ? options.channelId : selectedId,
        messageIds: options.messageIds || [],
      })
      setDeleteJobId(null)
      setDeleteOpen(true)
    },
    [selectedId],
  )

  const openGallery = useCallback((channelId = '') => {
    setGalleryChannel(channelId || '')
    setView('gallery')
  }, [])

  const selectView = useCallback(
    (next) => {
      if (next === 'gallery') openGallery('')
      else setView(next)
    },
    [openGallery],
  )

  const handleImported = useCallback(
    async (data) => {
      setStatus((previous) => ({ ...(previous || {}), ...data, imported: true }))
      setConversationsKey((key) => key + 1)
      setSelectedId(null)
      setMessages([])
      setSelection(new Set())
      setFocus(null)
      setFallbackChannel(null)
      setMessageQuery('')
      setDebouncedMessageQuery('')
      setView('chat')
      await loadStatus()
    },
    [loadStatus],
  )

  const refreshConversations = useCallback(() => {
    setConversationsKey((key) => key + 1)
  }, [])

  // Sélectionne automatiquement la première conversation à l'arrivée sur la vue chat.
  useEffect(() => {
    if (view !== 'chat' || !status?.imported || selectedId) return
    if (convLoading || !conversations.length) return
    setSelectedId(conversations[0].id)
  }, [view, status?.imported, selectedId, convLoading, conversations])

  const downloadChannel = useCallback(
    (kind, channel, label) => {
      const target = channel || selectedConversation
      if (!target) return
      createDownloadJob(
        {
          attachment_ids: null,
          channel_id: target.id,
          kind,
        },
        label || `Téléchargement · ${target.name || target.id}`,
      ).catch(() => {})
    },
    [selectedConversation, createDownloadJob],
  )

  const focusHandled = useCallback(() => setFocus(null), [])

  const deleteJobEntry = jobs.find((entry) => entry.id === deleteJobId)

  /* ------------------------------ rendu -------------------------------- */
  const renderContent = () => {
    if (!status && statusLoading) {
      return (
        <div className="main-view">
          <div className="empty empty-center">
            <span className="empty-icon empty-icon-lg">
              <Loader2 size={30} className="spin" />
            </span>
            <h2>Connexion au backend…</h2>
            <span className="hint">Lecture de l'état local du pack.</span>
          </div>
        </div>
      )
    }

    if (!status && statusError) {
      return (
        <div className="main-view">
          <div className="empty empty-center">
            <span className="empty-icon empty-icon-lg empty-icon-error">
              <PlugZap size={30} />
            </span>
            <h2>Backend injoignable</h2>
            <p>{statusError}</p>
            <button type="button" className="btn btn-primary" onClick={loadStatus} disabled={statusLoading}>
              <RefreshCw size={15} className={statusLoading ? 'spin' : undefined} />
              Réessayer
            </button>
            <span className="hint">
              Lancez le serveur FastAPI sur le port 8000, puis réessayez. Le frontend appelle toujours des URL
              relatives via le proxy Vite.
            </span>
          </div>
        </div>
      )
    }

    if (!status?.imported) {
      return (
        <ImportView
          status={status}
          toast={toast}
          onImported={handleImported}
          onExplore={() => setView('chat')}
        />
      )
    }

    if (view === 'search') {
      return (
        <SearchView
          conversations={allConversations}
          onOpenResult={openSearchResult}
          onOpenAttachment={setLightboxItem}
        />
      )
    }

    if (view === 'gallery') {
      return (
        <GalleryView
          key={galleryChannel || 'all'}
          conversations={allConversations}
          initialChannelId={galleryChannel}
          onCreateDownload={createDownloadJob}
        />
      )
    }

    if (view === 'stats') {
      return <StatsView toast={toast} />
    }

    if (view === 'import') {
      return (
        <ImportView
          status={status}
          toast={toast}
          onImported={handleImported}
          onExplore={() => setView('chat')}
        />
      )
    }

    return (
      <div className="workspace">
        <ConversationList
          conversations={conversations}
          total={convTotal}
          loading={convLoading}
          loadingMore={convLoadingMore}
          typeTab={typeTab}
          onTypeTab={setTypeTab}
          query={convQuery}
          onQuery={setConvQuery}
          sort={sort}
          onSort={setSort}
          selectedId={selectedId}
          onSelect={selectConversation}
          status={status}
          onLoadMore={loadMoreConversations}
          onRefresh={refreshConversations}
          onToggleIgnored={(id, value) => {
            api(`/api/conversations/${id}`, { method: 'PATCH', body: { ignored: value } })
              .then(() => setConversationsKey((key) => key + 1))
              .catch(() => {})
          }}
          onToggleProcessed={(id, value) => {
            api(`/api/conversations/${id}`, { method: 'PATCH', body: { processed: value } })
              .then(() => setConversationsKey((key) => key + 1))
              .catch(() => {})
          }}
          onDeleteConversation={(id) => openDeletePanel({ channelId: id })}
        />

        <MessageList
          conversation={selectedConversation}
          messages={messages}
          loading={messagesLoading}
          hasMore={hasMore}
          loadingOlder={loadingOlder}
          onLoadOlder={loadOlderMessages}
          messageQuery={messageQuery}
          onMessageQuery={setMessageQuery}
          selectedIds={selection}
          onToggleSelect={toggleMessageSelection}
          onSelectAll={selectAllMessages}
          onClearSelection={clearSelection}
          onDeleteSelection={() =>
            openDeletePanel({ channelId: selectedId, messageIds: [...selection] })
          }
          onOpenAttachment={setLightboxItem}
          onCopyId={copyId}
          onRefresh={() => setMessagesKey((key) => key + 1)}
          focus={focus}
          onFocusHandled={focusHandled}
        />

        <ConversationDetails
          conversation={selectedConversation}
          selectionCount={selection.size}
          onDownloadImages={() => downloadChannel('image', selectedConversation, `Images · ${selectedConversation?.name || ''}`)}
          onDownloadAll={() => downloadChannel('all', selectedConversation, `Fichiers · ${selectedConversation?.name || ''}`)}
          onOpenGallery={() => openGallery(selectedConversation?.id)}
          onDeleteConversation={() => openDeletePanel({ channelId: selectedConversation?.id })}
          onDeleteSelection={() =>
            openDeletePanel({ channelId: selectedConversation?.id, messageIds: [...selection] })
          }
          onClearSelection={clearSelection}
          onCopyId={copyId}
          onImportClick={() => setView('import')}
          onRefreshConversations={() => setConversationsKey((key) => key + 1)}
        />
      </div>
    )
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <button type="button" className="brand" onClick={() => selectView('chat')} title="Discord GDPR Explorer & Cleaner">
          <span className="brand-mark">
            <MessagesSquare size={19} />
          </span>
          <span className="brand-name">
            UnDiscord <span>Explorer</span>
          </span>
        </button>

        <nav className="nav-tabs" aria-label="Navigation principale">
          {NAV_ITEMS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              className={cx('nav-tab', view === key && 'active')}
              onClick={() => selectView(key)}
              title={label}
            >
              <Icon size={15} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="topbar-spacer" />

        {status?.imported ? (
          <span className="topbar-stat" title="Messages indexés dans le pack">
            <span className="status-dot status-dot-ok" />
            {formatCount(status.stats?.messages)} messages
          </span>
        ) : null}

        <button
          type="button"
          className={cx('topbar-pill', tokenConfigured ? 'pill-ok' : 'pill-warn')}
          onClick={() => setTokenModalOpen(true)}
          title={tokenConfigured ? 'Token configuré (sessionStorage)' : 'Token absent'}
        >
          <KeyRound size={14} />
          <span className="pill-label">{tokenConfigured ? 'Token configuré' : 'Token absent'}</span>
        </button>

        <button
          type="button"
          className={cx('topbar-pill', runningJobs > 0 && 'pill-active')}
          onClick={() => setJobsOpen((open) => !open)}
          title="Panneau des jobs"
        >
          <Activity size={14} />
          <span className="pill-label">Jobs</span>
          {runningJobs > 0 ? <span className="pill-badge">{runningJobs}</span> : null}
        </button>

        <button
          type="button"
          className="topbar-danger"
          onClick={() =>
            openDeletePanel({
              channelId: selectedId,
              messageIds: selection.size ? [...selection] : [],
            })
          }
          title="Panneau de suppression"
        >
          <ShieldAlert size={16} />
          <span className="pill-label">Suppression</span>
        </button>
      </header>

      {statusError && status ? (
        <div className="alert-bar">
          <AlertTriangle size={15} />
          <span>Connexion au backend instable : {statusError}</span>
          <button type="button" className="btn btn-ghost btn-xs" onClick={loadStatus}>
            Réessayer
          </button>
        </div>
      ) : null}

      <div className="main-area">{renderContent()}</div>

      <JobsPanel
        open={jobsOpen}
        jobs={jobs}
        onClose={() => setJobsOpen(false)}
        onStopJob={stopJob}
        onClearFinished={clearFinishedJobs}
      />

      {deleteOpen ? (
        <DeletePanel
          conversations={allConversations}
          initialChannelId={deleteDefaults.channelId}
          initialMessageIds={deleteDefaults.messageIds}
          job={deleteJobEntry?.job || null}
          jobError={deleteJobEntry?.error || ''}
          tokenConfigured={tokenConfigured}
          onClose={() => setDeleteOpen(false)}
          onStartDelete={startDeleteJob}
          onStopJob={stopJob}
          onOpenToken={() => setTokenModalOpen(true)}
          onRefreshConversations={() => setConversationsKey((key) => key + 1)}
        />
      ) : null}

      <TokenModal
        open={tokenModalOpen}
        onClose={() => setTokenModalOpen(false)}
        onTokenChanged={(configured) => setTokenConfigured(configured)}
        toast={toast}
      />

      <Lightbox item={lightboxItem} onClose={() => setLightboxItem(null)} />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  )
}
