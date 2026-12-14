import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Eye,
  Filter,
  Hash,
  KeyRound,
  Loader2,
  Play,
  Radar,
  Search,
  ShieldAlert,
  Square,
  Trash2,
  UserRound,
  Users,
  X,
} from 'lucide-react'
import Modal from './Modal.jsx'
import { JobLogs, JobStatusChip, ProgressBar } from './JobProgress.jsx'
import {
  conversationDisplayName,
  cx,
  formatCount,
  shorten,
  typeLabel,
} from '../utils.js'

function TypeIcon({ type, size = 15 }) {
  if (type === 'dm') return <UserRound size={size} />
  if (type === 'group') return <Users size={size} />
  return <Hash size={size} />
}

const DEFAULT_DELAYS = {
  delete_delay_ms: '800',
  search_delay_ms: '25000',
  max_attempts: '2',
  jitter: true,
  pause_every: '0',
  pause_ms: '5000',
}

/**
 * Panneau de suppression — extrêmement explicite sur les risques.
 * dry_run est coché par défaut ; la suppression réelle exige de taper DELETE.
 */
export default function DeletePanel({
  conversations = [],
  initialChannelId = null,
  initialMessageIds = [],
  job = null,
  jobError = '',
  tokenConfigured,
  onClose,
  onStartDelete,
  onStopJob,
  onOpenToken,
  onRefreshConversations,
}) {
  const [mode, setMode] = useState('archive')
  const [channelQuery, setChannelQuery] = useState('')
  const [selectedChannels, setSelectedChannels] = useState(
    () => new Set(initialChannelId ? [initialChannelId] : []),
  )
  const [useMessageSelection, setUseMessageSelection] = useState(initialMessageIds.length > 0)
  const [filters, setFilters] = useState({
    q: '',
    regex: '',
    from: '',
    to: '',
    has: 'all',
    min_id: '',
    max_id: '',
    include_pinned: false,
  })
  const [delays, setDelays] = useState(() => {
    try {
      const saved = localStorage.getItem('undiscord-delete-delays')
      return saved ? { ...DEFAULT_DELAYS, ...JSON.parse(saved) } : DEFAULT_DELAYS
    } catch {
      return DEFAULT_DELAYS
    }
  })
  const [dryRun, setDryRun] = useState(true)
  // confirmation par DELETE supprimée : décocher dry-run suffit.


  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')

  const filteredConversations = useMemo(() => {
    const needle = channelQuery.trim().toLowerCase()
    if (!needle) return conversations
    return conversations.filter((conversation) => {
      const name = conversationDisplayName(conversation).toLowerCase()
      return name.includes(needle) || conversation.id.includes(needle)
    })
  }, [conversations, channelQuery])

  const toggleChannel = (id) => {
    setSelectedChannels((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectAllVisible = () => {
    setSelectedChannels((previous) => {
      const next = new Set(previous)
      filteredConversations.forEach((conversation) => next.add(conversation.id))
      return next
    })
  }

  const clearChannels = () => setSelectedChannels(new Set())

  const updateFilter = (key, value) => setFilters((previous) => ({ ...previous, [key]: value }))
  const updateDelay = (key, value) => setDelays((previous) => ({ ...previous, [key]: value }))

  const numericDelay = (value, fallback) => {
    const parsed = Number.parseInt(value, 10)
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback
  }

  const buildPayload = (forceDryRun) => {
    const effectiveDryRun = typeof forceDryRun === 'boolean' ? forceDryRun : dryRun
    const payload = {
      mode,
      channel_ids: selectedChannels.size ? [...selectedChannels] : null,
      message_ids:
        mode === 'archive' && useMessageSelection && initialMessageIds.length ? [...initialMessageIds] : null,
      author_id: null,
      filters: {
        q: filters.q.trim() || undefined,
        regex: filters.regex.trim() || undefined,
        from: filters.from || undefined,
        to: filters.to || undefined,
        has: filters.has,
        min_id: filters.min_id.trim() || undefined,
        max_id: filters.max_id.trim() || undefined,
        include_pinned: filters.include_pinned,
      },
      dry_run: effectiveDryRun,
      delete_delay_ms: numericDelay(delays.delete_delay_ms, 1000),
      search_delay_ms: numericDelay(delays.search_delay_ms, 30000),
      max_attempts: Math.max(1, numericDelay(delays.max_attempts, 2)),
      jitter: Boolean(delays.jitter),
      pause_every: Math.max(0, numericDelay(delays.pause_every, 0)),
      pause_ms: Math.max(0, numericDelay(delays.pause_ms, 5000)),
    }
    if (!effectiveDryRun) payload.dry_run = false
    return payload
  }

  const start = async (forceDryRun) => {
    setError('')
    if (!tokenConfigured) {
      setError('Un token Discord est obligatoire (même pour un dry-run), car le backend le transmet à l’API Discord.')
      return
    }
    const effectiveDryRun = typeof forceDryRun === 'boolean' ? forceDryRun : dryRun
    if (!effectiveDryRun && !tokenConfigured) {
      setError('Token Discord requis pour une suppression réelle.')
      return
    }
    setStarting(true)
    try {
      await onStartDelete?.(buildPayload(effectiveDryRun))
    } catch (err) {
      setError(err?.message || 'Impossible de démarrer le job.')
    } finally {
      setStarting(false)
    }
  }

  useEffect(() => {
    if (!job || job.status !== 'done') return
    const timer = setTimeout(() => {
      onRefreshConversations?.()
      onClose?.()
    }, 1200)
    return () => clearTimeout(timer)
  }, [job?.status, job?.id, onClose, onRefreshConversations])
  useEffect(() => {
    try {
      localStorage.setItem('undiscord-delete-delays', JSON.stringify(delays))
    } catch {}
  }, [delays])
  const running = job?.status === 'running'
  const selectedChannelCount = selectedChannels.size
  const cancellationPossible = Boolean(job?.id) && running

  return (
    <Modal
      title="Suppression de messages"
      subtitle="Simulation par défaut. Toute suppression réelle est irréversible."
      icon={ShieldAlert}
      size="xl"
      onClose={onClose}
      bodyClassName="delete-body"
      footer={
        <div className="delete-footer">
          <div className="delete-footer-status">
            {job ? (
              <span className="hint">
                Job {shorten(job.id, 12)} · {job.progress?.done ?? 0}/{job.progress?.total ?? 0} traités
              </span>
            ) : (
              <span className="hint">
                {dryRun ? 'Mode aperçu : aucune suppression réelle.' : 'Mode réel : les messages seront supprimés.'}
              </span>
            )}
          </div>
          <div className="delete-footer-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Fermer
            </button>
            {cancellationPossible ? (
              <button type="button" className="btn btn-warning" onClick={() => onStopJob?.(job.id)}>
                <Square size={14} fill="currentColor" />
                Arrêter
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => start(true)}
              disabled={starting || running || !tokenConfigured}
              title={!tokenConfigured ? 'Token Discord requis' : 'Lancer une simulation dry-run'}
            >
              {starting ? <Loader2 size={15} className="spin" /> : <Eye size={15} />}
              Aperçu
            </button>
            <button
              type="button"
              className={cx('btn', dryRun ? 'btn-primary' : 'btn-danger')}
              onClick={() => start()}
              disabled={starting || running || !tokenConfigured}
            >
              {starting ? <Loader2 size={15} className="spin" /> : <Trash2 size={15} />}
              Lancer la suppression
            </button>
          </div>
        </div>
      }
    >
      <div className="delete-token-row">
        <span className={cx('status-chip', tokenConfigured ? 'status-ok' : 'status-error')}>
          <span className="status-dot" />
          {tokenConfigured ? 'Token configuré' : 'Token absent'}
        </span>
        <span className="hint">Le token est envoyé uniquement dans le header X-Discord-Token.</span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onOpenToken}>
          <KeyRound size={14} />
          {tokenConfigured ? 'Gérer le token' : 'Configurer le token'}
        </button>
      </div>

      {!tokenConfigured ? (
        <div className="warn-banner">
          <KeyRound size={18} />
          <div>
            <strong>Token requis.</strong> Le backend refuse toute création de job de suppression sans token
            Discord, y compris en dry-run. Configurez-le pour continuer.
          </div>
        </div>
      ) : null}

      <div className="warn-banner">
        <AlertTriangle size={18} />
        <div>
          <strong>Risque de suspension de compte.</strong> Même avec des délais, Discord peut détecter et
          suspendre un compte qui automatise la suppression. Gardez des délais élevés (≥ 1 s),
          faites des lots de quelques centaines de messages, et utilisez d'abord le dry-run.
          Les options « mode prudent » ci-dessous ajoutent du hasard et des pauses.
        </div>
      </div>

      <section className="section-card">
        <div className="section-title">
          <span className="step-badge">1</span>
          <h3>Mode de fonctionnement</h3>
        </div>
        <div className="mode-grid">
          <label className={cx('mode-card', mode === 'archive' && 'active')}>
            <input
              type="radio"
              name="delete-mode"
              value="archive"
              checked={mode === 'archive'}
              onChange={() => setMode('archive')}
            />
            <Archive size={20} />
            <span>
              <strong>
                Archive <span className="mode-recommended">recommandé</span>
              </strong>
              <span className="mode-description">
                Utilise les IDs exacts du pack local. Aucune recherche Discord, rapide et prévisible.
              </span>
            </span>
          </label>

          <label className={cx('mode-card', mode === 'scan' && 'active')}>
            <input
              type="radio"
              name="delete-mode"
              value="scan"
              checked={mode === 'scan'}
              onChange={() => setMode('scan')}
            />
            <Radar size={20} />
            <span>
              <strong>Scan API</strong>
              <span className="mode-description">
                Recherche via l'API Discord, à la manière d'Undiscord. Plus lent, utilise search_delay_ms et
                peut trouver des messages absents du pack.
              </span>
            </span>
          </label>
        </div>
      </section>

      <section className="section-card">
        <div className="section-title">
          <span className="step-badge">2</span>
          <h3>Périmètre</h3>
        </div>

        <div className="scope-layout">
          <div className="scope-channels">
            <div className="scope-channels-head">
              <span className="label">
                Conversations {selectedChannelCount ? `(${selectedChannelCount})` : '— toutes'}
              </span>
              <div className="scope-channel-actions">
                <button type="button" className="btn btn-ghost btn-xs" onClick={selectAllVisible}>
                  Tout
                </button>
                <button type="button" className="btn btn-ghost btn-xs" onClick={clearChannels}>
                  Vider
                </button>
              </div>
            </div>

            <div className="conv-search conv-search-inline">
              <Search size={14} />
              <input
                type="search"
                className="input input-flat input-sm"
                placeholder="Filtrer les conversations…"
                value={channelQuery}
                onChange={(event) => setChannelQuery(event.target.value)}
              />
              {channelQuery ? (
                <button type="button" className="input-clear" onClick={() => setChannelQuery('')}>
                  <X size={13} />
                </button>
              ) : null}
            </div>

            <div className="picker-list">
              {filteredConversations.length === 0 ? (
                <span className="hint picker-empty">Aucune conversation trouvée.</span>
              ) : (
                filteredConversations.map((conversation) => (
                  <label key={conversation.id} className="picker-row">
                    <input
                      type="checkbox"
                      className="checkbox"
                      checked={selectedChannels.has(conversation.id)}
                      onChange={() => toggleChannel(conversation.id)}
                    />
                    <span className={cx('picker-icon', `conv-avatar-${conversation.type}`)}>
                      <TypeIcon type={conversation.type} />
                    </span>
                    <span className="picker-name">{conversationDisplayName(conversation)}</span>
                    <span className="picker-meta">
                      {typeLabel(conversation.type)} · {formatCount(conversation.message_count)}
                    </span>
                  </label>
                ))
              )}
            </div>

            <span className="hint">
              {selectedChannelCount
                ? `${selectedChannelCount} conversation(s) ciblée(s).`
                : 'Aucune conversation sélectionnée = toutes les conversations.'}
            </span>
          </div>

          <div className="scope-options">
            {initialChannelId ? (
              <button
                type="button"
                className="btn btn-ghost btn-sm btn-block"
                onClick={() => toggleChannel(initialChannelId)}
              >
                {selectedChannels.has(initialChannelId)
                  ? 'Retirer la conversation actuelle'
                  : 'Ajouter la conversation actuelle'}
              </button>
            ) : null}

            <label className={cx('option-card', initialMessageIds.length === 0 && 'disabled')}>
              <input
                type="checkbox"
                className="checkbox"
                checked={useMessageSelection && initialMessageIds.length > 0}
                disabled={!initialMessageIds.length || mode !== 'archive'}
                onChange={(event) => setUseMessageSelection(event.target.checked)}
              />
              <span>
                <strong>Utiliser la sélection de messages ({initialMessageIds.length})</strong>
                <span className="hint">
                  {mode === 'archive'
                    ? 'Les IDs sélectionnés dans la conversation courante seront ciblés en priorité.'
                    : 'Disponible uniquement en mode archive.'}
                </span>
              </span>
            </label>

            <div className="scope-note">
              <AlertTriangle size={15} />
              <span>
                Le pack ne contient que vos propres messages. Le mode scan peut cibler des messages plus
                anciens via l'API, mais uniquement ceux de votre compte.
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="section-card">
        <div className="section-title">
          <span className="step-badge">3</span>
          <h3>Filtres</h3>
          <Filter size={15} className="muted" />
        </div>

        <div className="form-grid">
          <label className="field field-full">
            <span className="label">Texte contenu</span>
            <input
              type="text"
              className="input"
              placeholder="Ex. un mot présent dans les messages"
              value={filters.q}
              onChange={(event) => updateFilter('q', event.target.value)}
            />
          </label>

          <label className="field field-full">
            <span className="label">Expression régulière</span>
            <input
              type="text"
              className="input mono"
              placeholder="Ex. ^bonjour.*"
              value={filters.regex}
              onChange={(event) => updateFilter('regex', event.target.value)}
              spellCheck={false}
            />
          </label>

          <label className="field">
            <span className="label">Du</span>
            <input
              type="date"
              className="input"
              value={filters.from}
              onChange={(event) => updateFilter('from', event.target.value)}
            />
          </label>

          <label className="field">
            <span className="label">Au</span>
            <input
              type="date"
              className="input"
              value={filters.to}
              onChange={(event) => updateFilter('to', event.target.value)}
            />
          </label>

          <label className="field">
            <span className="label">Contenu</span>
            <select
              className="select"
              value={filters.has}
              onChange={(event) => updateFilter('has', event.target.value)}
            >
              <option value="all">Tous</option>
              <option value="file">Avec fichier</option>
              <option value="image">Avec image</option>
              <option value="link">Avec lien</option>
            </select>
          </label>

          <label className="field">
            <span className="label">ID minimum</span>
            <input
              type="text"
              className="input mono"
              placeholder="Snowflake"
              value={filters.min_id}
              onChange={(event) => updateFilter('min_id', event.target.value)}
            />
          </label>

          <label className="field">
            <span className="label">ID maximum</span>
            <input
              type="text"
              className="input mono"
              placeholder="Snowflake"
              value={filters.max_id}
              onChange={(event) => updateFilter('max_id', event.target.value)}
            />
          </label>

          <label className="field checkbox-field field-full">
            <input
              type="checkbox"
              className="checkbox"
              checked={filters.include_pinned}
              onChange={(event) => updateFilter('include_pinned', event.target.checked)}
            />
            <span>Inclure les messages épinglés</span>
          </label>
        </div>
      </section>

      <section className="section-card">
        <div className="section-title">
          <span className="step-badge">4</span>
          <h3>Délais et tentatives</h3>
        </div>
        <div className="form-grid form-grid-3">
          <label className="field">
            <span className="label">delete_delay_ms</span>
            <input
              type="number"
              className="input"
              min="0"
              step="100"
              value={delays.delete_delay_ms}
              onChange={(event) => updateDelay('delete_delay_ms', event.target.value)}
            />
            <span className="hint">Pause entre deux suppressions. Défaut 1000 ms.</span>
          </label>
          <label className="field">
            <span className="label">search_delay_ms</span>
            <input
              type="number"
              className="input"
              min="0"
              step="1000"
              value={delays.search_delay_ms}
              onChange={(event) => updateDelay('search_delay_ms', event.target.value)}
            />
            <span className="hint">Pause entre les pages de recherche (scan). Défaut 30 000 ms.</span>
          </label>
          <label className="field">
            <span className="label">max_attempts</span>
            <input
              type="number"
              className="input"
              min="1"
              step="1"
              value={delays.max_attempts}
              onChange={(event) => updateDelay('max_attempts', event.target.value)}
            />
            <span className="hint">Nombre d'essais par message. Défaut 2.</span>
          </label>
        </div>

        <div className="form-grid form-grid-3">
          <label className="field field-checkbox">
            <input
              type="checkbox"
              className="checkbox"
              checked={Boolean(delays.jitter)}
              onChange={(event) => updateDelay('jitter', event.target.checked)}
            />
            <span>
              <strong>Jitter (hasard)</strong>
              <span className="hint">Ajoute jusqu'à 35 % de délai aléatoire entre deux suppressions.</span>
            </span>
          </label>
          <label className="field">
            <span className="label">pause_every</span>
            <input
              type="number"
              className="input"
              min="0"
              step="10"
              value={delays.pause_every}
              onChange={(event) => updateDelay('pause_every', event.target.value)}
            />
            <span className="hint">Pause longue toutes les N suppressions (0 = désactivé).</span>
          </label>
          <label className="field">
            <span className="label">pause_ms</span>
            <input
              type="number"
              className="input"
              min="0"
              step="1000"
              value={delays.pause_ms}
              onChange={(event) => updateDelay('pause_ms', event.target.value)}
            />
            <span className="hint">Durée de la pause longue. Défaut 5000 ms.</span>
          </label>
        </div>
      </section>

      <section className="section-card">
        <div className="section-title">
          <span className="step-badge">5</span>
          <h3>Confirmation</h3>
        </div>

        <label className={cx('dry-run-card', dryRun && 'active')}>
          <input type="checkbox" className="checkbox" checked={dryRun} onChange={(event) => setDryRun(event.target.checked)} />
          <span>
            <strong>
              Dry-run (aperçu) {dryRun ? <CheckCircle2 size={14} /> : null}
            </strong>
            <span className="hint">
              Coché par défaut : aucune suppression n'est envoyée à Discord. Le job liste seulement les
              messages qui seraient supprimés.
            </span>
          </span>
        </label>

        {dryRun ? (
          <div className="safe-banner">
            <Eye size={18} />
            <div>
              <strong>Mode aperçu actif.</strong> Le job ne supprimera rien. Décochez cette case uniquement
              après avoir vérifié la simulation.
            </div>
          </div>
        ) : (
          <div className="danger-banner">
            <AlertTriangle size={20} />
            <div>
              <strong>Suppression réelle activée.</strong>
              <p>Vous supprimez vos propres messages. Action irréversible.</p>
            </div>
          </div>
        )}
      </section>

      {error ? (
        <div className="inline-alert inline-alert-error">
          <AlertTriangle size={17} />
          <span>{error}</span>
        </div>
      ) : null}

      {job || jobError ? (
        <section className="section-card job-live">
          <div className="section-title">
            <h3>
              <Play size={15} /> Job en direct
            </h3>
            <JobStatusChip job={job} error={jobError} />
          </div>
          {job ? (
            <>
              <ProgressBar job={job} tone={job.kind === 'delete' ? 'danger' : 'accent'} />
              {job.result?.note ? <p className="hint">{job.result.note}</p> : null}
              {job.result?.deleted !== undefined ? (
                <p className="hint">Messages supprimés : {formatCount(job.result.deleted)}</p>
              ) : null}
              <JobLogs logs={job.logs || []} emptyText="En attente des premiers logs…" />
            </>
          ) : (
            <div className="inline-alert inline-alert-error">
              <AlertTriangle size={16} />
              <span>{jobError || 'Job introuvable.'}</span>
            </div>
          )}
        </section>
      ) : null}
    </Modal>
  )
}
