import { InMemoryTTLStore } from '@/lib/cache/dataCache'

const CLIENT_SWR_PREFIX = 'anaxly_swr_v1_'
const DEFAULT_CLIENT_TTL_MS = 45 * 1000
const DEFAULT_CLIENT_SWR_MS = 5 * 60 * 1000

interface GlobalClientCacheState {
  store: InMemoryTTLStore
  inflight: Map<string, Promise<any>>
  trackedKeys: Set<string>
  focusListenerBound: boolean
}

function getClientCacheState(): GlobalClientCacheState {
  const g = globalThis as typeof globalThis & {
    __anaxlyClientCacheState?: GlobalClientCacheState
  }
  if (!g.__anaxlyClientCacheState) {
    g.__anaxlyClientCacheState = {
      store: new InMemoryTTLStore(DEFAULT_CLIENT_TTL_MS, {
        swrMs: DEFAULT_CLIENT_SWR_MS,
        prefix: CLIENT_SWR_PREFIX,
        persistToSessionStorage: true,
      }),
      inflight: new Map<string, Promise<any>>(),
      trackedKeys: new Set<string>(),
      focusListenerBound: false,
    }
  }
  return g.__anaxlyClientCacheState
}

function discoverKeysByPrefix(prefix: string): string[] {
  const state = getClientCacheState()
  const found = new Set<string>()
  for (const k of state.trackedKeys) {
    if (k.startsWith(prefix)) found.add(k)
  }
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      const fullPrefix = `${CLIENT_SWR_PREFIX}${prefix}`
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const rawKey = window.sessionStorage.key(i)
        if (rawKey && rawKey.startsWith(fullPrefix)) {
          found.add(rawKey.slice(CLIENT_SWR_PREFIX.length))
        }
      }
    } catch {
      // Ignore storage access restrictions
    }
  }
  return Array.from(found)
}

export function peekClientCache<T>(key: string): T | null {
  const state = getClientCacheState()
  state.trackedKeys.add(key)
  return state.store.peekStale<T>(key)?.data ?? null
}

export function writeClientCache<T>(
  key: string,
  data: T,
  ttlMs: number = DEFAULT_CLIENT_TTL_MS,
  swrMs: number = DEFAULT_CLIENT_SWR_MS
): void {
  const state = getClientCacheState()
  state.trackedKeys.add(key)
  state.store.set(key, data, ttlMs, swrMs)
}

export function invalidateClientCache(prefix?: string): void {
  const state = getClientCacheState()
  if (!prefix) {
    state.store.clear()
    state.inflight.clear()
    state.trackedKeys.clear()
    return
  }
  state.store.invalidateByPrefix(prefix)
  for (const k of Array.from(state.inflight.keys())) {
    if (k.startsWith(prefix)) state.inflight.delete(k)
  }
  for (const k of Array.from(state.trackedKeys)) {
    if (k.startsWith(prefix)) state.trackedKeys.delete(k)
  }
}

export async function fetchClientCached<T>(opts: {
  key: string
  url: string
  ttlMs?: number
  swrMs?: number
  force?: boolean
  validate?: (json: any) => boolean
  onFresh?: (fresh: T) => void
}): Promise<T | null> {
  const state = getClientCacheState()
  state.trackedKeys.add(opts.key)

  const ttlMs = opts.ttlMs ?? DEFAULT_CLIENT_TTL_MS
  const swrMs = opts.swrMs ?? DEFAULT_CLIENT_SWR_MS

  const runNetworkFetch = (): Promise<T | null> => {
    const existing = state.inflight.get(opts.key)
    if (existing && !opts.force) {
      return existing as Promise<T | null>
    }

    const reqPromise = fetch(opts.url, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return null
        const json = await res.json().catch(() => null)
        if (!json) return null
        if (opts.validate && !opts.validate(json)) return null
        state.store.set(opts.key, json, ttlMs, swrMs)
        opts.onFresh?.(json as T)
        return json as T
      })
      .catch(() => null)
      .finally(() => {
        if (state.inflight.get(opts.key) === reqPromise) {
          state.inflight.delete(opts.key)
        }
      })

    state.inflight.set(opts.key, reqPromise)
    return reqPromise
  }

  if (!opts.force) {
    const peeked = state.store.peekStale<T>(opts.key)
    if (peeked && peeked.data !== null && peeked.data !== undefined) {
      if (peeked.isStale) {
        void runNetworkFetch()
      }
      return peeked.data
    }
  }

  return runNetworkFetch()
}

export function patchCachedWalletBalance(balance: number): void {
  if (!Number.isFinite(balance)) return
  const safeBalance = Math.max(0, Math.floor(balance))
  const state = getClientCacheState()
  for (const key of discoverKeysByPrefix('wallet:')) {
    const existing = state.store.peekStale<any>(key)?.data
    if (existing && typeof existing === 'object') {
      state.store.set(key, { ...existing, balance: safeBalance })
    }
  }
  for (const key of discoverKeysByPrefix('checkin:')) {
    const existing = state.store.peekStale<any>(key)?.data
    if (existing && typeof existing === 'object') {
      state.store.set(key, { ...existing, tokenBalance: safeBalance })
    }
  }
}

export function patchCachedFocusPoints(focusPoints: number): void {
  if (!Number.isFinite(focusPoints)) return
  const safePoints = Math.max(0, Math.round(focusPoints))
  const state = getClientCacheState()
  for (const key of discoverKeysByPrefix('leaderboard:')) {
    const existing = state.store.peekStale<any>(key)?.data
    if (existing && typeof existing === 'object' && existing.me) {
      const nextRows = Array.isArray(existing.leaderboard)
        ? existing.leaderboard.map((row: any) =>
            row?.isMe ? { ...row, focusPoints: safePoints } : row
          )
        : existing.leaderboard
      state.store.set(key, {
        ...existing,
        me: { ...existing.me, focusPoints: safePoints },
        leaderboard: nextRows,
      })
    }
  }
}

if (typeof window !== 'undefined') {
  const state = getClientCacheState()
  if (!state.focusListenerBound) {
    state.focusListenerBound = true
    window.addEventListener('anaxly:focus-updated', (evt: Event) => {
      const fp = (evt as CustomEvent<{ focusPoints?: number }>).detail?.focusPoints
      if (typeof fp === 'number') {
        patchCachedFocusPoints(fp)
      }
      invalidateClientCache('notif:')
      invalidateClientCache('checkin:')
    })
  }
}
