# Contrat API — Discord GDPR Explorer & Cleaner

Base URL : same origin. Réponses JSON sauf indication contraire.
Toutes les données restent locales. Le token Discord n'est **jamais** mis dans le corps JSON : il est transmis dans le header `X-Discord-Token` lors de la création d'un job de suppression, conservé en mémoire dans le job, jamais loggé ni persisté.

## Types partagés

```ts
type ConversationType = 'dm' | 'group' | 'server';

interface UserRef {
  id: string;
  name: string;
  avatar?: string | null;     // hash d'avatar du pack, si présent
  avatar_url?: string | null; // URL locale (/api/avatar/...) ou CDN Discord
}

interface Conversation {
  id: string;                 // channel id (snowflake, préfixe "c" du pack conservé)
  type: ConversationType;
  name: string;               // DM: nom du ou des recipients ; serveur: #nom-du-salon
  guild_name: string | null;
  participants: UserRef[];
  avatar_url: string | null;  // avatar représentatif (contact du MP, sinon participants)
  message_count: number;
  attachment_count: number;
  last_message_at: string | null;   // ISO
  last_message_preview: string | null;
  last_message_id: string | null;   // dernier message du pack dans ce salon
  discord_url: string | null;       // /channels/(@me|guild)/channel ; null si serveur quitté sans guild id
  discord_app_url: string | null;   // discord://-/channels/(@me|guild)/channel
  discord_message_url: string | null;     // /channels/(@me|guild)/channel/message (format officiel)
  discord_message_app_url: string | null; // discord://-/channels/(@me|guild)/channel/message
  discord_profile_url: string | null;     // MP/groupe : profil du contact
  discord_profile_app_url: string | null; // discord://-/users/<id>
}

interface Attachment {
  id: string;                 // clé locale stable (hash de url+filename)
  message_id: string;
  channel_id: string;
  url: string;                // CDN Discord (peut expirer)
  filename: string;
  size: number | null;
  content_type: string | null;
  kind: 'image' | 'video' | 'audio' | 'file';
  width?: number | null;
  height?: number | null;
  timestamp: string;          // ISO
  channel_name?: string;
  author_name?: string;
}

interface Message {
  id: string;
  channel_id: string;
  timestamp: string;          // ISO
  content: string;
  author_id: string | null;
  author_name: string;
  author_avatar_url: string | null; // URL locale ou CDN Discord
  is_me: boolean;
  type: number;
  pinned: boolean;
  attachments: Attachment[];
  embeds: any[];
}

interface JobLog { ts: string; level: 'debug'|'info'|'warn'|'error'|'success'; text: string }

interface Job {
  id: string;
  kind: 'download' | 'delete';
  status: 'running' | 'done' | 'error' | 'stopped';
  created_at: string;
  finished_at: string | null;
  progress: { done: number; total: number; failed: number; skipped: number };
  logs: JobLog[];             // max 500 dernières lignes
  result?: { filename?: string; deleted?: number; note?: string };
}
```

## Endpoints

### `GET /api/health`
`{ "ok": true, "version": "1.0.0" }`

### `GET /api/status`
```ts
{
  imported: boolean;
  archive_name: string | null;
  imported_at: string | null;
  stats: { conversations: number; messages: number; attachments: number; users: number };
  account: { id: string; name: string } | null;
}
```

### `POST /api/import`
multipart/form-data, champ `file` = ZIP du pack Discord. Remplace l'index courant.
→ `{ ok: true, stats, archive_name, imported_at }` (même forme que `status` plus `ok`)

### `GET /api/avatar/{user_id}`
Renvoie l'avatar extrait du pack (ex. `Compte/avatar.png` → `data/avatars/<account_id>.png`).
`404` si aucun fichier local n'existe ; le frontend bascule alors sur le CDN Discord ou les initiales.

