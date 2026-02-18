APP_NAME := ezsign-generator
PORT ?= 8080

.PHONY: help deps dev-web build-web build-go build run clean

help:
	@echo "Usage: make <target>"
	@echo ""
	@echo "Targets:"
	@echo "  deps       Install Node.js dependencies"
	@echo "  dev-web    Start Vite dev server"
	@echo "  build-web  Build frontend assets (dist/)"
	@echo "  build-go   Build Go binary with embedded dist"
	@echo "  build      Build frontend + Go binary"
	@echo "  run        Run Go server (PORT=xxxx)"
	@echo "  clean      Remove built binary"

deps:
	npm install

dev-web:
	npm run dev

build-web:
	npm run build

build-go:
	go build -o $(APP_NAME) .

build: build-web build-go

run:
	go run . -port $(PORT)

clean:
	rm -f $(APP_NAME)
