# Of the running demo: compose has read it from the environment or from .env.
port = $$(docker compose port web 8082 | cut -d: -f2)

.PHONY: up down reset logs psql test test-backend test-frontend test-e2e record

up:            ## build and start everything
	docker compose up -d --build --wait
	@echo "Open http://localhost:$(port)"

down:
	docker compose down

reset:         ## stop and forget the data
	docker compose --profile test down -v

logs:
	docker compose logs -f --tail=50

psql:
	docker compose exec postgres psql -U app -d clinic

test: test-backend test-frontend test-e2e

test-backend:  ## on a database of its own
	docker compose run --rm --build backend-test

test-frontend:
	cd frontend && npm ci && npm run typecheck && npm test

test-e2e: up   ## in a browser, against the running demo
	cd e2e && npm ci && npx playwright install chromium && PORT=$(port) npm test

record: up     ## the picture in docs/; needs ffmpeg
	cd e2e && npm ci && npx playwright install chromium && PORT=$(port) node record.js
