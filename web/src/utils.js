/** Petits utilitaires d'affichage, sans dépendance externe. */

const dateFmt = new Intl.DateTimeFormat('fr-FR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})

const timeFmt = new Intl.DateTimeFormat('fr-FR', {
  hour: '2-digit',
  minute: '2-digit',
})

const countFmt = new Intl.NumberFormat('fr-FR')

export function cx(...parts) {
  return parts.filter(Boolean).join(' ')
}

export function formatCount(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '0'
  return countFmt.format(Number(value))
}

function toDate(value) {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatDate(value) {
  const date = toDate(value)
  return date ? dateFmt.format(date) : ''
}

export function formatTime(value) {
  const date = toDate(value)
  return date ? timeFmt.format(date) : ''
}

export function formatDateTime(value) {
  const date = toDate(value)
  if (!date) return ''
  return `${dateFmt.format(date)} · ${timeFmt.format(date)}`
}

/** Date compacte pour les listes : heure si aujourd'hui, sinon date. */
export function formatShortDate(value) {
  const date = toDate(value)
  if (!date) return ''
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  if (sameDay) return timeFmt.format(date)
  const sameYear = date.getFullYear() === now.getFullYear()
  return date.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    ...(sameYear ? {} : { year: '2-digit' }),
  })
}

/** Libellé de séparateur de date (Aujourd'hui / Hier / date longue). */
export function formatDayLabel(value) {
  const date = toDate(value)
  if (!date) return ''
  const now = new Date()
  const startOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const diffDays = Math.round((startOf(now) - startOf(date)) / 86_400_000)
  if (diffDays === 0) return "Aujourd'hui"
  if (diffDays === 1) return 'Hier'
  const sameYear = date.getFullYear() === now.getFullYear()
  const label = date.toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(sameYear ? {} : { year: 'numeric' }),
  })
  return label.charAt(0).toUpperCase() + label.slice(1)
}

/** Clé locale stable pour regrouper les messages par jour. */
export function dayKey(value) {
  const date = toDate(value)
  if (!date) return 'unknown'
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`
}

export function formatBytes(bytes) {
  if (bytes === null || bytes === undefined || Number.isNaN(Number(bytes))) return ''
  const value = Number(bytes)
  if (value <= 0) return '0 o'
  const units = ['o', 'Ko', 'Mo', 'Go', 'To']
  const exp = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1)
  const rendered = value / 1024 ** exp
  const decimals = rendered >= 10 || exp === 0 ? 0 : 1
  return `${rendered.toFixed(decimals).replace('.', ',')} ${units[exp]}`
}

export function initials(name) {
  const cleaned = String(name || '').trim()
  if (!cleaned) return '?'
  const words = cleaned.replace(/^#/, '').split(/\s+/).filter(Boolean)
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase()
  return words
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase()
}

export function typeLabel(type) {
  switch (type) {
    case 'dm':
      return 'MP'
    case 'group':
      return 'Groupe'
    case 'server':
      return 'Serveur'
    default:
      return 'Conversation'
  }
}

export function kindLabel(kind) {
  switch (kind) {
    case 'image':
      return 'Image'
    case 'video':
      return 'Vidéo'
    case 'audio':
      return 'Audio'
    case 'file':
      return 'Fichier'
    default:
      return 'Tous'
  }
}

export function hasLabel(has) {
  switch (has) {
    case 'file':
      return 'Avec fichier'
    case 'image':
      return 'Avec image'
    case 'link':
      return 'Avec lien'
    default:
      return 'Tous'
  }
}

export function jobStatusLabel(status) {
  switch (status) {
    case 'running':
      return 'En cours'
    case 'done':
      return 'Terminé'
    case 'error':
      return 'Erreur'
    case 'stopped':
      return 'Arrêté'
    default:
      return 'En attente'
  }
}

/** Comparaison sûre de snowflakes / IDs numériques. */
export function compareIds(a, b) {
  const left = String(a ?? '')
  const right = String(b ?? '')
  try {
    const x = BigInt(left)
    const y = BigInt(right)
    if (x < y) return -1
    if (x > y) return 1
    return 0
  } catch {
    return left.localeCompare(right)
  }
}

/** Déduplique + trie des messages dans l'ordre chronologique. */
export function mergeMessages(...lists) {
  const map = new Map()
  for (const list of lists) {
    for (const message of list || []) {
      if (message && message.id) map.set(message.id, message)
    }
  }
  return [...map.values()].sort((a, b) => {
    const timeA = toDate(a.timestamp)?.getTime() ?? 0
    const timeB = toDate(b.timestamp)?.getTime() ?? 0
    if (timeA !== timeB) return timeA - timeB
    return compareIds(a.id, b.id)
  })
}

export function sortMessagesAsc(items = []) {
  return [...items].sort((a, b) => {
    const timeA = toDate(a.timestamp)?.getTime() ?? 0
    const timeB = toDate(b.timestamp)?.getTime() ?? 0
    if (timeA !== timeB) return timeA - timeB
    return compareIds(a.id, b.id)
  })
}

/** Groupe des messages par jour en conservant l'ordre. */
export function groupByDay(messages = []) {
  const groups = []
  let current = null
  for (const message of messages) {
    const key = dayKey(message.timestamp)
    if (!current || current.key !== key) {
      current = { key, label: formatDayLabel(message.timestamp), messages: [] }
      groups.push(current)
    }
    current.messages.push(message)
  }
  return groups
}

const URL_SPLIT = /(https?:\/\/[^\s<>"']+)/g

/** Découpe un texte en segments, les URLs sont isolées pour être rendues en liens. */
export function splitLinks(text) {
  const raw = String(text || '')
  if (!raw) return []
  return raw.split(URL_SPLIT).filter((part) => part !== '')
}

export function isUrl(part) {
  return /^https?:\/\//.test(part)
}

export function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function shorten(text, max = 90) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim()
  if (raw.length <= max) return raw
  return `${raw.slice(0, max - 1)}…`
}

/** Libellé de conversation (fallback si le backend renvoie un nom vide). */
export function conversationDisplayName(conversation) {
  if (!conversation) return ''
  if (conversation.name) return conversation.name
  if (conversation.participants?.length) {
    return conversation.participants.map((p) => p.name).join(', ')
  }
  return conversation.id
}