### `GET /api/conversations`
Query : `type=all|dm|group|server`, `q=`, `sort=recent|count|name|alpha`, `limit` (défaut 100, max 500), `offset`
→ `{ items: Conversation[], total: number }`

### `GET /api/conversations/{channel_id}/messages`
Query : `limit` (défaut 50, max 200), `before` (message id), `after` (message id), `q`
→ `{ items: Message[], has_more: boolean }`
Les messages sont renvoyés du plus récent au plus ancien ; `before` = pagination vers l'arrière.

### `GET /api/search`
Query : `q`, `type`, `channel_id`, `from` (ISO date), `to` (ISO date), `has=all|file|image|link`, `limit`, `offset`
→ `{ items: (Message & { channel_name?: string })[], total: number }`

### `GET /api/attachments`
Query : `channel_id`, `kind=all|image|video|audio|file`, `q`, `from`, `to`, `limit` (défaut 60, max 300), `offset`
→ `{ items: Attachment[], total: number }`

### `POST /api/jobs/download`
```ts
{
  attachment_ids?: string[] | null,  // null = tous selon filtres
  channel_id?: string | null,
  kind?: 'all'|'image'|'video'|'audio'|'file',
  q?: string
}
```
→ `{ job_id: string }`

### `POST /api/jobs/delete`
Header obligatoire : `X-Discord-Token`.
```ts
{
  mode: 'archive' | 'scan',        // archive = IDs du pack ; scan = recherche API type Undiscord
  channel_ids: string[] | null,    // null = toutes les conversations ; utilisé par les 2 modes
  message_ids: string[] | null,    // sélection explicite (mode archive uniquement)
  author_id: string | null,        // null = compte du pack
  filters: {
    q?: string; regex?: string; from?: string; to?: string;
    has?: 'all'|'file'|'image'|'link';
    min_id?: string; max_id?: string;
    include_pinned?: boolean;
  },
  dry_run: boolean,                // true par défaut côté UI
  confirm_phrase?: string,         // doit valoir "DELETE" si dry_run === false
  delete_delay_ms?: number,        // défaut 1000
  search_delay_ms?: number,        // défaut 30000, mode scan
  max_attempts?: number            // défaut 2
}
```
→ `{ job_id: string }`. Refuse avec 400 si token absent ou phrase de confirmation invalide.

### `GET /api/jobs/{job_id}`
→ `Job`

### `POST /api/jobs/{job_id}/stop`
→ `{ ok: true }`

### `GET /api/jobs/{job_id}/file`
Télécharge le ZIP produit par un job `download` ( disposition: attachment ).

### `POST /api/token/check`
Header `X-Discord-Token`. Vérifie le token via `GET https://discord.com/api/v9/users/@me`.
→ `{ ok: true, id, username }` ; erreurs : 401 `{ ok:false, error:"Token invalide" }`.

## Notes UI

- Le bouton de suppression doit être **dry-run par défaut** et afficher un avertissement ToS / risque de ban.
- Le token doit être saisi dans un champ `password`, stocké uniquement dans `sessionStorage`, jamais dans `localStorage`, jamais affiché.
- Les liens CDN peuvent être expirés : prévoir l'affichage des erreurs par fichier dans les logs du job.
- Le pack ne contient que les messages **envoyés par le propriétaire**. Les conversations n'affichent donc que son côté.
- Liens Discord : le format officiel d'un message est
  `/channels/<guild_id>/<channel_id>/<message_id>` (ou `/channels/@me/<channel_id>/<message_id>`
  pour un MP). C'est ce format que Discord copie via « Copier le lien du message » ; il est plus
  fiable qu'un lien de salon seul. Un serveur quitté dont le `guild_id` est absent du pack ne peut
  pas être résolu : l'API renvoie alors `null` au lieu d'un lien `@me` invalide.
- Les liens ne fonctionnent que si le navigateur/application Discord est connecté au **même compte**
  que celui du pack et si ce compte a encore accès au salon.
