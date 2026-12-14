# Discord GDPR Explorer & Cleaner — raccourcis d'administration
SHELL := /bin/bash
COMPOSE ?= docker compose
DEV_COMPOSE ?= docker compose -f docker-compose.dev.yml
URL ?= http://127.0.0.1:8000
ZIP ?=
ZIP_PATH = $(patsubst ~/%,$(HOME)/%,$(ZIP))
SERVICE ?= undiscord

.DEFAULT_GOAL := help

.PHONY: help up start down restart build rebuild logs ps status health open shell \
        import sample test dev dev-down dev-logs frontend install clean reset-db reset

help: ## Affiche cette aide
	@echo "Discord GDPR Explorer & Cleaner — commandes disponibles :"
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) \
		| sort \
		| awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-14s\033[0m %s\n", $$1, $$2}'
	@echo ""
	@echo "Exemples : make up | make logs | make import ZIP=~/Downloads/package.zip"

up: ## Build et démarre la stack Docker
	$(COMPOSE) up -d --build
	@echo "→ Interface : $(URL)"

start: ## Démarre la stack sans rebuild
	$(COMPOSE) up -d

down: ## Arrête la stack
	$(COMPOSE) down

restart: down up ## Redémarre avec rebuild

build: ## Build l'image Docker
	$(COMPOSE) build

rebuild: ## Rebuild complet sans cache
	$(COMPOSE) build --no-cache

logs: ## Suit les logs du serveur et des jobs
	$(COMPOSE) logs -f

ps: ## État des conteneurs
	$(COMPOSE) ps

health: ## Vérifie que l'API répond
	@curl -fsS $(URL)/api/health && echo

status: health ## Alias de health

open: ## Ouvre l'interface dans le navigateur
	@xdg-open $(URL) >/dev/null 2>&1 || echo "Ouvre $(URL)"

shell: ## Shell dans le conteneur
	$(COMPOSE) exec $(SERVICE) sh

import: start ## Importe un pack : make import ZIP=/chemin/pack.zip
	@test -n "$(ZIP)" || (echo "Usage: make import ZIP=/chemin/vers/pack.zip" && exit 1)
	@test -f "$(ZIP_PATH)" || (echo "Fichier introuvable : $(ZIP_PATH)" && exit 1)
	@curl -fsS -F "file=@$(ZIP_PATH)" $(URL)/api/import | python3 -m json.tool

sample: start ## (Re)génère le pack d'exemple dans data/samples
	$(COMPOSE) exec $(SERVICE) python scripts/make_sample.py

test: start ## Tests de fumée (réimporte le pack d'exemple)
	@echo "⚠  Les tests remplacent l'index courant par le pack d'exemple."
	$(COMPOSE) exec $(SERVICE) python scripts/make_sample.py
	$(COMPOSE) exec $(SERVICE) python scripts/smoke_test.py

dev: ## Backend Docker avec reload (frontend via make frontend)
	$(DEV_COMPOSE) up --build

dev-down: ## Arrête le backend de dev
	$(DEV_COMPOSE) down

dev-logs: ## Logs du backend de dev
	$(DEV_COMPOSE) logs -f

frontend: ## Frontend Vite en local (hot-reload)
	cd web && npm run dev

install: ## Installation locale sans Docker
	./run.sh

clean: ## Arrête et supprime l'image locale (garde les données)
	$(COMPOSE) down --rmi local --remove-orphans

reset-db: ## Supprime l'index SQLite (garde les ZIP téléchargés)
	@read -p "Supprimer data/undiscord.sqlite3* ? [y/N] " ans; \
		[[ "$$ans" == "y" || "$$ans" == "Y" ]] || exit 1
	rm -f data/undiscord.sqlite3 data/undiscord.sqlite3-shm data/undiscord.sqlite3-wal
	@echo "Index supprimé. Réimporte un pack."

reset: ## Supprime tout (conteneur, index, uploads, téléchargements)
	@read -p "Tout supprimer (index, uploads, ZIP générés) ? [y/N] " ans; \
		[[ "$$ans" == "y" || "$$ans" == "Y" ]] || exit 1
	$(COMPOSE) down --rmi local --remove-orphans
	rm -rf data/downloads data/uploads data/samples
	rm -f data/undiscord.sqlite3 data/undiscord.sqlite3-shm data/undiscord.sqlite3-wal
	@echo "Tout est nettoyé."
