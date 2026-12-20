import { beforeEach, describe, expect, it } from 'vitest'

import { authResponse } from '#/test/fixtures'
import { setSession, toSignedIn } from '../auth/session'
import {
  __resetShortcutsForTests,
  listActiveShortcuts,
  registerShortcut,
  setActiveScreen,
} from './registry'

function def(over: Partial<Parameters<typeof registerShortcut>[0]> = {}) {
  return {
    id: 'test.one',
    keys: 'k',
    label: 'Test',
    group: 'Test',
    scope: 'global' as const,
    run: () => {},
    ...over,
  }
}

beforeEach(() => {
  __resetShortcutsForTests()
  setSession({ status: 'signed_out' })
})

describe('registerShortcut / listActiveShortcuts', () => {
  it('lists a registered global shortcut', () => {
    registerShortcut(def())
    expect(listActiveShortcuts(false).map((s) => s.id)).toEqual(['test.one'])
  })

  it('removes a shortcut when its unregister function is called', () => {
    const unregister = registerShortcut(def())
    unregister()
    expect(listActiveShortcuts(false)).toHaveLength(0)
  })

  it('replaces a shortcut re-registered under the same id', () => {
    registerShortcut(def({ keys: 'k' }))
    registerShortcut(def({ keys: 'j' }))
    const all = listActiveShortcuts(false)
    expect(all).toHaveLength(1)
    expect(all[0].keys).toBe('j')
  })

  it('only lists a screen-scoped shortcut while that screen is active', () => {
    registerShortcut(def({ id: 'screen.one', scope: { screen: 'patients' } }))
    expect(listActiveShortcuts(false)).toHaveLength(0)

    setActiveScreen('patients')
    expect(listActiveShortcuts(false).map((s) => s.id)).toEqual([
      'screen.one',
    ])

    setActiveScreen('billing')
    expect(listActiveShortcuts(false)).toHaveLength(0)

    setActiveScreen(null)
  })

  it("puts a screen's own binding ahead of a same-keyed global one", () => {
    registerShortcut(def({ id: 'global.k', keys: 'k', scope: 'global' }))
    registerShortcut(
      def({ id: 'screen.k', keys: 'k', scope: { screen: 'patients' } }),
    )
    setActiveScreen('patients')
    expect(listActiveShortcuts(false).map((s) => s.id)).toEqual([
      'screen.k',
      'global.k',
    ])
    setActiveScreen(null)
  })

  it('hides a shortcut the signed-in user lacks the permission for', () => {
    registerShortcut(def({ permission: 'billing.manage' }))
    setSession(
      toSignedIn(authResponse({ permissions: ['patients.view'] })),
    )
    expect(listActiveShortcuts(false)).toHaveLength(0)

    setSession(
      toSignedIn(
        authResponse({ permissions: ['patients.view', 'billing.manage'] }),
      ),
    )
    expect(listActiveShortcuts(false)).toHaveLength(1)
  })

  it('keeps a shortcut with no permission requirement visible to anyone', () => {
    registerShortcut(def())
    setSession({ status: 'signed_out' })
    expect(listActiveShortcuts(false)).toHaveLength(1)
  })

  it('hides a power-mode-only shortcut until power mode is on', () => {
    registerShortcut(def({ powerModeOnly: true }))
    expect(listActiveShortcuts(false)).toHaveLength(0)
    expect(listActiveShortcuts(true)).toHaveLength(1)
  })

  it('combines permission and power-mode gating', () => {
    registerShortcut(
      def({ permission: 'billing.manage', powerModeOnly: true }),
    )
    setSession(
      toSignedIn(authResponse({ permissions: ['billing.manage'] })),
    )
    expect(listActiveShortcuts(false)).toHaveLength(0)
    expect(listActiveShortcuts(true)).toHaveLength(1)
  })
})
