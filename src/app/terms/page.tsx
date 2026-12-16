import React from 'react'
import Link from 'next/link'
import { SiteShell } from '@/site/SiteShell'
import { metaFor } from '@/site/meta'
import { JsonLd } from '@/site/JsonLd'

export const metadata = metaFor('/terms')

export default function TermsOfServicePage() {
  return (
    <SiteShell>
      <JsonLd path="/terms" />
      <article className="legal">
        <p className="eyebrow">User Agreement &amp; Platform Terms</p>
        <h1>Anaxly Terms &amp; Conditions</h1>
        <p className="legal-updated">
          Last updated: 16 December 2026 · Effective from: 16 December 2026
        </p>

        <h2>1. Who we are</h2>
        <p>
          Anaxly is a personal AI tutor for school students in Classes 9–12, operated by{' '}
          <strong>Bajrang Saran, sole proprietor, trading as Anaxly, India</strong> (&ldquo;Anaxly&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;).
          Website: <Link href="/">anaxly.in</Link> (classroom at app.anaxly.in). Anaxly is not a registered company or firm.
          When we register, we will email you and update these Terms and our Privacy Policy.
        </p>

        <h2>2. Accepting these Terms</h2>
        <p>
          These Terms apply when you visit anaxly.in, use app.anaxly.in, sign up for a plan, buy a plan, or use the Anaxly tutor.
          By ticking the acceptance box yourself, verifying your email, creating an account, or paying, you agree to these Terms, our{' '}
          <Link href="/privacy">Privacy Policy</Link> (which includes our cookie and storage notice), and our{' '}
          <Link href="/refund">Refund &amp; Cancellation Policy</Link>. We never pre-tick boxes for you. These Terms are an
          electronic record and do not need a signature.
        </p>
        <p>
          <strong>Students under 18.</strong> A parent or legal guardian must create or approve the account, accept these Terms,
          and give the consent described in our Privacy Policy. By doing so, the parent or guardian confirms they are an adult and
          agree to these Terms on the student&rsquo;s behalf and are responsible for the student&rsquo;s use of Anaxly.
        </p>
        <p>
          You must give accurate information and keep your login details private. You are responsible for activity on your account.
        </p>

        <h2>3. What Anaxly provides</h2>
        <p>
          Anaxly offers one-on-one AI lessons with a digital chalkboard, doubt-solving, notebook checks, notes, practice and tests.
          We align closely with official school syllabi (CBSE/NCERT, ICSE, IB) and board marking schemes. Plans may include Free,
          Scholar, Topper Pro, Mastery Infinity, and a 60-Day Crash Course, as shown on our <Link href="/pricing">pricing page</Link>.
          Some features are only in some plans.
        </p>
        <p>
          <strong>Free Day 1 &amp; Trial Access.</strong> Creating an account costs nothing and includes Day 1 access to explore the Crash Course before deciding whether to upgrade.
        </p>

        <h2>4. Using AI: what to expect</h2>
        <ul>
          <li>Anaxly&rsquo;s tutor is an AI. It can make mistakes or give incomplete answers. Please check important facts with your teacher or textbook.</li>
          <li>Anaxly is a supplement to school learning, not a replacement.</li>
          <li><strong>We do not guarantee any marks, rank, grade, pass result, selection or admission.</strong> Results depend on many things, including the student&rsquo;s own effort.</li>
          <li>Anaxly is not a counselling, medical or mental-health service. If a student is in distress or danger, they should speak to a trusted adult, and in an emergency call 112.</li>
        </ul>

        <h2>5. Plans, prices and payment</h2>
        <ul>
          <li>Prices are shown in Indian Rupees (INR) before you pay.</li>
          <li>Paid plans (Scholar, Topper Pro, Mastery Infinity) and the 60-Day Crash Course are <strong>one-time payments through Razorpay. They do not auto-renew.</strong> You may renew manually when your term ends.</li>
          <li>Annual plans may show a monthly equivalent price, but the full 12-month amount is charged upfront.</li>
          <li>Monthly class and token allowances reset each period. <strong>Unused plan allowances expire at the end of the period.</strong> Separate token packs, where offered, are valid until the expiry date shown when you buy them.</li>
          <li>Tokens and access are credited after Razorpay confirms payment. If you are charged but not credited, contact us at <a href="mailto:support@anaxly.in">support@anaxly.in</a> and we will fix it.</li>
          <li>We do not store your card number, CVV or UPI PIN. Razorpay processes payments under its own terms.</li>
          <li>Your purchase is recorded only when you take a clear action, such as pressing the pay button.</li>
        </ul>

        <h2>6. Cancellations, replacements and refunds</h2>
        <p>
          How cancellations, replacements, credits and refunds work is set out in our separate{' '}
          <Link href="/refund">Refund &amp; Cancellation Policy (anaxly.in/refund)</Link>. That policy is part of these Terms.
          Nothing in these Terms limits your rights under the Consumer Protection Act, 2019.
        </p>

        <h2>7. Referral and discount codes (&ldquo;One code, one use&rdquo;)</h2>
        <ul>
          <li>Only <strong>one code</strong>, either a friend&rsquo;s referral code or a promo code, can be used per checkout. Codes cannot be combined.</li>
          <li>Each email address can redeem a referral or promo code only once. Single-use vouchers stop working after use.</li>
          <li>Self-referrals and fake multiple accounts are not allowed. We may cancel codes or rewards obtained by breaking these rules.</li>
        </ul>

        <h2>8. What you must not do</h2>
        <p>You must not:</p>
        <ul>
          <li>sign up with an email address you do not own, or pretend to be another student or parent;</li>
          <li>abuse referral or promo codes, run scrapers or bots, or try to bypass login, rate limits or payment checks;</li>
          <li>share your account, or copy or resell lessons, notes or other content, except for your own study;</li>
          <li>upload unlawful, abusive, sexual or non-educational content to the classroom or camera tool, or anyone else&rsquo;s private information;</li>
          <li>try to break, overload or reverse-engineer Anaxly, or make the tutor produce harmful content; or</li>
          <li>use Anaxly to cheat in a way that breaks your school&rsquo;s or board&rsquo;s rules.</li>
        </ul>
        <p>
          We may pause or end access for a serious or repeated breach, and will tell you why where we can.
        </p>

        <h2>9. Your content and your data</h2>
        <p>
          You keep ownership of what you type, say, upload or write (&ldquo;your content&rdquo;). You give us a limited
          permission to use it only to run Anaxly for you: to teach, create notes and progress, and keep the service safe and
          secure.
        </p>
        <p>
          We use student data only to teach that student. We do not use it for marketing. We do not use it to train or improve any
          AI model, ours or anyone else&rsquo;s. Our AI provider, Google (Gemini API), processes the data on our behalf under Google&rsquo;s
          paid-services terms, under which Google states that it does not use prompts or responses to improve its products. We do
          not allow any provider to use student data to train its models. We will not use a student&rsquo;s name, photo, voice, work or
          results in promotion without separate written consent, asked for only after the result. See our{' '}
          <Link href="/privacy">Privacy Policy</Link> for details.
        </p>

        <h2>10. Our content</h2>
        <p>
          The Anaxly name, logo, chalkboard engine, design, software, lessons and curriculum structure belong to us or our
          licensors. We give you a personal, non-transferable right to use them for your own study. You may export your notes as
          PDF for personal use.
        </p>

        <h2>11. Third-party services</h2>
        <p>
          Anaxly uses services from others, such as payments, email, hosting and AI providers, listed in our{' '}
          <Link href="/privacy">Privacy Policy</Link>. Their own terms apply to their services. We choose them carefully but are
          not responsible for their independent actions.
        </p>

        <h2>12. Availability and changes</h2>
        <p>
          We work to keep Anaxly available, but it is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;. It may be
          interrupted for maintenance, faults or reasons beyond our control. We may improve or change features. If we withdraw a
          paid feature you have already paid for, we will deal with it under our <Link href="/refund">Refund &amp; Cancellation Policy</Link>.
        </p>

        <h2>13. Limits on our responsibility</h2>
        <p>
          To the extent the law allows, we are not responsible for indirect or consequential losses, or for results you expected
          but did not get. Our total responsibility to you for any claim about the service is limited to the amount you paid us for
          the period in question. Nothing in these Terms limits responsibility that the law does not allow us to limit, or your
          rights as a consumer.
        </p>

        <h2>14. Ending your account</h2>
        <p>
          You can stop using Anaxly at any time, or ask us to close your account and delete your data (see our{' '}
          <Link href="/privacy">Privacy Policy</Link>). We may suspend or end your account as described in Section 8 or where the law
          requires.
        </p>

        <h2>15. Complaints and disputes</h2>
        <div className="legal-box">
          <h3>Bajrang Saran (Grievance Officer)</h3>
          <p>
            Email: <a href="mailto:support@anaxly.in">support@anaxly.in</a>
          </p>
          <p>
            We acknowledge every complaint within 48 hours and resolve it within one month. If you are not satisfied, you can
            approach the National Consumer Helpline, a consumer commission, or any other forum open to you under Indian law.
          </p>
          <p>
            These Terms are governed by the laws of India. Subject to your rights as a consumer, the courts in India have
            jurisdiction.
          </p>
        </div>

        <h2>16. Changes to these Terms</h2>
        <p>
          We may update these Terms. We will post the new version with a new date and email the account holder about important
          changes, including when Anaxly becomes a registered company. If you keep using Anaxly after the effective date, you
          accept the changes. If you do not agree, you can stop using Anaxly and contact us under our{' '}
          <Link href="/refund">Refund &amp; Cancellation Policy</Link>.
        </p>

        <h2>17. Contact</h2>
        <div className="legal-box">
          <p><strong>Anaxly, Bajrang Saran</strong></p>
          <p>Email: <a href="mailto:support@anaxly.in">support@anaxly.in</a></p>
        </div>
      </article>
    </SiteShell>
  )
}
