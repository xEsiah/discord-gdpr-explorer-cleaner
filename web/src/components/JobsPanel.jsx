import {
  Download,
  FileArchive,
  Inbox,
  Loader2,
  Square,
  Trash2,
  X,
} from 'lucide-react'
import { jobFileUrl } from '../api.js'
import { ProgressBar, JobStatusChip } from './JobProgress.jsx'
import { cx, formatDateTime, jobStatusLabel, shorten } from '../utils.js'

function JobKindIcon({ kind }) {
  if (kind === 'delete') return <Trash2 size={16} />
  return <Download size={16} />
}

export default function JobsPanel({ open, jobs, onClose, onStopJob, onClearFinished }) {
  if (!open) return null

  const finished = jobs.filter((entry) => entry.job && entry.job.status !== 'running')
  const runningCount = jobs.filter((entry) => !entry.job || entry.job.status === 'running').length

  return (
    <aside className="jobs-drawer" aria-label="Jobs">
      <header className="jobs-header">
        <div>
          <h2>Jobs</h2>
          <span className="hint">
            {runningCount ? `${runningCount} en cours` : 'Aucun job en cours'} · {jobs.length} au total
          </span>
        </div>
        <div className="jobs-header-actions">
          {finished.length ? (
            <button type="button" className="btn btn-ghost btn-xs" onClick={onClearFinished}>
              Effacer terminés
            </button>
          ) : null}
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer le panneau des jobs">
            <X size={18} />
          </button>
        </div>
      </header>

      <div className="jobs-list">
        {jobs.length === 0 ? (
          <div className="empty empty-compact">
            <span className="empty-icon">
              <Inbox size={25} />
            </span>
            <p>Aucun job</p>
            <span className="hint">
              Les téléchargements et suppressions lancés depuis l'interface apparaîtront ici.
            </span>
          </div>
        ) : null}

        {jobs.map((entry) => {
          const { id, kind, meta, job, error: jobError } = entry
          const running = !job || job.status === 'running'
          return (
            <article key={id} className={cx('job-card', `job-${kind}`, job?.status ? `job-status-${job.status}` : '')}>
              <div className="job-card-head">
                <span className={cx('job-kind-icon', `job-kind-${kind}`)}>
                  <JobKindIcon kind={kind} />
                </span>
                <div className="job-card-title">
                  <strong>{meta?.label || (kind === 'delete' ? 'Suppression' : 'Téléchargement')}</strong>
                  <span className="job-id mono" title={id}>
                    {shorten(id, 16)}
                    {job?.created_at ? ` · ${formatDateTime(job.created_at)}` : ''}
                  </span>
                </div>
                <JobStatusChip job={job} error={jobError} />
              </div>

              {job ? (
                <>
                  <ProgressBar job={job} tone={kind === 'delete' ? 'danger' : 'accent'} />
                  {job.logs?.length ? (
                    <p className={cx('job-last-log', `log-${job.logs[job.logs.length - 1].level}`)}>
                      {job.logs[job.logs.length - 1].text}
                    </p>
                  ) : null}
                  {job.result?.note ? <p className="hint">{job.result.note}</p> : null}
                  {job.result?.filename && kind === 'download' ? (
                    <p className="hint">
                      Fichier : <span className="mono">{job.result.filename}</span>
                    </p>
                  ) : null}
                  {job.result?.deleted !== undefined && kind === 'delete' ? (
                    <p className="hint">Messages supprimés : {job.result.deleted}</p>
                  ) : null}
                </>
              ) : jobError ? (
                <p className="inline-alert inline-alert-error">
                  <span>{jobError}</span>
                </p>
              ) : (
                <p className="hint">
                  <Loader2 size={12} className="spin" /> Récupération de l'état…
                </p>
              )}

              <div className="job-actions">
                {running ? (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => onStopJob?.(id)}>
                    <Square size={13} fill="currentColor" />
                    Arrêter
                  </button>
                ) : null}
                {kind === 'download' && job?.status === 'done' ? (
                  <a className="btn btn-secondary btn-sm" href={jobFileUrl(id)} download>
                    <FileArchive size={14} />
                    Télécharger le ZIP
                  </a>
                ) : null}
                <span className="job-status-text">{job ? jobStatusLabel(job.status) : '…'}</span>
              </div>
            </article>
          )
        })}
      </div>

      <footer className="jobs-footer">
        <span className="hint">Polling automatique toutes les 700 ms. Les liens CDN peuvent expirer.</span>
      </footer>
    </aside>
  )
}
