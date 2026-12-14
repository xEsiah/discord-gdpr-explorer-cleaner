/**
 * Wrapper fetch pour l'API Discord GDPR Explorer & Cleaner.
 * Toutes les requêtes passent par des URL relatives `/api/...` (proxy Vite en dev).
 *
 * Le token Discord vit UNIQUEMENT dans sessionStorage : jamais localStorage,
 * jamais dans une URL, jamais dans le corps JSON (header X-Discord-Token).
 */

const TOKEN_KEY = 'discord_token'

export class ApiError extends Error {
  constructor(message, status = 0, body = null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.body = body
  }
}

export function getToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || ''
  } catch {
    return ''
  }
}

export function hasToken() {
  return Boolean(getToken())
}

export function setSessionToken(token) {
  try {
    sessionStorage.setItem(TOKEN_KEY, token)
  } catch {
    /* sessionStorage indisponible : on ignore silencieusement */
  }
}

export function clearSessionToken() {
  try {
    sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    /* ignore */
  }
}

/** Construit une query string en ignorant les valeurs vides. */
export function qs(params = {}) {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '' || value === false) continue
    if (Array.isArray(value)) {
      value.forEach((item) => search.append(key, item))
    } else {
      search.set(key, String(value))
    }
  }
  const query = search.toString()
  return query ? `?${query}` : ''
}

function normalizeApiPath(path) {
  if (!path) return '/api'
  if (path.startsWith('/api/')) return path
  return `/api${path.startsWith('/') ? path : `/${path}`}`
}

function extractErrorMessage(data, status) {
  if (data && typeof data === 'object') {
    if (typeof data.error === 'string' && data.error) return data.error
    if (typeof data.message === 'string' && data.message) return data.message
    if (typeof data.detail === 'string' && data.detail) return data.detail
    if (Array.isArray(data.detail)) {
      const parts = data.detail
        .map((entry) => {
          if (typeof entry === 'string') return entry
          if (entry && typeof entry === 'object') {
            const loc = Array.isArray(entry.loc) ? entry.loc.filter((p) => p !== 'body').join('.') : ''
            return [loc, entry.msg].filter(Boolean).join(': ')
          }
          return ''
        })
        .filter(Boolean)
      if (parts.length) return parts.join(' · ')
    }
  }
  return `Erreur HTTP ${status}`
}

function parseBody(text, contentType) {
  if (!text) return null
  if (contentType.includes('json') || /^[\[{]/.test(text.trim())) {
    try {
      return JSON.parse(text)
    } catch {
      /* réponse non-JSON */
    }
  }
  return { error: text }
}

/**
 * Appel API générique.
 * @param {string} path `/status`, `/jobs/download`, ...
 * @param {object} [opts]
 * @param {string} [opts.method]
 * @param {any} [opts.body] objet JSON ou FormData
 * @param {string} [opts.token] token Discord -> header X-Discord-Token
 * @param {AbortSignal} [opts.signal]
 */
export async function api(path, opts = {}) {
  const { method = 'GET', body, token, signal, headers: extraHeaders } = opts
  const headers = { Accept: 'application/json', ...(extraHeaders || {}) }
  let payload

  if (body instanceof FormData) {
    payload = body
  } else if (body !== undefined && body !== null) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }

  if (token) headers['X-Discord-Token'] = token

  let response
  try {
    response = await fetch(normalizeApiPath(path), {
      method,
      headers,
      body: payload,
      signal,
    })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw new ApiError(
      'Backend injoignable. Vérifiez que le serveur est lancé sur http://localhost:8000.',
      0,
      null,
    )
  }

  const text = await response.text()
  const data = parseBody(text, response.headers.get('content-type') || '')

  if (!response.ok) {
    throw new ApiError(extractErrorMessage(data, response.status), response.status, data)
  }

  return data
}

export function apiPost(path, body, opts = {}) {
  return api(path, { ...opts, method: 'POST', body })
}

/** Helper dédié aux actions de suppression (token en header). */
export function apiDelete(path, body, token, opts = {}) {
  return api(path, { ...opts, method: 'POST', body, token })
}

/**
 * Upload du pack ZIP avec progression réelle (XHR).
 * @returns {Promise<object>} réponse de POST /api/import
 */
export function uploadArchive(file, { onProgress, signal } = {}) {
  return new Promise((resolve, reject) => {
    const form = new FormData()
    form.append('file', file)

    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/import')
    xhr.setRequestHeader('Accept', 'application/json')
    xhr.responseType = 'text'

    const abortHandler = () => {
      xhr.abort()
    }

    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', abortHandler)
    }

    if (signal) {
      if (signal.aborted) {
        reject(new DOMException('Upload annulé', 'AbortError'))
        return
      }
      signal.addEventListener('abort', abortHandler, { once: true })
    }

    xhr.upload.onprogress = (event) => {
      if (!onProgress) return
      if (event.lengthComputable && event.total > 0) {
        onProgress({ loaded: event.loaded, total: event.total, percent: (event.loaded / event.total) * 100 })
      } else {
        onProgress({ loaded: event.loaded, total: null, percent: null })
      }
    }

    xhr.onload = () => {
      cleanup()
      let data = null
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null
      } catch {
        data = { error: xhr.responseText }
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data)
      } else {
        reject(new ApiError(extractErrorMessage(data, xhr.status), xhr.status, data))
      }
    }

    xhr.onerror = () => {
      cleanup()
      reject(
        new ApiError(
          'Backend injoignable. Vérifiez que le serveur est lancé sur http://localhost:8000.',
          0,
          null,
        ),
      )
    }

    xhr.onabort = () => {
      cleanup()
      reject(new DOMException('Upload annulé', 'AbortError'))
    }

    xhr.send(form)
  })
}

/* ------------------------------------------------------------------ */
/* Helpers d'endpoints (fines enveloppes autour de `api`)              */
/* ------------------------------------------------------------------ */

export const getHealth = () => api('/health')
export const getStatus = () => api('/status')

export const getConversations = (params, opts) => api(`/conversations${qs(params)}`, opts)

export const getMessages = (channelId, params, opts) =>
  api(`/conversations/${encodeURIComponent(channelId)}/messages${qs(params)}`, opts)

export const searchMessages = (params, opts) => api(`/search${qs(params)}`, opts)

export const getAttachments = (params, opts) => api(`/attachments${qs(params)}`, opts)

export const checkToken = (token) => api('/token/check', { method: 'POST', token })

export const getJob = (jobId, opts) => api(`/jobs/${encodeURIComponent(jobId)}`, opts)

export const jobFileUrl = (jobId) => `/api/jobs/${encodeURIComponent(jobId)}/file`
