.PHONY: dev dev-backend dev-frontend test build-local build-linux build-linux-arm64 clean

GO_LDFLAGS := -s -w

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
	cd frontend && npx tsc --noEmit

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

clean:
	rm -rf release frontend/dist backend/observatory-server
