export const TEST_UNLOCK_COOKIE = 'ai_tutor_test_unlock'

export function signTestUnlockToken(_userId: string): string {
  return ''
}

export function verifyTestUnlockToken(_token: string | undefined, _userId: string): boolean {
  return false
}

// Test unlock bypass is permanently disabled across all environments.
export async function hasValidTestUnlockCookie(_userId: string): Promise<boolean> {
  return false
}
