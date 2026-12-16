'use client'

// Small react-router-dom compatible layer over Next.js navigation, so the marketing pages
// ported from the old Vite site keep their original code.
import NextLink from 'next/link'
import { useRouter, useSearchParams as useNextSearchParams, usePathname } from 'next/navigation'
import { useCallback, type AnchorHTMLAttributes, type ReactNode } from 'react'

type LinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
  to: string
  replace?: boolean
  children?: ReactNode
}

export function Link({ to, replace, ...rest }: LinkProps) {
  return <NextLink href={to} replace={replace} {...rest} />
}

export function useNavigate() {
  const router = useRouter()
  return useCallback(
    (to: string | number, opts?: { replace?: boolean }) => {
      if (typeof to === 'number') {
        if (to < 0) router.back()
        else router.forward()
        return
      }
      if (opts?.replace) router.replace(to)
      else router.push(to)
    },
    [router],
  )
}

export function useSearchParams(): [URLSearchParams, (next: URLSearchParams | Record<string, string>) => void] {
  const params = useNextSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const set = useCallback(
    (next: URLSearchParams | Record<string, string>) => {
      const qs = new URLSearchParams(next as Record<string, string>).toString()
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false })
    },
    [router, pathname],
  )
  return [new URLSearchParams(params?.toString() ?? ''), set]
}

export function useLocation() {
  const pathname = usePathname()
  const params = useNextSearchParams()
  const search = params?.toString() ? `?${params.toString()}` : ''
  return { pathname, search, hash: typeof window !== 'undefined' ? window.location.hash : '' }
}
