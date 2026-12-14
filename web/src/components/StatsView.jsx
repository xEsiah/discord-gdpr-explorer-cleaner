import { useEffect, useState } from 'react'
import {
  BarChart3,
  Calendar,
  Download,
  HardDrive,
  MessageSquare,
  PieChart,
  Users,
} from 'lucide-react'
import { api } from '../api.js'
import { cx, formatBytes, formatCount } from '../utils.js'

const KIND_COLORS = {
  image: '#5865f2',
  video: '#eb459e',
  audio: '#faa61a',
  file: '#57f287',
}

export default function StatsView({ toast }) {
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    api('/stats')
      .then((data) => {
        if (cancelled) return
        setStats(data)
      })
      .catch((err) => {
        if (cancelled) return
        setError(err?.message || 'Impossible de charger les statistiques.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (loading) {
    return (
      <div className="main-view">
        <div className="empty empty-center">
          <span className="empty-icon empty-icon-lg">
            <BarChart3 size={30} className="spin" />
          </span>
          <h2>Chargement des statistiques…</h2>
          <span className="hint">Analyse de votre pack en cours.</span>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="main-view">
        <div className="empty empty-center">
          <span className="empty-icon empty-icon-lg empty-icon-error">
            <BarChart3 size={30} />
          </span>
          <h2>Statistiques indisponibles</h2>
          <p>{error}</p>
        </div>
      </div>
    )
  }

  const totals = stats?.totals || {}
  const byMonth = stats?.by_month || []
  const byKind = stats?.by_attachment_kind || []
  const byConv = stats?.by_conversation || []
  const maxMonth = Math.max(1, ...byMonth.map((m) => m.count))
  const maxConv = Math.max(1, ...byConv.map((c) => c.messages))
  const totalAttachments = totals.attachments || 0

  // Conic gradient pour le camembert des types de pièces jointes
  let pieGradient = 'conic-gradient(var(--bg-tertiary) 0deg 360deg)'
  if (totalAttachments > 0) {
    let angle = 0
    const stops = byKind.map((entry) => {
      const color = KIND_COLORS[entry.kind] || '#99aab5'
      const slice = (entry.count / totalAttachments) * 360
      const start = angle
      angle += slice
      return `${color} ${start}deg ${angle}deg`
    })
    pieGradient = `conic-gradient(${stops.join(', ')})`
  }

  const exportUrl = (format) => `/api/export?format=${format}`

  return (
    <div className="main-view stats-view">
      <header className="stats-header">
        <div className="stats-header-text">
          <div className="stats-header-icon">
            <BarChart3 size={22} />
          </div>
          <div>
            <h1>Statistiques du pack</h1>
            <p className="hint">
              Aperçu global de vos messages et pièces jointes, calculé localement.
            </p>
          </div>
        </div>
        <div className="stats-header-actions">
          <a className="btn btn-secondary" href={exportUrl('json')} download>
            <Download size={15} /> Export JSON
          </a>
          <a className="btn btn-secondary" href={exportUrl('csv')} download>
            <Download size={15} /> Export CSV
          </a>
        </div>
      </header>

      <section className="stats-cards">
        <div className="stat-card stat-card-messages">
          <div className="stat-card-icon">
            <MessageSquare size={20} />
          </div>
          <div className="stat-card-body">
            <div className="stat-value">{formatCount(totals.messages || 0)}</div>
            <div className="stat-label">Messages envoyés</div>
          </div>
        </div>
        <div className="stat-card stat-card-convs">
          <div className="stat-card-icon">
            <Users size={20} />
          </div>
          <div className="stat-card-body">
            <div className="stat-value">{formatCount(totals.conversations || 0)}</div>
            <div className="stat-label">Conversations</div>
          </div>
        </div>
        <div className="stat-card stat-card-attachments">
          <div className="stat-card-icon">
            <HardDrive size={20} />
          </div>
          <div className="stat-card-body">
            <div className="stat-value">{formatCount(totals.attachments || 0)}</div>
            <div className="stat-label">Pièces jointes</div>
          </div>
        </div>
        <div className="stat-card stat-card-size">
          <div className="stat-card-icon">
            <Calendar size={20} />
          </div>
          <div className="stat-card-body">
            <div className="stat-value">{formatBytes(totals.attachment_bytes || 0)}</div>
            <div className="stat-label">Taille des médias</div>
          </div>
        </div>
      </section>

      <section className="stats-block stats-block-period">
        <div className="stats-block-header">
          <Calendar size={16} />
          <h2>Période couverte</h2>
        </div>
        <div className="period-range">
          <div className="period-endpoint">
            <span className="period-label">Premier message</span>
            <span className="period-value">
              {stats?.first_message_at
                ? new Date(stats.first_message_at).toLocaleDateString('fr-FR', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })
                : '—'}
            </span>
          </div>
          <div className="period-arrow">→</div>
          <div className="period-endpoint">
            <span className="period-label">Dernier message</span>
            <span className="period-value">
              {stats?.last_message_at
                ? new Date(stats.last_message_at).toLocaleDateString('fr-FR', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })
                : '—'}
            </span>
          </div>
        </div>
      </section>

      <div className="stats-two-col">
        <section className="stats-block">
          <div className="stats-block-header">
            <BarChart3 size={16} />
            <h2>Messages par mois</h2>
          </div>
          <div className="bar-list">
            {byMonth.map((entry) => (
              <div key={entry.month} className="bar-row">
                <span className="bar-label">{entry.month}</span>
                <div className="bar-track">
                  <div
                    className="bar-fill bar-fill-month"
                    style={{ width: `${(entry.count / maxMonth) * 100}%` }}
                  />
                </div>
                <span className="bar-value">{formatCount(entry.count)}</span>
              </div>
            ))}
            {byMonth.length === 0 && <p className="hint">Aucun message.</p>}
          </div>
        </section>

        <section className="stats-block">
          <div className="stats-block-header">
            <PieChart size={16} />
            <h2>Pièces jointes par type</h2>
          </div>
          {totalAttachments > 0 ? (
            <div className="pie-layout">
              <div className="pie-chart" style={{ background: pieGradient }} />
              <ul className="pie-legend">
                {byKind.map((entry) => (
                  <li key={entry.kind} className="pie-legend-item">
                    <span
                      className="pie-legend-dot"
                      style={{ background: KIND_COLORS[entry.kind] || '#99aab5' }}
                    />
                    <span className="pie-legend-label">{entry.kind}</span>
                    <span className="pie-legend-value">{formatCount(entry.count)}</span>
                    <span className="pie-legend-pct">
                      {Math.round((entry.count / totalAttachments) * 100)}%
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="hint">Aucune pièce jointe.</p>
          )}
        </section>
      </div>

      <section className="stats-block">
        <div className="stats-block-header">
          <MessageSquare size={16} />
          <h2>Conversations les plus actives</h2>
        </div>
        <div className="conv-list">
          {byConv.slice(0, 12).map((entry, index) => (
            <div key={entry.id} className="conv-row">
              <span className="conv-rank">#{index + 1}</span>
              <span className="conv-name" title={entry.name}>
                {entry.name}
              </span>
              <div className="conv-track">
                <div
                  className="conv-fill"
                  style={{ width: `${(entry.messages / maxConv) * 100}%` }}
                />
              </div>
              <span className="conv-count">{formatCount(entry.messages)}</span>
            </div>
          ))}
          {byConv.length === 0 && <p className="hint">Aucune conversation.</p>}
        </div>
      </section>
    </div>
  )
}