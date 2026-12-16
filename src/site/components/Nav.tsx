'use client'

import { Link } from '@/site/router'
import { CtaPair } from './Buttons'

export default function Nav({ onReserve }: { onReserve: () => void }) {
  return (
    <header className="nav">
      <Link to="/" className="wordmark" aria-label="Anaxly home">Anaxly</Link>
      <div className="nav-right">
        <CtaPair onReserve={onReserve} />
      </div>
    </header>
  )
}
