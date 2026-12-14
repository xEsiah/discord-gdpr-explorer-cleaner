import { useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Database,
  FileArchive,
  FolderOpen,
  Loader2,
  MessageSquare,
  Paperclip,
  ShieldCheck,
  UploadCloud,
  Users,
} from 'lucide-react'
import { uploadArchive } from '../api.js'
import { cx, formatCount, formatDateTime, shorten } from '../utils.js'

function StatCard({ icon: Icon, label, value }) {
  return (
    <div className="stat-card">
      <span className="stat-icon">
        <Icon size={18} />
      </span>
      <strong>{formatCount(value)}</strong>
      <span>{label}</span>
    </div>
  )
}

export default function ImportView({ status, onImported, onExplore, toast }) {
  const inputRef = useRef(null)
  const [dragging, setDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(null)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  const current = result || status
  const stats = current?.stats && (result || status?.imported) ? current.stats : null

  const handleFile = async (file) => {
    if (!file) return
    if (!file.name.toLowerCase().endsWith('.zip')) {
      setError('Le pack doit être un fichier .zip exporté depuis Discord.')
      toast?.error?.('Fichier invalide : un .zip est attendu.')
      return
    }

    setUploading(true)
    setError('')
    setProgress({ percent: 0, loaded: 0, total: file.size || null })
    try {
      const data = await uploadArchive(file, {
        onProgress: (value) => setProgress(value),
      })
      setResult(data)
      toast?.success?.(`Pack importé : ${formatCount(data?.stats?.messages)} messages indexés.`)
      onImported?.(data)
    } catch (err) {
      if (err?.name === 'AbortError') return
      const message = err?.message || "L'import a échoué."
      setError(message)
      toast?.error?.(message)
    } finally {
      setUploading(false)
    }
  }

  const onInputChange = (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    handleFile(file)
  }

  const onDrop = (event) => {
    event.preventDefault()
    event.stopPropagation()
    setDragging(false)
    if (uploading) return
    const file = event.dataTransfer?.files?.[0]
    handleFile(file)
  }

  return (
    <div className="main-view import-page">
      <div className="import-wrap">
        <header className="import-hero">
          <span className="import-logo">
            <FileArchive size={34} />
          </span>
          <h1>Discord GDPR Explorer & Cleaner</h1>
          <p>
            Explorez, recherchez et exportez votre pack de données Discord — 100 % en local, sans envoyer
            vos données à un tiers.
          </p>
          <span className="privacy-chip">
            <ShieldCheck size={14} /> Traitement local · aucune donnée envoyée au cloud
          </span>
        </header>

        <div className="warn-banner import-scope-banner">
          <AlertTriangle size={19} />
          <div>
            <strong>Ce pack ne contient que les messages envoyés par vous.</strong>
            <p>
              Les messages des autres participants ne figurent pas dans l'archive Discord. Les conversations
              sont donc affichées uniquement de votre côté.
            </p>
          </div>
        </div>

        <section
          className={cx('dropzone', dragging && 'dragging', uploading && 'uploading')}
          onDragOver={(event) => {
            event.preventDefault()
            setDragging(true)
          }}
          onDragLeave={(event) => {
            event.preventDefault()
            setDragging(false)
          }}
          onDrop={onDrop}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip"
            className="visually-hidden"
            onChange={onInputChange}
            disabled={uploading}
          />

          {uploading ? (
            <div className="dropzone-progress">
              <Loader2 size={34} className="spin" />
              <h2>Import en cours…</h2>
              <p className="hint">Le backend décompresse et indexe le pack. Cela peut prendre quelques instants.</p>
              <div className="upload-progress">
                <div
                  className={cx('upload-progress-fill', progress?.percent == null && 'indeterminate')}
                  style={progress?.percent != null ? { width: `${progress.percent}%` } : undefined}
                />
              </div>
              <span className="hint">
                {progress?.percent != null
                  ? `${Math.round(progress.percent)} % envoyé`
                  : 'Envoi du fichier…'}
              </span>
            </div>
          ) : (
            <>
              <span className="dropzone-icon">
                <UploadCloud size={34} />
              </span>
              <h2>Glissez votre pack Discord ici</h2>
              <p className="hint">Fichier .zip exporté depuis Discord · « Demande de données »</p>
              <button type="button" className="btn btn-primary" onClick={() => inputRef.current?.click()}>
                <FolderOpen size={16} />
                Choisir un pack
              </button>
              <span className="hint">ou déposez-le dans cette zone</span>
            </>
          )}
        </section>

        {error ? (
          <div className="inline-alert inline-alert-error">
            <AlertTriangle size={17} />
            <span>{error}</span>
          </div>
        ) : null}

        {result ? (
          <div className="inline-alert inline-alert-success">
            <CheckCircle2 size={17} />
            <span>
              Import terminé : <strong>{shorten(result.archive_name || 'pack', 48)}</strong> —{' '}
              {formatCount(result.stats?.messages)} messages dans {formatCount(result.stats?.conversations)}{' '}
              conversations.
            </span>
          </div>
        ) : null}

        {stats ? (
          <section className="import-stats">
            <div className="import-stats-head">
              <div>
                <h2>Pack {result ? 'importé' : 'actuel'}</h2>
                <p className="hint">
                  {current.archive_name ? shorten(current.archive_name, 70) : 'Nom inconnu'}
                  {current.imported_at ? ` · importé le ${formatDateTime(current.imported_at)}` : ''}
                </p>
              </div>
              {status?.account ? (
                <span className="status-chip status-muted">
                  <Database size={12} /> {status.account.name}
                </span>
              ) : null}
            </div>

            <div className="stats-grid">
              <StatCard icon={MessageSquare} label="messages" value={stats.messages} />
              <StatCard icon={FolderOpen} label="conversations" value={stats.conversations} />
              <StatCard icon={Paperclip} label="pièces jointes" value={stats.attachments} />
              <StatCard icon={Users} label="utilisateurs" value={stats.users} />
            </div>

            <div className="import-cta">
              <span className="hint">
                Un nouvel import remplace l'index courant. Vos jobs et votre token ne sont pas affectés.
              </span>
              <button type="button" className="btn btn-primary" onClick={onExplore}>
                Explorer les conversations
                <ArrowRight size={16} />
              </button>
            </div>
          </section>
        ) : (
          <div className="import-hint-grid">
            <div className="import-hint-card">
              <MessageSquare size={17} />
              <strong>Vos messages uniquement</strong>
              <span>Chaque conversation est limitée à votre côté de l'historique.</span>
            </div>
            <div className="import-hint-card">
              <Paperclip size={17} />
              <strong>Pièces jointes</strong>
              <span>Les liens CDN Discord peuvent expirer : utilisez les jobs de téléchargement.</span>
            </div>
            <div className="import-hint-card">
              <ShieldCheck size={17} />
              <strong>Données locales</strong>
              <span>Le pack reste sur votre machine. Aucune connexion hors API Discord.</span>
            </div>
          </div>
        )}

        <footer className="import-footnote">
          <span className="hint">
            Astuce : l'export Discord arrive généralement sous forme d'un ZIP contenant plusieurs dossiers
            <span className="mono"> messages/</span>. Sélectionnez directement ce ZIP.
          </span>
        </footer>
      </div>
    </div>
  )
}
