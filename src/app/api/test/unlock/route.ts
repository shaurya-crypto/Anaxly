import { NextResponse } from 'next/server'
import { createClient } from '@/utils/supabase/server'
import { signTestUnlockToken, TEST_UNLOCK_COOKIE } from '@/lib/testUnlock'

export const dynamic = 'force-dynamic'

export async function POST() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const res = NextResponse.json({ unlocked: true, userId: user.id })
  res.cookies.set(TEST_UNLOCK_COOKIE, signTestUnlockToken(user.id), {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 7, // 7 days
  })
  return res
}

export async function DELETE() {
  const res = NextResponse.json({ unlocked: false })
  res.cookies.delete(TEST_UNLOCK_COOKIE)
  return res
}
