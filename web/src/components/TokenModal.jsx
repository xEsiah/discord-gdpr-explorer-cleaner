import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  KeyRound,
  Loader2,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import Modal from './Modal.jsx'
import {
  ApiError,
  checkToken,
  clearSessionToken,
  getToken,
  hasToken,
  setSessionToken,
} from '../api.js'
import { cx } from '../utils.js'

/**
 * Modale de configuration du token Discord.
 * Contraintes : stockage sessionStorage exclusivement, token jamais affiché,
 * jamais transmis autrement que via le header X-Discord-Token.
 */
export default function TokenModal({ open, onClose, onTokenChanged, toast }) {
  const [configured, setConfigured] = useState(hasToken())
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [showHelp, setShowHelp] = useState(false)
  const [copied, setCopied] = useState(false)
  const [copiedIntercept, setCopiedIntercept] = useState(false)

  const TOKEN_SNIPPET = `window.webpackChunkdiscord_app.push([
  [Math.random()],
  {},
  (req) => {
    for (const id of Object.keys(req.c || {})) {
      try {
        const mod = req.c[id] && req.c[id].exports
        if (!mod) continue
        const candidates = [mod.default, mod].filter(Boolean)
        for (const c of candidates) {
          if (typeof c.getToken === 'function') {
            return copy(c.getToken())
          }
        }
        // Repli : chercher une chaîne ressemblant à un token Discord
        let text = ''
        try { text = JSON.stringify(mod) } catch (e) { text = String(mod) }
        const m = text.match(/"([A-Za-z0-9_-]{24,}\\.[A-Za-z0-9_-]{6,}\\.[A-Za-z0-9_-]{20,})"/)
        if (m) return copy(m[1])
      } catch (e) {}
    }
    console.log('Token non trouvé via webpack. Utilisez la méthode 3 ou 4.')
  },
])`

  const INTERCEPT_SNIPPET = `const _fetch = window.fetch
window.fetch = (...args) => {
  try {
    const h = args[1] && args[1].headers
    const t = h && (h.Authorization || h.authorization)
    if (t) console.log('%cTOKEN ->', 'color:#5865f2;font-weight:bold', t)
  } catch (e) {}
  return _fetch(...args)
}
console.log('Intercepteur actif. Cliquez/naviguez dans Discord : le token s\\'affichera ici.')`

  useEffect(() => {
    if (!open) return
    setConfigured(hasToken())
    setValue('')
    setResult(null)
    setError('')
    setBusy(false)
  }, [open])

  if (!open) return null

  const verify = async () => {
    const candidate = value.trim() || getToken()
    if (!candidate) {
      setError('Aucun token à vérifier. Collez un token Discord ci-dessous.')
      return
    }
    setBusy(true)
    setError('')
    setResult(null)
    try {
      const data = await checkToken(candidate)
      setSessionToken(candidate)
      setConfigured(true)
      setValue('')
      setResult(data)
      onTokenChanged?.(true, data)
      toast?.success?.(`Token valide — connecté en tant que ${data.username || data.id}.`)
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Vérification impossible.'
      setError(message)
      toast?.error?.(message)
    } finally {
      setBusy(false)
    }
  }

  const remove = () => {
    clearSessionToken()
    setConfigured(false)
    setValue('')
    setResult(null)
    setError('')
    onTokenChanged?.(false, null)
    toast?.info?.('Token supprimé de cette session.')
  }

  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(TOKEN_SNIPPET)
      setCopied(true)
      toast?.success?.('Commande copiée dans le presse-papiers.')
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Impossible de copier automatiquement. Sélectionnez le texte manuellement.')
    }
  }

  const copyIntercept = async () => {
    try {
      await navigator.clipboard.writeText(INTERCEPT_SNIPPET)
      setCopiedIntercept(true)
      toast?.success?.('Commande copiée dans le presse-papiers.')
      window.setTimeout(() => setCopiedIntercept(false), 2000)
    } catch {
      setError('Impossible de copier automatiquement. Sélectionnez le texte manuellement.')
    }
  }

  return (
    <Modal
      title="Token Discord"
      subtitle="Requis uniquement pour les actions de suppression via l'API Discord."
      icon={KeyRound}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Fermer
          </button>
          <button type="button" className="btn btn-primary" onClick={verify} disabled={busy}>
            {busy ? <Loader2 size={16} className="spin" /> : <ShieldCheck size={16} />}
            {busy ? 'Vérification…' : 'Vérifier'}
          </button>
        </>
      }
    >
      <div className="token-status-row">
        <span className={cx('status-chip', configured ? 'status-ok' : 'status-muted')}>
          <span className="status-dot" />
          {configured ? 'Token configuré' : 'Token absent'}
        </span>
        <span className="hint">sessionStorage uniquement</span>
      </div>

      <div className="token-help">
        <button
          type="button"
          className="token-help-toggle"
          onClick={() => setShowHelp((previous) => !previous)}
          aria-expanded={showHelp}
        >
          {showHelp ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          <span>Comment récupérer mon token Discord ?</span>
        </button>

        {showHelp ? (
          <div className="token-help-body">
            <p className="hint">
              Discord ne propose pas de bouton « exporter mon token ». Les versions récentes ne stockent
              plus la clé <code>token</code> dans le stockage local : utilisez la méthode 1 ou 2.
            </p>

            <div className="token-help-method">
              <strong>Méthode 1 — en-tête d'une requête réseau (la plus fiable)</strong>
              <ol>
                <li>Dans Discord web, appuyez sur <code>F12</code>, puis onglet <strong>Réseau</strong> (Network).</li>
                <li>Rechargez la page (<code>Ctrl+R</code>) et filtrez par <code>api</code> ou <code>science</code>.</li>
                <li>Cliquez sur une requête vers <code>discord.com/api</code>, puis onglet <strong>En-têtes</strong> (Headers).</li>
                <li>Trouvez l'en-tête <code>Authorization</code> et copiez sa valeur (sans le mot « Bearer »).</li>
              </ol>
            </div>

            <div className="token-help-method">
              <strong>Méthode 2 — intercepteur automatique (le plus simple)</strong>
              <ol>
                <li>Dans Discord web, appuyez sur <code>F12</code>, puis onglet <strong>Console</strong>.</li>
                <li>Collez la commande ci-dessous et appuyez sur <code>Entrée</code>.</li>
                <li>Cliquez ou naviguez dans Discord : le token s'affiche dans la console, copiez-le.</li>
              </ol>
              <pre className="token-snippet">{INTERCEPT_SNIPPET}</pre>
              <button type="button" className="btn btn-ghost btn-sm" onClick={copyIntercept}>
                {copiedIntercept ? <CheckCircle2 size={15} /> : <Copy size={15} />}
                {copiedIntercept ? 'Copié' : 'Copier la commande'}
              </button>
            </div>

            <div className="token-help-method">
              <strong>Méthode 3 — commande console (copie directe)</strong>
              <ol>
                <li>Dans Discord web, appuyez sur <code>F12</code>, puis onglet <strong>Console</strong>.</li>
                <li>Collez la commande ci-dessous et appuyez sur <code>Entrée</code> : le token est copié dans le presse-papiers.</li>
              </ol>
              <pre className="token-snippet">{TOKEN_SNIPPET}</pre>
              <button type="button" className="btn btn-ghost btn-sm" onClick={copySnippet}>
                {copied ? <CheckCircle2 size={15} /> : <Copy size={15} />}
                {copied ? 'Copié' : 'Copier la commande'}
              </button>
              <p className="hint">
                Si rien n'est copié, Discord a changé sa structure interne : utilisez la méthode 1 ou 2.
              </p>
            </div>

            <div className="token-help-method">
              <strong>Méthode 4 — stockage local (peut être absent)</strong>
              <ol>
                <li>Ouvrez Discord dans le navigateur (<code>https://discord.com/app</code>) et connectez-vous.</li>
                <li>Appuyez sur <code>F12</code> → <strong>Application</strong> → <strong>Stockage local</strong> → <code>https://discord.com</code>.</li>
                <li>Cherchez la clé <code>token</code> et copiez sa valeur <strong>sans les guillemets</strong>.</li>
              </ol>
              <p className="hint">
                Sur les versions récentes, cette clé n'existe plus. Dans ce cas, utilisez la méthode 1, 2 ou 3.
              </p>
            </div>

            <div className="warn-banner warn-banner-compact">
              <AlertTriangle size={16} />
              <div>
                <strong>Ne partagez jamais ce token.</strong> Il donne un accès complet à votre compte,
                y compris en dehors de cette application. Si vous le collez quelque part par erreur,
                déconnectez-vous de Discord et reconnectez-vous pour l'invalider.
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <label className="field">
        <span className="label">{configured ? 'Remplacer le token' : 'Token Discord'}</span>
        <input
          type="password"
          className="input"
          placeholder="Collez votre token Discord…"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              verify()
            }
          }}
          autoComplete="off"
          spellCheck={false}
          disabled={busy}
        />
        <span className="hint">
          Le token n'est jamais affiché, jamais stocké sur disque, jamais placé dans une URL. Il est
          effacé à la fermeture de l'onglet.
        </span>
      </label>

      <div className="warn-banner">
        <AlertTriangle size={18} />
        <div>
          <strong>Risque de suspension de compte.</strong> L'utilisation d'un token utilisateur pour
          supprimer des messages va à l'encontre des CGU de Discord. N'utilisez cette fonction que
          pour vos propres messages, en connaissance de cause.
        </div>
      </div>

      {result ? (
        <div className="inline-alert inline-alert-success">
          <CheckCircle2 size={17} />
          <span>
            Token valide : <strong>{result.username}</strong>
            {result.id ? <span className="mono muted"> · {result.id}</span> : null}
          </span>
        </div>
      ) : null}

      {error ? (
        <div className="inline-alert inline-alert-error">
          <AlertTriangle size={17} />
          <span>{error}</span>
        </div>
      ) : null}

      {configured ? (
        <div className="token-footer-actions">
          <span className="hint">Le token actuel est masqué par sécurité.</span>
          <button type="button" className="btn btn-danger-ghost btn-sm" onClick={remove}>
            <Trash2 size={15} />
            Supprimer le token
          </button>
        </div>
      ) : null}
    </Modal>
  )
}
