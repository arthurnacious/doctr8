import { defineConfig } from 'vite'
import { devtools } from '@tanstack/devtools-vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/** The Rust/Axum API. Override with DOCTR8_API_URL. */
const apiTarget = process.env.DOCTR8_API_URL ?? 'http://127.0.0.1:3000'

const apiProxy = {
  '/api': {
    target: apiTarget,
    changeOrigin: true,
    ws: true,
    rewrite: (path: string) => path.replace(/^\/api/, ''),
    cookiePathRewrite: { '/auth': '/api/auth' },
  },
}

// Response headers every page gets, in both `vite dev` and the `vite
// preview` process that serves this in production (see Dockerfile). The
// API serves no HTML at all, so it sets its own, stricter, default-src
// 'none' CSP (backend/src/common/security_headers.rs) — this one has to
// allow this origin's own scripts/styles/fonts/images and the proxied API
// (same origin, so 'self' already covers it for both fetch and the
// WebSocket upgrade).
const securityHeaders: Record<string, string> = {
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  // script-src needs 'unsafe-inline': every SSR page ships several bare
  // <script> tags with per-request hydration/streaming payloads (confirmed
  // by curling a built `vite preview` page and grepping its <script> tags).
  // Their content differs per request, so neither a nonce (TanStack Start's
  // SSR renderer doesn't expose a hook to stamp one onto its own inline
  // scripts) nor a static hash works without forking the framework's
  // rendering. Real risk reduction still comes from the rest of this
  // policy — no cross-origin script/object loading, no framing, no
  // foreign form targets — recommendation in docs/SECURITY-REVIEW.md is to
  // revisit this once/if TanStack Start adds nonce support.
  'Content-Security-Policy':
    "default-src 'self'; script-src 'self' 'unsafe-inline'; " +
    "style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; " +
    "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
}

/**
 * Vite's own `server.headers`/`preview.headers` only reach requests Vite's
 * middleware chain itself answers (static assets, its dev transform). The
 * TanStack Start plugin's SSR handler fully owns the response for every
 * page route and never reaches Vite's header step — confirmed by curling a
 * built `vite preview`: a static asset got every header below, a page
 * route (`/sign-in`) got none of them. Setting them here instead, in a
 * plugin ordered *before* `tanstackStart()`, works because Node only
 * flushes headers at the first `write`/`end` — a middleware earlier in the
 * chain can call `next()` after queuing headers, and they still ride along
 * on whatever the SSR handler eventually sends. Verified the same way:
 * `/sign-in` carries every header below once this plugin runs first.
 */
function securityHeadersPlugin() {
  return {
    name: 'doctr8-security-headers',
    configureServer(server: { middlewares: { use: (fn: unknown) => void } }) {
      server.middlewares.use(
        (
          _req: unknown,
          res: NodeJS.WritableStream & {
            setHeader: (k: string, v: string) => void
          },
          next: () => void,
        ) => {
          for (const [k, v] of Object.entries(securityHeaders))
            res.setHeader(k, v)
          next()
        },
      )
    },
    configurePreviewServer(server: {
      middlewares: { use: (fn: unknown) => void }
    }) {
      server.middlewares.use(
        (
          _req: unknown,
          res: NodeJS.WritableStream & {
            setHeader: (k: string, v: string) => void
          },
          next: () => void,
        ) => {
          for (const [k, v] of Object.entries(securityHeaders))
            res.setHeader(k, v)
          next()
        },
      )
    },
  }
}

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    securityHeadersPlugin(),
    devtools(),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
  server: {
    // The browser only ever talks to this origin. /api/* is forwarded to the
    // API with the prefix removed, so the refresh-token cookie is first-party
    // and the API needs no CORS. The API scopes that cookie to Path=/auth;
    // rewrite it to /api/auth so the browser sends it back through the proxy.
    proxy: apiProxy,
  },
  preview: {
    proxy: apiProxy,
  },
})

export default config
