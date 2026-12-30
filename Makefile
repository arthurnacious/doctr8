.PHONY: check backend-check frontend-check

check: backend-check frontend-check

backend-check:
	cd backend && cargo fmt --check
	cd backend && cargo clippy --all-targets --all-features -- -D warnings
	cd backend && cargo test

frontend-check:
	cd frontend && npm run check
	cd frontend && npm run build
