.PHONY: dev dev-backend dev-frontend test build-local build-linux build-linux-arm64 deploy verify-prod clean

GO_LDFLAGS := -s -w
SITE_URL := https://tekaopu.duckdns.org

dev:
	@echo "Starting Go backend (:8080) and Vite frontend (:5173)..."
	@trap 'kill 0' INT TERM EXIT; \
	(cd backend && DATA_DIR=../data CONTENT_DIR=../content go run ./cmd/server) & \
	(cd frontend && npm run dev) & \
	wait

dev-backend:
	cd backend && DATA_DIR=../data CONTENT_DIR=../content go run ./cmd/server

dev-frontend:
	cd frontend && npm run dev

test:
	cd backend && go vet ./... && go test -v ./...
	cd frontend && npx tsc --noEmit && node --test tests/*.test.mjs

build-local:
	cd frontend && npm run build
	cd backend && CGO_ENABLED=0 go build -ldflags="$(GO_LDFLAGS)" -o observatory-server ./cmd/server

# Cross-compile on macOS/Linux for 2vCPU/2GB Linux x86_64 servers (Zero-CGO, ~3s)
build-linux:
	@rm -rf release && mkdir -p release/frontend release/deploy
	cd frontend && npm run build
	cp -R frontend/dist/* release/frontend/
	cd backend && CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -ldflags="$(GO_LDFLAGS)" -o ../release/observatory-server ./cmd/server
	cp -R content release/content
	cp deploy/nginx.conf deploy/observatory.service deploy/setup-server.sh release/deploy/
	chmod +x release/deploy/setup-server.sh
	@echo ""
	@echo "✅ Linux x86_64 release bundle ready in ./release/"
	@file release/observatory-server
	@du -sh release/observatory-server release/frontend

build-linux-arm64:
	@rm -rf release && mkdir -p release/frontend release/deploy
	cd frontend && npm run build
	cp -R frontend/dist/* release/frontend/
	cd backend && CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -ldflags="$(GO_LDFLAGS)" -o ../release/observatory-server ./cmd/server
	cp -R content release/content
	cp deploy/nginx.conf deploy/observatory.service deploy/setup-server.sh release/deploy/
	chmod +x release/deploy/setup-server.sh
	@echo "✅ Linux arm64 release bundle ready in ./release/"
	@file release/observatory-server

# One-command full release: test -> cross-compile -> git push -> zero-compile server update -> live HTTPS verify
# Usage: make deploy MSG="your commit message"
deploy:
	@chmod +x deploy/release.sh
	@./deploy/release.sh "$(MSG)"

verify-prod:
	@echo "Checking $(SITE_URL)..."
	@curl -sS -o /dev/null -w "HTTPS /           http=%{http_version} status=%{http_code} total=%{time_total}s\n" "$(SITE_URL)/"
	@curl -sS --compressed "$(SITE_URL)/api/health" && echo ""
	@curl -sS --compressed "$(SITE_URL)/api/bootstrap" | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8')); console.log('BOOTSTRAP OK:', d.site.brand, '| funds:', d.summary.purchasableCount + '/' + d.summary.totalFunds, '| notes:', d.notes.length, '| projects:', d.projects.length);"

clean:
	rm -rf release frontend/dist backend/observatory-server
