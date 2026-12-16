'use client'

import Link from 'next/link'

const UPDATED = '16 December 2026'
const CONTACT = 'support@anaxly.in'
const Mail = () => <a href={`mailto:${CONTACT}`}>{CONTACT}</a>

function Shell({ title, tag, children }: { title: string; tag: string; children: React.ReactNode }) {
  return (
    <article className="legal">
      <p className="eyebrow">{tag}</p>
      <h1>{title}</h1>
      <p className="legal-updated">Last updated: {UPDATED} · Effective from: {UPDATED}</p>
      {children}
    </article>
  )
}

export function Refund() {
  return (
    <Shell title="Anaxly Refund &amp; Cancellation Policy" tag="Payments &amp; Consumer Protection">
      <h2>1. About this policy</h2>
      <p>
        This policy applies to plans and courses bought on <Link href="/">anaxly.in</Link> from Anaxly, operated by{' '}
        <strong>Bajrang Saran, sole proprietor, trading as Anaxly, India</strong>. Anaxly is not a registered company or firm.
        It forms part of our <Link href="/terms">Terms &amp; Conditions</Link>. Refunds are requested by the parent, guardian or
        adult account holder who paid.
      </p>

      <h2>2. 7-day refund window</h2>
      <p>
        You may ask for a full refund within <strong>7 calendar days</strong> of your first payment for any paid plan (Scholar,
        Topper Pro, Mastery Infinity) or the 60-Day Crash Course, if either of these is true:
      </p>
      <ul>
        <li>fewer than <strong>2 live classes</strong> have been attended in that period; or</li>
        <li>a technical problem on our platform stopped you from joining your classes, and our support team could not fix it within <strong>48 hours</strong> of your report.</li>
      </ul>
      <p>A class counts as attended if the student joined for more than 5 minutes.</p>

      <h2>3. If we let you down: replacement, credit, refund</h2>
      <p>
        This applies even after the 7-day window. If a paid class or feature fails because of us (for example, a technical fault
        on our side, a cancelled class, or a batch we do not run), we will:
      </p>
      <ul>
        <li>1. give you a <strong>replacement class</strong> or fix the feature within 7 days; or, if that cannot be done,</li>
        <li>2. give you <strong>credit</strong> (extra days or tokens) for the missed part, if you prefer; or</li>
        <li>3. <strong>refund the unused part</strong> of what you paid, calculated in proportion to the unused period or classes.</li>
      </ul>
      <p>
        If we withdraw a paid feature you have already paid for, we will refund the unused part. In every case where a refund is
        due, we will pay it within 30 days of your request.
      </p>

      <h2>4. What is not refundable</h2>
      <ul>
        <li>Requests made after the 7-day window, or after 2 or more live classes have been attended, unless Section 3 applies.</li>
        <li>Accounts we close for a serious or repeated breach of our Terms (such as abusing referral or promo codes, or fraud), after we have told you why and given you a chance to reply.</li>
        <li>Promotional discounts and referral credits have no cash value and are not refunded separately. A refund is of the amount you actually paid.</li>
      </ul>
      <p>We do not charge any cancellation fee.</p>

      <h2>5. Failed or duplicate payments</h2>
      <p>
        If money leaves your bank account or UPI but your payment fails, or you are charged twice for the same order, the amount
        is reversed automatically. For card payments, the RBI limit for this reversal is up to 5 days. UPI reversals are usually
        faster. If you have not received the reversal after 7 days, email us at <Mail /> with the payment details. We will check
        with Razorpay and, once we confirm a duplicate, refund the extra amount in full.
      </p>

      <h2>6. Cancellations</h2>
      <p>
        Anaxly plans are one-time payments with <strong>no auto-renewal</strong>. We will never charge you automatically at the end
        of a month, year or 60-day course, so there is nothing to cancel. You can ask us at any time to remove you from the free
        waitlist or to close your account (see our <Link href="/privacy">Privacy Policy</Link>).
      </p>

      <h2>7. How to ask for a refund, and how long it takes</h2>
      <div className="legal-box">
        <ul>
          <li>1. Email <Mail /> from the registered email address with your Razorpay Payment ID or Order ID and a short reason.</li>
          <li>2. We will reply within 48 hours and tell you if we need anything else.</li>
          <li>3. Approved refunds are started within <strong>2 business days</strong> and returned to your original payment method (UPI, card or bank account) within <strong>5–7 business days</strong>, depending on your bank. If GST was charged, it is refunded with the amount.</li>
        </ul>
      </div>

      <h2>8. Complaints</h2>
      <div className="legal-box">
        <h3>Bajrang Saran (Grievance Officer)</h3>
        <p>Email: <Mail /></p>
        <p>
          We acknowledge every complaint within 48 hours and resolve it within one month. If you are not satisfied, you can
          approach the National Consumer Helpline, a consumer commission, or any other forum open to you under Indian law. Nothing
          in this policy limits your rights under the Consumer Protection Act, 2019.
        </p>
      </div>

      <h2>9. Changes to this policy</h2>
      <p>
        We may update this policy. A change will not apply to a plan you have already bought. We will post the new version with a
        new date and email the account holder about important changes, including when Anaxly becomes a registered company.
      </p>

      <h2>10. Contact</h2>
      <div className="legal-box">
        <p><strong>Anaxly, Bajrang Saran</strong></p>
        <p>Email: <Mail /></p>
      </div>
    </Shell>
  )
}

export function Cookies() {
  return (
    <Shell title="Cookie &amp; Storage Notice" tag="Cookies &amp; Browser Storage">
      <h2>1. Minimal storage by design</h2>
      <p>
        We keep browser storage minimal. We do <strong>not</strong> use third-party advertising cookies or cross-site behavioural
        tracking. Complete data governance details live in our <Link href="/privacy#cookies">Privacy Policy (Section 7)</Link>.
      </p>

      <div className="legal-table-wrap">
        <table className="legal-table">
          <thead>
            <tr>
              <th>What</th>
              <th>Purpose</th>
              <th>Type</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>Supabase Auth cookies / storage</strong></td>
              <td>Keeps you signed in securely</td>
              <td>Essential, first-party</td>
            </tr>
            <tr>
              <td><strong>sessionStorage item &ldquo;anaxly_ref&rdquo;</strong></td>
              <td>Remembers a referral code while you browse plans on the waitlist</td>
              <td>Essential, cleared when you close the tab</td>
            </tr>
            <tr>
              <td><strong>Razorpay checkout cookies</strong></td>
              <td>Security and fraud prevention when the payment window opens</td>
              <td>Essential, set by Razorpay</td>
            </tr>
            <tr>
              <td><strong>Vercel Web Analytics</strong></td>
              <td>Counts page views and speed without cookies using a daily resetting hash</td>
              <td>Aggregated, cookieless</td>
            </tr>
            <tr>
              <td><strong>Analytics cookies (_clck, _clsk)</strong></td>
              <td>Understand how adults use our public pages</td>
              <td>Optional, consent-based</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2>2. Managing cookies and site storage</h2>
      <p>
        You can clear or block cookies and site storage anytime through your browser settings or via the cookie banner. If you
        block essential storage or Razorpay cookies, login or checkout may not work.
      </p>

      <h2>3. Grievance &amp; Contact</h2>
      <div className="legal-box">
        <p><strong>Bajrang Saran (Grievance Officer), Anaxly</strong></p>
        <p>Email: <Mail /></p>
      </div>
    </Shell>
  )
}
