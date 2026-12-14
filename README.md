# Discord GDPR Explorer & Cleaner

Un « client Discord » **en lecture seule** construit à partir du pack de données Discord (GDPR) : navigation dans toutes les conversations, recherche, galerie de pièces jointes, téléchargement en masse, et suppression en masse de **tes propres** messages.

Tout tourne en local. Aucune donnée n'est envoyée à un tiers (sauf, évidemment, les requêtes que tu déclenches vers le CDN Discord pour les médias et vers l'API Discord pour la suppression).

## ⚠️ À lire avant de supprimer quoi que ce soit

- Le pack Discord contient **uniquement les messages que tu as envoyés**. Les conversations affichées ne contiennent donc que ton côté de l'échange.
- Les liens CDN présents dans le pack **peuvent avoir expiré**. Le téléchargement en masse journalise les échecs par fichier au lieu de planter.
- Les avatars du pack sont affichés quand ils sont présents : fichier `Compte/avatar.png` extrait localement, sinon hash d'avatar via le CDN Discord, sinon initiales colorées.
- Les MP et groupes proposent un bouton « Voir le profil du contact » (`discord.com/users/<id>`) pour reprendre la discussion depuis Discord. Les liens directs vers un salon ont été retirés : ils restaient bloqués sur un écran de chargement dès que le compte n'avait plus accès à la conversation ou que l'ID de guilde manquait dans le pack.
- La suppression via un token utilisateur est une **automatisation de compte (self-bot)** : c'est **contraire aux CGU Discord** et peut entraîner la **suspension du compte**. À utiliser à tes risques, sur ton propre compte uniquement.
- Le mode `archive` supprime par IDs exacts issus du pack : pas de re-scan, pas de dérive d'offset, et un dry-run par défaut. Le mode `scan` reproduit l'approche d'Undiscord (recherche API paginée) pour les messages pas/plus présents dans le pack.
- Le token est demandé dans un champ `password`, stocké dans `sessionStorage` côté navigateur, gardé en mémoire côté serveur, **jamais écrit dans un fichier ni dans les logs** (les logs le remplacent par `[REDACTED]`).

## Installation (Docker — recommandé)

Plus rien à installer sur la machine à part Docker et Docker Compose. L'image est en deux étapes : Node build le frontend, Python sert l'API + le SPA.

```bash
docker compose up -d --build
```

Ouvre ensuite <http://127.0.0.1:8000>.

### Avec le Makefile (raccourci)

```bash
make            # affiche toutes les commandes
make up         # build + démarrage
make logs       # suivre les logs du serveur et des jobs
make ps         # état des conteneurs
make health     # vérifier l'API
make down       # arrêt
make import ZIP=~/Downloads/package.zip   # importer un pack
make test       # tests de fumée (réimporte le pack d'exemple)
make reset-db   # vider l'index SQLite
```

Le port est lié à `127.0.0.1` uniquement : l'API peut recevoir ton token Discord, donc elle ne doit pas être exposée sur le réseau local. Le dossier `./data` est monté dans le conteneur : ton index SQLite, les uploads temporaires et les ZIP téléchargés survivent aux redémarrages.

### Développement avec Docker

Backend dans Docker avec rechargement automatique, frontend sur la machine (hot-reload Vite) :

```bash
# terminal 1
docker compose -f docker-compose.dev.yml up --build

# terminal 2
cd web && npm install && npm run dev
```

Vite proxyifie `/api` vers `http://localhost:8000` ; l'UI est alors sur <http://localhost:5173>.

## Installation (sans Docker)

```bash
./run.sh
```

Le script crée le `.venv`, installe les dépendances Python, `npm install` + build du frontend, puis lance le serveur sur <http://127.0.0.1:8000>.

Pour le développement sans Docker :

```bash
# terminal 1
.venv/bin/uvicorn backend.app.main:app --reload --port 8000
# terminal 2
cd web && npm install && npm run dev
```

## Utilisation

1. Demande ton pack dans **Paramètres utilisateur → Données et confidentialité → Demander mes données** (format ZIP, lien valable 30 jours).
2. Dépose le ZIP dans l'interface d'import (drag & drop). L'index est construit dans `data/undiscord.sqlite3` ; rien n'est extrait en clair sur le disque.
3. Navigue : liste des conversations (MP / groupes / serveurs), messages, recherche globale, galerie d'attachments.
4. Pour télécharger : sélectionne des médias dans la galerie (ou un salon entier) puis « Télécharger ». Un job produit un ZIP téléchargeable depuis le panneau Jobs.
5. Pour supprimer : ouvre le panneau Suppression, choisis le mode, les filtres, **lance d'abord un aperçu (dry-run)**, vérifie les logs, puis — si tu assumes — décoche le dry-run et tape `DELETE`.

## Architecture

```
backend/app/
  config.py    chemins et constantes
  store.py     schéma SQLite + toutes les requêtes de lecture
  parser.py    lecture du ZIP (tolérant aux variantes de structure) → SQLite
  jobs.py      moteur de téléchargement + moteur de suppression (archive / scan)
  main.py      routes FastAPI + SPA
web/           Vite + React (thème sombre, inspiration GitLab)
data/          index SQLite, uploads temporaires, ZIP générés
scripts/       générateur de pack fictif + tests de fumée
docs/API.md    contrat API exact
```

Le contrat API est documenté dans [`docs/API.md`](docs/API.md).

## Tests

Avec Docker :

```bash
make test
```

Sans Docker :

```bash
.venv/bin/python scripts/make_sample.py   # pack fictif dans data/samples/
.venv/bin/python scripts/smoke_test.py    # import + endpoints + dry-run
```

Le script de fumée vérifie l'import, le comptage, la recherche, la galerie, le garde-fou de confirmation et le dry-run de suppression. Attention : il remplace l'index courant par le pack d'exemple.

## Limites connues / pistes

- La recherche texte utilise `LIKE` : précise et unicode-friendly, mais plus lente qu'un index FTS sur de très gros exports.
- Le mode `scan` s'appuie sur l'endpoint de recherche interne de Discord, qui peut changer sans préavis (Undiscord rencontre le même problème).
- Pas encore de reconnaissance des messages supprimés côté serveur dans l'index : un dry-run peut lister des messages déjà partis (la suppression renverra alors 404 et sera comptée comme « ignoré »).
- Pas encore de téléchargement incrémental/reprise sur coupure réseau.

---

## English

Discord GDPR Explorer & Cleaner is a local tool to browse, search, export and clean up your own Discord messages from an exported data package (ZIP).

- Runs locally only, bound to `127.0.0.1`.
- Docker + Makefile workflow.
- Deletion defaults to dry-run and requires explicit confirmation.
- Token is kept in `sessionStorage` only, never persisted or logged.

See `docs/API.md` for the API contract.
