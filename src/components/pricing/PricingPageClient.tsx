'use client'

import React, { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { Check, ArrowRight, HelpCircle, Star, Users, Tv, Clock, CheckCircle2, Loader2 } from 'lucide-react'
import { toAppUrl } from '@/lib/appUrls'
import { loadRazorpayScript } from '@/lib/tokens/razorpayClient'
import {
  HairlineHeroIllustration,
  HairlineFreeCrest,
  HairlineScholarCrest,
  HairlineTopperCrest,
  HairlineMasteryCrest,
} from './HairlinePricingIllustration'

type PlanId = 'free' | 'scholar' | 'topper' | 'mastery'
type CrashPlanId = 'crash9' | 'crash10' | 'crash11' | 'crash12'

const CRASH_COURSES: { id: CrashPlanId; cls: number; name: string; price: number }[] = [
  { id: 'crash9', cls: 9, name: 'Crash Course (Class 9)', price: 4499 },
  { id: 'crash10', cls: 10, name: 'Crash Course (Class 10)', price: 4999 },
  { id: 'crash11', cls: 11, name: 'Crash Course (Class 11)', price: 5999 },
  { id: 'crash12', cls: 12, name: 'Crash Course (Class 12)', price: 6999 },
]

const PRICE_DATA: Record<PlanId, { monthly: number; annual: number }> = {
  free: { monthly: 0, annual: 0 },
  scholar: { monthly: 699, annual: 658 },
  topper: { monthly: 1199, annual: 1098 },
  mastery: { monthly: 1899, annual: 1758 },
}

const TOKEN_COSTS = {
  liveVoicePerMinute: 5,
  cameraPerMinute: 1,
  avatarPerMinute: 2,
  flashcard: 1,
  diagram: 1,
  pyq: 2,
  photoScan: 2,
  voiceClone: 10,
  mockExam: 15,
  examBlitz: 15,
}

interface PricingPlan {
  id: PlanId
  name: string
  badge?: string
  popular?: boolean
  description: string
  monthlyPrice: number
  annualPrice: number
  priceSuffix: string
  annualSavings: string
  crest: React.ReactNode
  featuresHeader: string
  features: {
    text: string
    highlight?: boolean
    freeHighlight?: boolean
  }[]
  ctaText: string
  ctaVariant: 'secondary' | 'primary' | 'outline'
}

interface ComparisonFeature {
  title: string
  free: string | boolean
  scholar: string | boolean
  topper: string | boolean
  mastery: string | boolean
}

export interface PricingPageClientProps {
  userId?: string | null
  userEmail?: string | null
  studentName?: string | null
  studentClassLevel?: string | null
  hasCrashCourse?: boolean
  crashCoursePlan?: string | null
  selectOnly?: boolean
}

export function PricingPageClient({
  userId,
  userEmail,
  studentName,
  studentClassLevel,
  hasCrashCourse = false,
  crashCoursePlan = null,
  selectOnly = false,
}: PricingPageClientProps) {
  const router = useRouter()
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('annual')
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(null)
  const [buyingPlanId, setBuyingPlanId] = useState<CrashPlanId | null>(null)
  const [enrolledNow, setEnrolledNow] = useState(hasCrashCourse)
  const [enrolledPlan, setEnrolledPlan] = useState<string | null>(crashCoursePlan)
  const [checkoutBanner, setCheckoutBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const navigateApp = (path: string) => {
    const dest = toAppUrl(path)
    if (/^https?:\/\//i.test(dest)) {
      window.location.assign(dest)
      return
    }
    router.push(dest)
  }

  const handleBuyCrashCourse = async (courseId: CrashPlanId) => {
    setCheckoutBanner(null)
    if (!userId || !userEmail) {
      navigateApp(`/login?next=${encodeURIComponent('/pricing#crash-course')}`)
      return
    }

    setBuyingPlanId(courseId)
    try {
      const orderRes = await fetch('/api/crash-course/create-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ planId: courseId }),
      })
      const orderJson = await orderRes.json().catch(() => ({}))
      if (!orderRes.ok || !orderJson?.ok) {
        setCheckoutBanner({
          type: 'err',
          text: orderJson?.error || 'Could not initialize Crash Course payment.',
        })
        setBuyingPlanId(null)
        return
      }

      const loaded = await loadRazorpayScript()
      if (!loaded || !window.Razorpay) {
        setCheckoutBanner({
          type: 'err',
          text: 'Could not load Razorpay checkout. Please check your connection and retry.',
        })
        setBuyingPlanId(null)
        return
      }

      const rzp = new window.Razorpay({
        key: orderJson.keyId,
        amount: orderJson.amountPaise,
        currency: orderJson.currency || 'INR',
        name: 'Anaxly',
        description: `${orderJson.plan?.name || 'Anaxly Crash Course'} · 60-day pass`,
        order_id: orderJson.orderId,
        prefill: {
          name: studentName || undefined,
          email: userEmail || undefined,
        },
        theme: { color: '#1F3852' },
        handler: async (response) => {
          try {
            const verRes = await fetch('/api/crash-course/verify-payment', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(response),
            })
            const verJson = await verRes.json().catch(() => ({}))
            if (!verRes.ok || !verJson?.ok) {
              setCheckoutBanner({
                type: 'err',
                text: verJson?.error || 'Payment verification failed. Contact support@anaxly.in if debited.',
              })
              setBuyingPlanId(null)
              return
            }

            setEnrolledNow(true)
            setEnrolledPlan(verJson.plan || courseId)
            setCheckoutBanner({
              type: 'ok',
              text: `Enrolled in ${orderJson.plan?.name || 'Crash Course'}! All 45 days + ${verJson.tokensGranted ?? 20} bonus tokens are unlocked.`,
            })
            setBuyingPlanId(null)
            router.refresh()
          } catch {
            setCheckoutBanner({
              type: 'err',
              text: 'Unable to confirm payment right now. Please refresh your dashboard.',
            })
            setBuyingPlanId(null)
          }
        },
        modal: {
          ondismiss: () => setBuyingPlanId(null),
        },
      })

      rzp.on('payment.failed', (err) => {
        setCheckoutBanner({
          type: 'err',
          text: err?.error?.description || 'Payment failed or was cancelled.',
        })
        setBuyingPlanId(null)
      })

      rzp.open()
    } catch {
      setCheckoutBanner({
        type: 'err',
        text: 'Unexpected error while opening Razorpay checkout.',
      })
      setBuyingPlanId(null)
    }
  }

  const plans: PricingPlan[] = [
    {
      id: 'free',
      name: 'Chalkboard Free',
      description: 'Try a focused live lesson and explore the visual study tools.',
      monthlyPrice: 0,
      annualPrice: 0,
      priceSuffix: 'one-time trial',
      annualSavings: '',
      crest: <HairlineFreeCrest />,
      featuresHeader: 'TOP 5 HIGHLIGHTS:',
      features: [
        { text: 'Interactive Digital Chalkboard & Derivations (100% Free)', freeHighlight: true },
        { text: 'Dynamic Science Diagrams & Math Graphs (100% Free)', freeHighlight: true },
        { text: '50 one-time tokens (10 live study minutes)' },
        { text: '2 flashcard decks, 2 summaries and 3 PYQ previews' },
        { text: '3-minute camera/avatar demo; advanced tools locked' },
      ],
      ctaText: 'Get Started Free',
      ctaVariant: 'outline',
    },
    {
      id: 'scholar',
      name: 'Scholar',
      badge: 'Syllabus Completion',
      description: 'Focused live study with clean notes and board question practice.',
      monthlyPrice: 699,
      annualPrice: 658,
      priceSuffix: '/ month',
      annualSavings: '₹7,896 billed once per year',
      crest: <HairlineScholarCrest />,
      featuresHeader: 'TOP 5 HIGHLIGHTS:',
      features: [
        { text: 'Interactive Chalkboard & Math Graphs (100% Free)', freeHighlight: true },
        { text: '300 tokens / month (60 live study minutes)', highlight: true },
        { text: '3 focused 20-minute live lessons each month', highlight: true },
        { text: '3 flashcard decks, 3 summaries and 5 PYQs each month' },
        { text: 'Downloadable Unwatermarked Clean PDF Master Notes' },
      ],
      ctaText: 'Start Scholar Plan',
      ctaVariant: 'secondary',
    },
    {
      id: 'topper',
      name: 'Topper Pro',
      badge: 'Most Popular',
      popular: true,
      description: 'More live study time, board practice and a short video avatar allowance.',
      monthlyPrice: 1199,
      annualPrice: 1098,
      priceSuffix: '/ month',
      annualSavings: '₹13,176 billed once per year',
      crest: <HairlineTopperCrest />,
      featuresHeader: 'TOP 5 HIGHLIGHTS:',
      features: [
        { text: '500 tokens / month (100 live study minutes)', highlight: true },
        { text: '30 camera minutes and 5 avatar minutes each month', highlight: true },
        { text: '5 flashcard decks, 5 summaries and 10 PYQs each month', highlight: true },
        { text: 'Morning Exam Blitz access', highlight: true },
        { text: 'Interactive Chalkboard & Visual Diagrams (100% Free)', freeHighlight: true },
      ],
      ctaText: 'Start Topper Pro',
      ctaVariant: 'primary',
    },
    {
      id: 'mastery',
      name: 'Mastery Infinity',
      badge: 'Ultimate Academic Shield',
      description: 'The largest monthly study allowance, mock exam access and parent progress reports.',
      monthlyPrice: 1899,
      annualPrice: 1758,
      priceSuffix: '/ month',
      annualSavings: '₹21,096 billed once per year',
      crest: <HairlineMasteryCrest />,
      featuresHeader: 'TOP 5 HIGHLIGHTS:',
      features: [
        { text: '790 tokens / month (158 live study minutes)', highlight: true },
        { text: '45 camera minutes each month; no included avatar minutes', highlight: true },
        { text: '10 flashcard decks, 10 summaries and 20 PYQs each month', highlight: true },
        { text: '1 mock exam and Parent email progress report', highlight: true },
        { text: 'CBSE, ICSE and IB board access' },
      ],
      ctaText: 'Join Mastery Infinity',
      ctaVariant: 'secondary',
    },
  ]

  const allGranularFeatures: ComparisonFeature[] = [
    {
      title: 'Interactive Digital Chalkboard & Derivations',
      free: '100% Free',
      scholar: '100% Free',
      topper: '100% Free',
      mastery: '100% Free',
    },
    {
      title: 'Dynamic Coordinate & Math Function Graphs',
      free: '100% Free',
      scholar: '100% Free',
      topper: '100% Free',
      mastery: '100% Free',
    },
    {
      title: 'Animated Science Diagrams & Experiments',
      free: '100% Free',
      scholar: '100% Free',
      topper: '100% Free',
      mastery: '100% Free',
    },
    {
      title: 'Tokens / live study time each month',
      free: '50 one-time / 10 min',
      scholar: '300 / 60 min',
      topper: '500 / 100 min',
      mastery: '790 / 158 min',
    },
    {
      title: '20-minute live lessons each month',
      free: '10-minute trial',
      scholar: '3',
      topper: '5',
      mastery: '7 full lessons + 90 tokens',
    },
    {
      title: 'Free camera minutes / video avatar minutes each month',
      free: '3-minute demo',
      scholar: '15 / via tokens',
      topper: '30 / 5',
      mastery: '45 / via tokens',
    },
    {
      title: 'Flashcard decks / summaries each month',
      free: '2 / 2',
      scholar: '3 / 3',
      topper: '5 / 5',
      mastery: '10 / 10',
    },
    {
      title: 'Unlimited self-study notes, diagrams and graphs',
      free: '0 tokens',
      scholar: '0 tokens',
      topper: '0 tokens',
      mastery: '0 tokens',
    },
    {
      title: 'PYQ step-by-step checks each month',
      free: '3 previews',
      scholar: '5',
      topper: '10',
      mastery: '20',
    },
    {
      title: 'Morning Exam Blitz',
      free: 'Locked',
      scholar: false,
      topper: true,
      mastery: true,
    },
    {
      title: 'Full mock exam grading each month',
      free: false,
      scholar: false,
      topper: false,
      mastery: '1',
    },
    {
      title: 'Clean PDF Master Notes export',
      free: 'Locked',
      scholar: true,
      topper: true,
      mastery: true,
    },
    {
      title: 'Parent daily progress report',
      free: false,
      scholar: false,
      topper: false,
      mastery: 'Daily 8 PM IST',
    },
    {
      title: 'CBSE, ICSE and IB curriculum support',
      free: 'Core',
      scholar: 'Single board',
      topper: 'Single board',
      mastery: 'All boards',
    },
  ]

  const alternativesComparison = [
    {
      dimension: 'Teaching Format',
      youtube: '1 Teacher to Millions (Passive Video)',
      pw: '1 Teacher to 5,000–50,000 (Chat Stream)',
      tutor: '1 Private Offline Home Tutor',
      anaxly: 'True 1-on-1 Socratic Dialogue (Teacher speaks directly to your child)',
    },
    {
      dimension: 'Student Attention & Doubt Resolution',
      youtube: 'Zero interaction. Distracted by recommendations & shorts.',
      pw: 'Impossible in live class. Comments move too fast to read.',
      tutor: 'Depends on tutor patience. Often repeats without visual intuition.',
      anaxly: 'Tutor pauses every 2 mins to check understanding on the chalkboard.',
    },
    {
      dimension: 'Derivation & Step-by-Step Method',
      youtube: 'Passive screen watching with pre-written slides.',
      pw: 'Rapid slide progression; child falls behind copying notes.',
      tutor: 'Handwritten on paper, lacks interactive graphs.',
      anaxly: 'Trio Combo (Given -> Formula -> Substitution -> Boxed Answer with SI units).',
    },
    {
      dimension: 'School Syllabus Completion',
      youtube: 'Unstructured, leaves critical textbook exercise questions unworked.',
      pw: 'Paced for competitive JEE/NEET, skips school textbook nuances.',
      tutor: 'Slow and inconsistent pacing before school term examinations.',
      anaxly: 'Live lessons use a fixed monthly token allowance; self-study notes and diagrams stay free.',
    },
    {
      dimension: 'Interactive Visual Chalkboard',
      youtube: 'Static video frames.',
      pw: 'Static smartboard recording.',
      tutor: 'Standard notebook paper.',
      anaxly: '100% Free Forever interactive chalkboard with dynamic coordinate graphs.',
    },
    {
      dimension: 'Parent Visibility',
      youtube: 'Zero visibility into child screen time.',
      pw: 'Generic portal logins rarely opened by parents.',
      tutor: 'Occasional informal parent updates.',
      anaxly: 'Daily 8:00 PM IST summary + score alert emails to parents.',
    },
    {
      dimension: 'Monthly Cost (INR)',
      youtube: 'Free (Costly in lost focus & bad study habits)',
      pw: '₹3,500 – ₹5,000 / year (Passive group broadcast)',
      tutor: '₹6,000 – ₹12,000 / month (High expense & travel)',
      anaxly: '₹658 – ₹1,758 / month equivalent annually; monthly from ₹699. Manual renewal.',
    },
  ]

  const faqs = [
    {
      q: 'Why are the Digital Whiteboard and Visualizations 100% free on every plan?',
      a: 'We believe genuine understanding happens through visual proof and active problem-solving, not passive video lectures. Our interactive chalkboard, science diagrams, and coordinate math graph tools stay free for self-study to every student in India.',
    },
    {
      q: 'How do tokens and video minutes work?',
      a: 'Paid plans add their monthly token allowance after each successful payment. Crash Course includes 20 starter bonus tokens, and Study Tools consume small token fees per generated asset. Purchased token packs in the Token Store never expire.',
    },
    {
      q: 'What is included in the 60-day Anaxly Crash Course?',
      a: '45 structured days of live 1-on-1 teaching starting December 16, 2026 followed by revision and mock tests across your exact CBSE class syllabus. Day 1 (16 Dec) is open free for everyone to experience before enrolling.',
    },
    {
      q: 'Why is 1-on-1 Socratic tutoring better than PhysicsWallah or YouTube?',
      a: 'In YouTube or mass coaching streams (where 5,000 to 50,000 students watch one teacher), students easily get distracted and cannot ask questions. Anaxly is strictly 1-on-1: it addresses the student by name, pauses every 2-3 sentences to ask understanding checks, and adapts live on the chalkboard.',
    },
    {
      q: 'Which classes are covered?',
      a: 'We exclusively serve school students in Classes 9 to 12. We do not distract students with college entrance exams—every explanation matches your school board marking scheme.',
    },
    {
      q: 'Do plans renew automatically?',
      a: 'No. Every plan and Crash Course is a manual one-time payment for its duration with zero surprise auto-debits.',
    },
    {
      q: 'What payment methods do you accept?',
      a: 'We support all major Indian payment methods via 1-click UPI (Google Pay, PhonePe, Paytm, BHIM), Net Banking across 50+ banks, and Credit/Debit Cards (Visa, MasterCard, RuPay) via Razorpay.',
    },
  ]

  const renderCellContent = (val: string | boolean) => {
    if (typeof val === 'boolean') {
      return val ? (
        <Check className="w-5 h-5 text-[var(--accent-warm)] stroke-[2.75] mx-auto" />
      ) : (
        <span className="text-[var(--border-strong)] font-bold text-lg select-none">—</span>
      )
    }
    if (val === '100% Free') {
      return <span className="font-extrabold text-[var(--accent-warm)] text-sm sm:text-base">100% Free</span>
    }
    return <span className="font-bold text-[var(--ink-primary)] text-sm sm:text-base">{val}</span>
  }

  const handleScrollToCompare = (e: React.MouseEvent) => {
    e.preventDefault()
    const el = document.getElementById('compare')
    if (el) el.scrollIntoView({ behavior: 'smooth' })
  }

  const normalizedStudentClass = (studentClassLevel || '').replace(/[^0-9]/g, '')

  return (
    <div className="pricing-port text-[var(--ink-primary)] antialiased selection:bg-[var(--accent-warm-soft)] selection:text-[var(--ink-primary)] font-sans">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 pt-28 sm:pt-32 pb-24">
        {userId && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <a
              href={toAppUrl(`/dashboard/${userId}`)}
              className="inline-flex items-center gap-2 rounded-full border border-[var(--border-subtle)] bg-white px-4 py-2 text-xs font-semibold text-[var(--ink-secondary)] shadow-2xs transition-colors hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]"
            >
              <span>&larr; Back to dashboard</span>
            </a>
            {enrolledNow && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent-sage-soft)] border border-[var(--accent-sage-border)] px-3.5 py-1.5 text-xs font-semibold text-[var(--accent-sage)]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Crash Course active</span>
              </span>
            )}
          </div>
        )}

        {/* Header Hero Section */}
        <section className="text-center max-w-4xl mx-auto space-y-4">
          {!selectOnly && (
            <>
              <h1 className="font-sans text-3xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-[var(--ink-primary)] leading-[1.14] sm:leading-[1.12] lg:leading-[1.1]">
                Focused <span className="text-[var(--accent-warm)]">1-on-1 Socratic Tutoring</span>, from{' '}
                <span className="underline decoration-[var(--accent-warm-border)] decoration-4 underline-offset-8 text-[var(--ink-primary)] font-black">
                  ₹658/mo
                </span>{' '}
                with annual billing.
              </h1>

              <p className="text-base sm:text-lg font-medium text-[var(--ink-secondary)] leading-relaxed max-w-3xl mx-auto">
                Interactive digital chalkboard, science diagrams, and coordinate graphs are{' '}
                <span className="text-[var(--accent-warm-hover)] font-bold underline decoration-[var(--accent-warm-border)] decoration-2">
                  100% Free Forever
                </span>
                . Paid plans are manually renewed; annual prices are billed once for 12 months.
              </p>

              <HairlineHeroIllustration />
            </>
          )}

          {/* Billing Cycle Toggle */}
          <div className="pt-1 flex items-center justify-center gap-3">
            <div className="inline-flex items-center rounded-full border border-[var(--border-subtle)] bg-white p-1.5 shadow-xs">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`rounded-full px-5 py-2 text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                  billingCycle === 'monthly'
                    ? 'bg-[var(--accent-primary)] text-white shadow-xs'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                Monthly Billing
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('annual')}
                className={`rounded-full px-5 py-2 text-xs sm:text-sm font-bold transition-all flex items-center gap-2 cursor-pointer ${
                  billingCycle === 'annual'
                    ? 'bg-[var(--accent-primary)] text-white shadow-xs'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <span>Annual Billing</span>
                <span className="rounded-full bg-[var(--accent-warm-soft)] text-[var(--accent-warm-hover)] text-xs font-black px-2 py-0.5 uppercase tracking-wide">
                  Pay once yearly
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* Crash Course: the active programme */}
        <section
          id="crash-course"
          aria-labelledby="crash-pricing"
          className="mt-10 scroll-mt-24 rounded-3xl border-2 border-[var(--accent-warm-border)] bg-[var(--accent-warm-soft)] p-6 sm:p-8"
        >
          <div className="text-center space-y-1">
            <p className="text-xs font-black uppercase tracking-wider text-[var(--accent-warm-hover)]">
              Starts Dec 16 · Anaxly Crash Course
            </p>
            <h2 id="crash-pricing" className="text-2xl sm:text-3xl font-extrabold text-[var(--ink-primary)]">
              60 days to exam-ready, one-time fee
            </h2>
            <p className="text-sm text-[var(--ink-secondary)]">
              Day 1 (16 Dec) is free for everyone. Upgrade to unlock all 45 days of live 1-on-1 teaching plus 15 days of revision and mock tests.
            </p>
          </div>

          {checkoutBanner && (
            <div
              role="status"
              className={`mt-5 mx-auto max-w-2xl rounded-2xl border px-4 py-3 text-sm font-medium ${
                checkoutBanner.type === 'ok'
                  ? 'border-[var(--accent-sage-border)] bg-[var(--accent-sage-soft)] text-[var(--accent-sage)]'
                  : 'border-red-200 bg-red-50 text-red-700'
              }`}
            >
              {checkoutBanner.text}
            </div>
          )}

          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {CRASH_COURSES.map((c) => {
              const isStudentClass = normalizedStudentClass === String(c.cls)
              const isBoughtThis = enrolledNow && (!enrolledPlan || enrolledPlan === c.id || isStudentClass)
              const isBusy = buyingPlanId === c.id
              return (
                <div
                  key={c.id}
                  className={`flex flex-col rounded-2xl border bg-white p-5 shadow-xs ${
                    isStudentClass
                      ? 'border-2 border-[var(--accent-primary)] ring-2 ring-[var(--accent-primary-border)]'
                      : 'border-[var(--border-subtle)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-black uppercase tracking-wider text-[var(--ink-muted)]">
                      CBSE Class {c.cls}
                    </p>
                    {isStudentClass && (
                      <span className="rounded-full bg-[var(--accent-primary-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent-primary)]">
                        Your class
                      </span>
                    )}
                  </div>
                  <p className="mt-2 text-3xl font-black text-[var(--ink-primary)]">
                    ₹{c.price.toLocaleString('en-IN')}
                  </p>
                  <p className="text-xs font-semibold text-[var(--ink-muted)]">one-time · 60 days</p>
                  <button
                    type="button"
                    disabled={isBusy || enrolledNow}
                    onClick={() => handleBuyCrashCourse(c.id)}
                    className={`mt-4 w-full inline-flex items-center justify-center gap-2 rounded-full py-3 px-4 text-sm font-semibold transition-all ${
                      isBoughtThis
                        ? 'bg-[var(--accent-sage-soft)] text-[var(--accent-sage)] border border-[var(--accent-sage-border)] cursor-default'
                        : enrolledNow
                        ? 'bg-[var(--canvas-soft)] text-[var(--ink-muted)] border border-[var(--border-subtle)] cursor-not-allowed'
                        : 'bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white shadow-xs cursor-pointer'
                    }`}
                  >
                    {isBusy ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Opening checkout...</span>
                      </>
                    ) : isBoughtThis ? (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Enrolled</span>
                      </>
                    ) : (
                      <>
                        <span>{userId ? 'Buy Crash Course' : 'Enrol now'}</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </div>
              )
            })}
          </div>
          <p className="mt-4 text-center text-sm flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
            <Link
              href="/crash-course"
              className="plain-link font-bold text-[var(--accent-primary)] underline underline-offset-4 hover:text-[var(--accent-warm)]"
            >
              See what the Crash Course covers &rarr;
            </Link>
            {userId && (
              <a
                href={toAppUrl(`/dashboard/${userId}/schedule`)}
                className="font-bold text-[var(--ink-secondary)] underline underline-offset-4 hover:text-[var(--ink-primary)]"
              >
                View 45-day schedule &rarr;
              </a>
            )}
          </p>
        </section>

        {/* Main Year-Round Pricing Cards Grid */}
        <section className="mt-12 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-7 items-stretch">
          {plans.map((plan) => {
            const sourcePlan = PRICE_DATA[plan.id]
            const price = billingCycle === 'annual' ? sourcePlan.annual : sourcePlan.monthly
            return (
              <div
                key={plan.id}
                className={`relative flex flex-col rounded-3xl p-7 sm:p-8 transition-all duration-300 ${
                  plan.popular
                    ? 'border-2 border-[var(--accent-primary)] bg-white shadow-xl ring-4 ring-[var(--accent-primary-border)]'
                    : 'border border-[var(--border-subtle)] bg-white hover:border-[var(--border-strong)] shadow-xs hover:shadow-md'
                }`}
              >
                {plan.badge && (
                  <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-xs font-black uppercase tracking-wider shadow-xs ${
                        plan.popular
                          ? 'bg-[var(--accent-primary)] text-white'
                          : 'bg-[var(--canvas-soft)] border border-[var(--border-subtle)] text-[var(--ink-secondary)]'
                      }`}
                    >
                      {plan.popular && <Star className="w-3 h-3 fill-current" />}
                      <span>{plan.badge}</span>
                    </span>
                  </div>
                )}

                <div className="space-y-3 pt-1 pb-4 border-b border-[var(--border-subtle)]">
                  <div className="flex items-center justify-between">
                    <h3 className="font-sans text-2xl font-bold text-[var(--ink-primary)] tracking-tight">
                      {plan.name}
                    </h3>
                    <div className="p-2 rounded-2xl bg-[var(--canvas-soft)] border border-[var(--border-subtle)]">
                      {plan.crest}
                    </div>
                  </div>

                  <p className="text-xs sm:text-sm text-[var(--ink-secondary)] leading-relaxed min-h-[38px]">
                    {plan.description}
                  </p>

                  <div className="pt-2 flex items-baseline gap-1.5">
                    <span className="text-4xl sm:text-5xl font-black tracking-tight text-[var(--ink-primary)]">
                      {price === 0 ? '₹0' : `₹${price.toLocaleString('en-IN')}`}
                    </span>
                    <span className="text-xs sm:text-sm text-[var(--ink-muted)] font-semibold">
                      {plan.priceSuffix}
                    </span>
                  </div>

                  {billingCycle === 'annual' && plan.annualSavings && (
                    <p className="text-xs font-bold text-[var(--accent-warm)]">{plan.annualSavings}</p>
                  )}
                </div>

                <div className="flex-1 py-5 space-y-3">
                  <div className="text-xs font-black uppercase tracking-wider text-[var(--ink-muted)]">
                    {plan.featuresHeader}
                  </div>

                  <ul className="space-y-3">
                    {plan.features.map((feature, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2.5 text-xs sm:text-sm leading-snug text-[var(--ink-secondary)]"
                      >
                        <Check
                          className={`w-4 h-4 mt-0.5 shrink-0 ${
                            feature.freeHighlight
                              ? 'text-[var(--accent-warm)] stroke-[3]'
                              : feature.highlight
                              ? 'text-[var(--accent-primary)] stroke-[2.5]'
                              : 'text-[var(--ink-muted)] stroke-[2]'
                          }`}
                        />
                        <span
                          className={`${
                            feature.freeHighlight
                              ? 'font-bold text-[var(--accent-warm-hover)] bg-[var(--accent-warm-soft)] px-1 py-0.5 rounded'
                              : feature.highlight
                              ? 'font-bold text-[var(--ink-primary)]'
                              : 'font-medium'
                          }`}
                        >
                          {feature.text}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <div className="pt-3">
                    <a
                      href="#compare"
                      onClick={handleScrollToCompare}
                      className="text-xs sm:text-sm font-bold text-[var(--ink-secondary)] hover:text-[var(--accent-warm)] underline underline-offset-4 decoration-[var(--border-subtle)] hover:decoration-[var(--accent-warm)] transition-colors inline-block"
                    >
                      See all features &amp; full comparison &rarr;
                    </a>
                  </div>
                </div>

                <div className="pt-4 border-t border-[var(--border-subtle)]">
                  <button
                    type="button"
                    disabled={plan.id !== 'free'}
                    onClick={() => navigateApp(userId ? `/dashboard/${userId}` : '/onboarding')}
                    className={`w-full inline-flex items-center justify-center gap-2 rounded-full py-3.5 px-4 text-xs sm:text-sm font-semibold transition-all ${
                      plan.id !== 'free'
                        ? 'border border-[var(--border-subtle)] bg-[var(--canvas-soft)] text-[var(--ink-muted)] cursor-not-allowed'
                        : 'cursor-pointer border border-[var(--border-strong)] bg-white text-[var(--ink-primary)] hover:border-[var(--ink-primary)] hover:bg-[var(--canvas-soft)]'
                    }`}
                  >
                    <span>{plan.id === 'free' ? (userId ? 'Open Free Day 1' : 'Get Started Free') : 'Coming soon'}</span>
                    {plan.id === 'free' && <ArrowRight className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )
          })}
        </section>

        {!selectOnly && (
          <>
            <section
              aria-labelledby="token-packs"
              className="mt-20 rounded-3xl border border-[var(--border-subtle)] bg-[var(--canvas-soft)] p-6 sm:p-10"
            >
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-white p-5 sm:p-7">
                <h3 id="token-packs" className="font-bold text-[var(--ink-primary)]">
                  Token costs after included monthly quotas
                </h3>
                <dl className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-3 text-sm">
                  {[
                    ['Live Socratic voice class', `${TOKEN_COSTS.liveVoicePerMinute} tokens / min`],
                    ['Live camera add-on', `+${TOKEN_COSTS.cameraPerMinute} token / min`],
                    ['Video avatar add-on', `+${TOKEN_COSTS.avatarPerMinute} tokens / min`],
                    ['Flashcard deck or summary', `${TOKEN_COSTS.flashcard} token / request`],
                    ['AI diagram', `${TOKEN_COSTS.diagram} token / request`],
                    ['PYQ marking', `${TOKEN_COSTS.pyq} tokens / question`],
                    ['Notebook photo scan', `${TOKEN_COSTS.photoScan} tokens / scan`],
                    ['Custom teacher voice', `${TOKEN_COSTS.voiceClone} tokens / clone`],
                    ['Mock exam grading', `${TOKEN_COSTS.mockExam} tokens / exam`],
                    ['10-minute Exam Blitz', `${TOKEN_COSTS.examBlitz} tokens / sprint`],
                    ['Notes, textbook PDFs and graphs', '0 tokens'],
                  ].map(([feature, cost]) => (
                    <div
                      key={feature}
                      className="flex items-baseline justify-between gap-3 border-b border-[var(--border-subtle)] pb-2"
                    >
                      <dt className="text-[var(--ink-secondary)]">{feature}</dt>
                      <dd className="shrink-0 font-bold text-[var(--ink-primary)]">{cost}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </section>

            {/* Granular Capability Breakdown Table */}
            <section id="compare" className="mt-28 scroll-mt-24">
              <div className="text-center max-w-3xl mx-auto space-y-3 mb-10">
                <h2 className="font-sans text-3xl sm:text-5xl font-extrabold text-[var(--ink-primary)] tracking-tight">
                  Granular Capability Breakdown
                </h2>
                <p className="text-sm sm:text-base font-medium text-[var(--ink-secondary)]">
                  Clear, transparent feature comparison. Digital chalkboard derivations and dynamic coordinate graphs remain 100% free across every plan.
                </p>
              </div>

              <div className="overflow-x-auto rounded-3xl border border-[var(--border-subtle)] bg-white shadow-xs">
                <table className="w-full text-left border-collapse min-w-[760px]">
                  <thead>
                    <tr className="border-b-2 border-[var(--border-strong)] bg-[var(--canvas-soft)]/90 divide-x divide-[var(--border-subtle)]">
                      <th className="py-4 px-6 font-sans text-base sm:text-lg font-bold text-[var(--ink-primary)] w-2/5">
                        Capability
                      </th>
                      <th className="py-4 px-4 text-center font-sans text-base sm:text-lg font-bold text-[var(--ink-primary)] w-[15%]">
                        Free
                      </th>
                      <th className="py-4 px-4 text-center font-sans text-base sm:text-lg font-bold text-[var(--ink-primary)] w-[15%]">
                        Scholar
                      </th>
                      <th className="py-4 px-4 text-center font-sans text-base sm:text-lg font-extrabold text-[var(--accent-warm-hover)] bg-[var(--accent-warm-soft)] w-[15%]">
                        Topper Pro
                      </th>
                      <th className="py-4 px-4 text-center font-sans text-base sm:text-lg font-bold text-[var(--ink-primary)] w-[15%]">
                        Mastery
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] text-[var(--ink-primary)]">
                    {allGranularFeatures.map((feat, fIdx) => (
                      <tr
                        key={fIdx}
                        className="hover:bg-[var(--canvas-soft)]/80 transition-colors divide-x divide-[var(--border-subtle)]"
                      >
                        <td className="py-4 px-6 text-sm sm:text-base text-[var(--ink-primary)] font-semibold">
                          {feat.title}
                        </td>
                        <td className="py-4 px-4 text-center">{renderCellContent(feat.free)}</td>
                        <td className="py-4 px-4 text-center">{renderCellContent(feat.scholar)}</td>
                        <td className="py-4 px-4 text-center bg-[var(--accent-warm-soft)]">
                          {renderCellContent(feat.topper)}
                        </td>
                        <td className="py-4 px-4 text-center">{renderCellContent(feat.mastery)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Anaxly vs Alternatives */}
            <section className="mt-28">
              <div className="text-center max-w-4xl mx-auto space-y-3 mb-10">
                <h2 className="font-sans text-3xl sm:text-5xl font-extrabold text-[var(--ink-primary)] tracking-tight">
                  <span className="text-[var(--accent-warm)] underline decoration-[var(--accent-warm-border)] decoration-4 underline-offset-6">
                    Anaxly 1-on-1
                  </span>{' '}
                  vs. YouTube vs. Mass Coaching vs. Home Tutors
                </h2>
                <p className="text-sm sm:text-base font-medium text-[var(--ink-secondary)]">
                  Why passive 50,000-student chat streams fail school students, and how 1-on-1 Socratic chalkboard discipline delivers authentic 95%+ board scores.
                </p>
              </div>

              <div className="overflow-x-auto rounded-3xl border border-[var(--border-subtle)] bg-white shadow-xs">
                <table className="w-full text-left border-collapse min-w-[760px]">
                  <thead>
                    <tr className="border-b-2 border-[var(--border-strong)] bg-[var(--canvas-soft)]/90 divide-x divide-[var(--border-subtle)]">
                      <th className="py-4 px-6 font-sans text-sm sm:text-base font-bold text-[var(--ink-primary)] w-1/5">
                        Academic Dimension
                      </th>
                      <th className="py-4 px-4 text-center font-sans text-xs sm:text-sm font-bold text-[var(--ink-secondary)] w-1/5">
                        <div className="flex items-center justify-center gap-1.5">
                          <Tv className="w-4 h-4 text-[var(--ink-muted)]" />
                          <span>YouTube Videos</span>
                        </div>
                      </th>
                      <th className="py-4 px-4 text-center font-sans text-xs sm:text-sm font-bold text-[var(--ink-secondary)] w-1/5">
                        <div className="flex items-center justify-center gap-1.5">
                          <Users className="w-4 h-4 text-[var(--ink-muted)]" />
                          <span>Mass Coaching (PW)</span>
                        </div>
                      </th>
                      <th className="py-4 px-4 text-center font-sans text-xs sm:text-sm font-bold text-[var(--ink-secondary)] w-1/5">
                        <div className="flex items-center justify-center gap-1.5">
                          <Clock className="w-4 h-4 text-[var(--ink-muted)]" />
                          <span>Private Home Tutors</span>
                        </div>
                      </th>
                      <th className="py-4 px-4 text-center font-sans text-xs sm:text-sm font-extrabold text-[var(--accent-warm-hover)] bg-[var(--accent-warm-soft)] w-1/5">
                        <div className="flex items-center justify-center gap-1.5">
                          <Star className="w-4 h-4 text-[var(--accent-warm)] fill-current" />
                          <span>Anaxly 1-on-1</span>
                        </div>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] text-xs sm:text-sm leading-relaxed text-[var(--ink-secondary)]">
                    {alternativesComparison.map((row, idx) => (
                      <tr
                        key={idx}
                        className="hover:bg-[var(--canvas-soft)]/60 transition-colors divide-x divide-[var(--border-subtle)]"
                      >
                        <td className="py-4 px-6 font-bold text-[var(--ink-primary)]">{row.dimension}</td>
                        <td className="py-4 px-4 text-center text-[var(--ink-muted)] font-medium">{row.youtube}</td>
                        <td className="py-4 px-4 text-center text-[var(--ink-muted)] font-medium">{row.pw}</td>
                        <td className="py-4 px-4 text-center text-[var(--ink-secondary)] font-medium">{row.tutor}</td>
                        <td className="py-4 px-4 text-center font-bold text-[var(--accent-warm-hover)] bg-[var(--accent-warm-soft)]">
                          {row.anaxly}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Frequently Asked Questions */}
            <section className="mt-28 max-w-3xl mx-auto">
              <div className="text-center space-y-2 mb-10">
                <h2 className="font-sans text-3xl sm:text-4xl font-extrabold text-[var(--ink-primary)] tracking-tight">
                  Frequently Asked Questions
                </h2>
                <p className="text-sm font-medium text-[var(--ink-secondary)]">
                  Everything you need to know about our visual pedagogy, avatar technology, and pricing plans.
                </p>
              </div>

              <div className="space-y-3">
                {faqs.map((faq, idx) => {
                  const isOpen = openFaqIndex === idx
                  return (
                    <div
                      key={idx}
                      className="rounded-2xl border border-[var(--border-subtle)] bg-white transition-all overflow-hidden shadow-2xs"
                    >
                      <button
                        type="button"
                        onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                        className="w-full text-left px-5 py-4 flex items-center justify-between gap-4 cursor-pointer hover:bg-[var(--canvas-soft)]/60 transition-colors"
                      >
                        <span className="font-bold text-sm sm:text-base text-[var(--ink-primary)]">{faq.q}</span>
                        <HelpCircle
                          className={`w-4 h-4 shrink-0 text-[var(--ink-muted)] transition-transform duration-200 ${
                            isOpen ? 'rotate-180 text-[var(--accent-warm)]' : ''
                          }`}
                        />
                      </button>

                      {isOpen && (
                        <div className="px-5 pb-5 pt-1 border-t border-[var(--border-subtle)] text-xs sm:text-sm text-[var(--ink-secondary)] leading-relaxed">
                          {faq.a}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  )
}
