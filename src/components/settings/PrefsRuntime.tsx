'use client'

import { useEffect } from 'react'
import {
  LAST_STUDY_DAY_KEY,
  PREFS_CHANGE_EVENT,
  applyAppearance,
  localDayKey,
  readLocalPrefs,
  type LocalPrefs,
} from '@/lib/localPrefs'

const FIRED_KEY = 'anaxly_notif_fired'
const STREAK_ALERT_TIME = '20:00'
const WEEKLY_REPORT_TIME = '18:00' // Sundays

function minutesOf(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

function firedToday(kind: string) {
  try {
    return JSON.parse(localStorage.getItem(FIRED_KEY) || '{}')[kind] === localDayKey()
  } catch {
    return false
  }
}

function markFired(kind: string) {
  try {
    const all = JSON.parse(localStorage.getItem(FIRED_KEY) || '{}')
    all[kind] = localDayKey()
    localStorage.setItem(FIRED_KEY, JSON.stringify(all))
  } catch {}
}

function userPath(sub: string) {
  const m = window.location.pathname.match(/^\/dashboard\/([^/]+)/)
  return m ? `/dashboard/${m[1]}/${sub}` : '/dashboard'
}

function notify(kind: string, title: string, body: string, href: string) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return
  markFired(kind)
  try {
    const n = new Notification(title, { body, tag: `anaxly-${kind}`, icon: '/favicon.ico' })
    n.onclick = () => {
      window.focus()
      window.location.href = href
      n.close()
    }
  } catch {}
}

/** Checks once a minute while the app is open and fires any due reminder once per day. */
function checkReminders(p: LocalPrefs) {
  const now = new Date()
  const mins = now.getHours() * 60 + now.getMinutes()

  if (p.reminders && mins >= minutesOf(p.reminderTime) && !firedToday('daily')) {
    notify('daily', 'Time to study', 'Your daily class is waiting. Pick up where you left off.', userPath('schedule'))
  }

  if (p.streakAlerts && mins >= minutesOf(STREAK_ALERT_TIME) && !firedToday('streak')) {
    let studied = false
    try {
      studied = localStorage.getItem(LAST_STUDY_DAY_KEY) === localDayKey()
    } catch {}
    if (!studied) notify('streak', "Don't lose your streak", 'A short class today keeps your streak going.', userPath('schedule'))
  }

  if (p.weeklyReport && now.getDay() === 0 && mins >= minutesOf(WEEKLY_REPORT_TIME) && !firedToday('weekly')) {
    notify('weekly', 'Your weekly progress', 'See chapters done, minutes studied and concepts to revise.', userPath('progress'))
  }
}

/** Applies device preferences app-wide: appearance on every page, and browser reminders. */
export function PrefsRuntime() {
  useEffect(() => {
    let prefs = readLocalPrefs()
    applyAppearance(prefs)
    checkReminders(prefs)

    const onChange = (e: Event) => {
      prefs = (e as CustomEvent<LocalPrefs>).detail || readLocalPrefs()
      applyAppearance(prefs)
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === 'anaxly_prefs') {
        prefs = readLocalPrefs()
        applyAppearance(prefs)
      }
    }
    window.addEventListener(PREFS_CHANGE_EVENT, onChange)
    window.addEventListener('storage', onStorage)
    const timer = window.setInterval(() => checkReminders(prefs), 60_000)
    return () => {
      window.removeEventListener(PREFS_CHANGE_EVENT, onChange)
      window.removeEventListener('storage', onStorage)
      window.clearInterval(timer)
    }
  }, [])
  return null
}
