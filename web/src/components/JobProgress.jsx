import { useEffect, useRef } from 'react'
import { AlertTriangle, Ban, CheckCircle2, Loader2 } from 'lucide-react'
import { cx, formatCount, formatTime, jobStatusLabel } from '../utils.js'

export function progressPercent(job) {
  if (!job) return 0
  const progress = job.progress || {}
  const total = Number(progress.total) || 0
  const handled =
    (Number(progress.done) || 0) + (Number(progress.failed) || 0) + (Number(progress.skipped) || 0)
  if (total > 0) return Math.max(0, Math.min(100, (handled / total) * 100))
  if (job.status === 'done') return 100
  return 0
}

export function JobStatusChip({ job, error }) {
  if (!job) {
    return (
      <span className={cx('status-chip', error ? 'status-error' : 'status-muted')}>
        {error ? <AlertTriangle size={12} /> : <Loader2 size={12} className="spin" />}
        {error ? 'Indisponible' : 'Démarrage…'}
      </span>
    )
  }
  const status = job.status || 'running'
  const Icon =
    status === 'running'
      ? Loader2
      : status === 'done'
        ? CheckCircle2
        : status === 'stopped'
          ? Ban
          : AlertTriangle
  return (
    <span
      className={cx(
        'status-chip',
        status === 'running' && 'status-info',
        status === 'done' && 'status-ok',
        status === 'stopped' && 'status-warn',
        status === 'error' && 'status-error',
      )}
    >
      <Icon size={12} className={status === 'running' ? 'spin' : undefined} />
      {jobStatusLabel(status)}
    </span>
  )
}

export function ProgressBar({ job, tone = 'accent', showLabel = true }) {
  const percent = progressPercent(job)
  const progress = job?.progress || {}
  return (
    <div className="job-progress">
      <div className="job-progress-track">
        <div
          className={cx('job-progress-fill', `job-progress-${tone}`)}
          style={{ width: `${percent}%` }}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percent)}
        />
      </div>
      {showLabel ? (
        <div className="job-progress-labels">
          <span>
            {formatCount(progress.done)} / {formatCount(progress.total)} traités
          </span>
          <span className="job-progress-details">
            {progress.failed ? <span className="text-danger">{formatCount(progress.failed)} échecs</span> : null}
            {progress.skipped ? <span>{formatCount(progress.skipped)} ignorés</span> : null}
            <span>{Math.round(percent)} %</span>
          </span>
        </div>
      ) : null}
    </div>
  )
}

const LOG_ICONS = {
  error: AlertTriangle,
  warn: AlertTriangle,
  success: CheckCircle2,
}

export function JobLogs({ logs = [], emptyText = 'Aucun log pour le moment.' }) {
  const ref = useRef(null)

  useEffect(() => {
    const element = ref.current
    if (element) element.scrollTop = element.scrollHeight
  }, [logs.length])

  if (!logs.length) {
    return <div className="log-view log-empty hint">{emptyText}</div>
  }

  return (
    <div className="log-view" ref={ref}>
      {logs.map((log, index) => {
        const Icon = LOG_ICONS[log.level]
        return (
          <div key={`${log.ts}-${index}`} className={cx('log-line', `log-${log.level}`)}>
            <span className="log-time">{formatTime(log.ts)}</span>
            {Icon ? <Icon size={11} className="log-icon" /> : null}
            <span className="log-text">{log.text}</span>
          </div>
        )
      })}
    </div>
  )
}
