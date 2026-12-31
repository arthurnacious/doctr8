import { expect, test } from '@playwright/test'

/**
 * Stage 2 of the security review added a hardening-headers layer to both
 * the API (backend/src/common/security_headers.rs) and the frontend
 * (vite.config.ts's securityHeadersPlugin) after finding neither set any.
 * These checks are against the real running servers, not a unit test of
 * the header-setting code in isolation, because the actual risk found was
 * that TanStack Start's SSR handler bypasses Vite's own `headers` option
 * for page routes — a unit test of the plugin alone wouldn't have caught
 * that; only hitting a real page route does.
 */
test.describe('security headers', () => {
  test('a real page route carries the hardening headers, not just static assets', async ({
    page,
  }) => {
    const response = await page.goto('/sign-in')
    const headers = response!.headers()
    expect(headers['strict-transport-security']).toContain('max-age=')
    expect(headers['content-security-policy']).toContain("default-src 'self'")
    expect(headers['x-frame-options']).toBe('DENY')
    expect(headers['x-content-type-options']).toBe('nosniff')
    expect(headers['referrer-policy']).toBe('no-referrer')
  })

  test('the API sets its own, stricter headers', async ({ request }) => {
    const apiUrl = process.env.E2E_API_URL
    test.skip(!apiUrl, 'E2E_API_URL not set')
    const response = await request.get(`${apiUrl}/health`)
    const headers = response.headers()
    expect(headers['strict-transport-security']).toContain('max-age=')
    expect(headers['content-security-policy']).toContain("default-src 'none'")
    expect(headers['x-frame-options']).toBe('DENY')
    expect(headers['x-content-type-options']).toBe('nosniff')
  })
})
