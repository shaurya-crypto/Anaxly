import React from 'react'
import Link from 'next/link'
import { SiteShell } from '@/site/SiteShell'
import { metaFor } from '@/site/meta'
import { JsonLd } from '@/site/JsonLd'

export const metadata = metaFor('/privacy')

const COLLECT_ROWS = [
  ['Email address; OTP (6-digit) verification status and time', 'Waitlist, sign-up, crash course and login', 'To verify ownership, reserve your seat, give access, and send service emails'],
  ['Student name, class (9–12), school board', 'Sign-up or onboarding', 'To set the right syllabus and level'],
  ['Consent record (through email verification)', 'Consent step', 'To obtain and prove parental consent'],
  ['Plan, billing cycle, referral code, and the one referral or discount code used', 'Checkout', 'To activate your plan and apply our one-code-one-use rule'],
  ['Razorpay order ID, payment ID, amount, validity dates', 'Payment', 'To confirm payment, issue receipts and keep records. We never see or store card numbers, CVV or UPI PIN'],
  ['Token and plan records', 'Using the service', 'To track what you have bought or been given'],
  ['Voice and text during lessons', 'Live tutoring', 'To let the tutor hear and reply to the student. Raw audio is not stored. If we need to send updates to parents, we store only a transcript or summary of the class'],
  ['Chalkboard notes and drawings, textbook progress, quiz and mock-exam answers', 'During and after lessons', 'To teach, mark, and build revision notes'],
  ['Photos of notebook work (optional)', 'When the student uses the camera check', 'To check working step by step'],
  ['Learning progress: topics covered, strong and weak concepts, scores', 'During lessons', 'To make the next lesson fit the student. Used only inside Anaxly'],
  ['Parent email for weekly progress summary (optional)', 'If you switch it on', 'To send the parent a summary of the child’s progress'],
  ['Device type, browser, IP address, error logs', 'Automatically', 'To keep the service secure, fix faults, and prevent misuse'],
  ['Messages you send us', 'Support and complaints', 'To reply and resolve your request'],
] as const

const PROVIDERS = [
  ['Supabase (database, login, server functions)', 'Stores waitlist, OTPs, payment orders, learning progress; access limited by row-level security'],
  ['Google Gemini API (paid service)', 'Produces tutor responses and checks homework. Google states that for paid services it does not use prompts or responses to improve its products. It logs them for a limited time to detect misuse, and may store them in any country where it has facilities'],
  ['Razorpay', 'Processes UPI, card and net-banking payments'],
  ['Brevo', 'Sends OTP emails, receipts and access emails'],
  ['Vercel', 'Hosts the website and app, and provides cookieless Web Analytics'],
] as const

const STORAGE_ROWS = [
  ['Supabase Auth cookies / storage', 'Keeps you signed in securely', 'Essential, first-party'],
  ['sessionStorage item “anaxly_ref”', 'Remembers a referral code while you browse plans on the waitlist', 'Essential, cleared when you close the tab'],
  ['Razorpay checkout cookies', 'Security and fraud prevention when the payment window opens', 'Essential, set by Razorpay'],
  ['Vercel Web Analytics', 'Counts page views and speed. Vercel says it uses no cookies and identifies visitors by a hash that resets daily', 'Aggregated, cookieless'],
  ['Analytics cookies (_clck, _clsk)', 'Understand how adults use our public pages', 'Optional, consent-based'],
] as const

const RETENTION_ROWS = [
  ['Unpaid waitlist entries', 'Until you ask us to remove them'],
  ['Account, lesson and learning data', 'While the account is active, and for 45 days after it ends. Then we delete or anonymise it'],
  ['Voice audio and notebook images', 'Raw audio is not stored. Notebook images are kept while the account is active, then deleted. Transcripts and notes stay in the account until deleted'],
  ['Payment and billing records', '8 years, as required by tax and accounting law'],
  ['Security and access logs, and related data', 'At least one year, as the DPDP Rules require, then deleted'],
  ['Parental consent records', 'While the account exists, plus 6 months'],
] as const

export default function PrivacyPolicyPage() {
  return (
    <SiteShell>
      <JsonLd path="/privacy" />
      <article className="legal">
        <p className="eyebrow">Data Protection &amp; Storage Notice</p>
        <h1>Anaxly Privacy Policy (including Cookie &amp; Storage Notice)</h1>
        <p className="legal-updated">
          Last updated: 16 December 2026 · Effective from: 16 December 2026
          <br />
          Applies to: anaxly.in, app.anaxly.in, our waitlist, crash course and checkout, and the Anaxly AI tutor
        </p>

        <h2>1. Who we are</h2>
        <p>
          Anaxly is a personal AI tutor for school students in Classes 9–12. It is operated by{' '}
          <strong>Bajrang Saran, sole proprietor, trading as Anaxly, India</strong> (&ldquo;Anaxly&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;).
          Anaxly is not a registered company or firm. When we register, we will email you and update this policy.
        </p>
        <p>
          This policy covers anaxly.in, app.anaxly.in, our waitlist, crash course and checkout, and the Anaxly tutor (lessons,
          notes, tests and related features). It explains what personal data we collect, why, who handles it, how long we keep
          it, and your choices. It also serves as our cookie and storage notice (Section 7).
        </p>

        <h2>2. Our promises</h2>
        <ul>
          <li><strong>We use student data only to teach.</strong> That includes lessons, voice, notes, progress and learning behaviour inside the tutor. We use it only to teach that student better.</li>
          <li><strong>We do not use student data for marketing,</strong> advertising profiles, or sale. We will not use a student&rsquo;s name, photo, voice, work or results in promotion without separate written consent, asked for only after the result.</li>
          <li><strong>We do not use student data to train or improve any AI model,</strong> ours or anyone else&rsquo;s. We use it only to teach that student better.</li>
          <li><strong>We never sell personal data</strong> and never show third-party advertisements.</li>
          <li><strong>We do not track students</strong> across other websites or apps.</li>
          <li><strong>We follow Indian law,</strong> including the Information Technology Act, 2000 and its SPDI Rules, 2011, and we build Anaxly to follow the Digital Personal Data Protection Act, 2023 and its Rules, 2025 as they come into force.</li>
        </ul>

        <h2>3. Students, parents and consent</h2>
        <p>Indian law treats anyone under 18 as a child.</p>
        <ul>
          <li>A parent or legal guardian must give consent before a student under 18 uses Anaxly. We prefer that the parent or guardian creates and pays for the account, and the student uses it under that account.</li>
          <li>We confirm that the person giving consent is the parent or guardian by a code sent to the parent&rsquo;s verified email. We keep a record of who consented, when and to what, through the record of their email and payment method.</li>
          <li>Consent is always given by a clear action. We never use pre-ticked boxes.</li>
          <li>A parent or guardian can view, correct or delete the child&rsquo;s data, or withdraw consent, at any time (Section 11).</li>
          <li>Students aged 18 or over give their own consent.</li>
        </ul>

        <h2>4. What we collect, and why</h2>
        <div className="legal-table-wrap">
          <table className="legal-table">
            <thead>
              <tr>
                <th>Data</th>
                <th>When</th>
                <th>Why</th>
              </tr>
            </thead>
            <tbody>
              {COLLECT_ROWS.map(([data, when, why]) => (
                <tr key={data}>
                  <td><strong>{data}</strong></td>
                  <td>{when}</td>
                  <td>{why}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          We do not collect precise location or contacts. We collect photos only when a student chooses to upload a photo of a
          question they want to ask, or of their written solution. We ask you not to type or upload any sensitive details
          (such as home address, health information or other people&rsquo;s personal details) into lessons. You may choose not to give
          some information, but then some features may not work.
        </p>

        <h2>5. How we use data, and what we never do</h2>
        <p>We use personal data to:</p>
        <ul>
          <li>1. teach, answer doubts, mark practice, and create notes and revision material;</li>
          <li>2. remember what a student finds easy or hard, so each lesson builds on the last (inside Anaxly only);</li>
          <li>3. verify accounts, process payments, apply discounts, and send receipts and service messages;</li>
          <li>4. keep Anaxly secure, fix errors, and prevent fraud or misuse;</li>
          <li>5. answer questions, requests and complaints; and</li>
          <li>6. meet legal and tax obligations.</li>
        </ul>
        <p>
          We do <strong>not</strong> use it for marketing, advertising, sale, or training AI models. We do not use a child&rsquo;s
          data to monitor the child for anything other than teaching them. We do not allow our providers to use student data for
          their own advertising or to train their models.
        </p>

        <h2>6. AI and the companies that help us</h2>
        <p>
          Lessons are delivered with AI. To make this work, a student&rsquo;s questions, answers, voice and optional notebook images
          are sent to the providers below. They process data only for us and under confidentiality and security obligations.
        </p>
        <div className="legal-table-wrap">
          <table className="legal-table">
            <thead>
              <tr>
                <th>Provider</th>
                <th>What it does for us</th>
              </tr>
            </thead>
            <tbody>
              {PROVIDERS.map(([provider, what]) => (
                <tr key={provider}>
                  <td><strong>{provider}</strong></td>
                  <td>{what}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          AI can make mistakes. Please check important answers with your teacher or textbook. We may also share data when the
          law, a court or a government authority requires it. If Anaxly is ever transferred to another owner or company, your data
          may go with it, and the new owner must honour this policy.
        </p>
        <p>
          <strong>Voice and camera.</strong> The tutor listens only during a lesson that the student starts. Camera access is used
          only when the student chooses the notebook check. Students and parents can turn off microphone or camera access in their
          device settings at any time, though some features will then not work.
        </p>

        <h2 id="cookies">7. Cookies and browser storage</h2>
        <p>
          We keep browser storage minimal. We do not use third-party advertising cookies or cross-site behavioural tracking. Full
          details are also available on our dedicated <Link href="/cookies">Cookie Notice</Link> page.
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
              {STORAGE_ROWS.map(([what, purpose, type]) => (
                <tr key={what}>
                  <td><strong>{what}</strong></td>
                  <td>{purpose}</td>
                  <td>{type}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          You can clear or block cookies and site storage in your browser settings. If you block essential storage or Razorpay
          cookies, login or checkout may not work.
        </p>

        <h2>8. How long we keep data</h2>
        <div className="legal-table-wrap">
          <table className="legal-table">
            <thead>
              <tr>
                <th>Data</th>
                <th>How long</th>
              </tr>
            </thead>
            <tbody>
              {RETENTION_ROWS.map(([data, howLong]) => (
                <tr key={data}>
                  <td><strong>{data}</strong></td>
                  <td>{howLong}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          When you or your parent asks us to delete data, we remove your profile and learning content from active use within 7
          business days. We must still keep certain records and logs that the law requires, for the periods above, and then
          delete them.
        </p>

        <h2>9. Security and data breaches</h2>
        <p>
          We use reasonable safeguards: encrypted connections, access controls, row-level database security, limited staff access,
          logs, backups, and providers that follow recognised security standards. No online service is completely secure. If a
          breach affects your data, we will tell you without delay, with what happened, the likely effect, what we are doing,
          and what you can do. We will also report it to the Data Protection Board of India within the time the law requires.
        </p>

        <h2>10. Where data is stored</h2>
        <p>
          Some providers may store or process data outside India. We use only providers bound by confidentiality and security
          duties, and we follow any limits that Indian law sets on transfers.
        </p>

        <h2>11. Your rights and how to use them</h2>
        <p>You, or a parent or guardian for a student under 18, can:</p>
        <ul>
          <li>ask what personal data we hold, how we use it, and who we have shared it with;</li>
          <li>ask us to correct, complete or update it;</li>
          <li>ask us to delete it;</li>
          <li>withdraw consent at any time, as easily as it was given, by emailing <a href="mailto:support@anaxly.in">support@anaxly.in</a>. Withdrawing may stop some features;</li>
          <li>nominate someone to exercise your rights if you die or cannot act; and</li>
          <li>make a complaint (Section 12).</li>
        </ul>
        <p>
          Send requests from the email address on the account, and tell us the email or student name so we can find the account.
          We may ask for proof of identity, and for students under 18, proof that you are the parent or guardian. We act on
          requests within 7 business days where we can, and always within one month.
        </p>

        <h2>12. Grievance Officer and complaints</h2>
        <div className="legal-box">
          <h3>Bajrang Saran (Grievance Officer)</h3>
          <p>
            Email: <a href="mailto:support@anaxly.in">support@anaxly.in</a>
          </p>
          <p>
            You can also contact us with any question about how we process your data at the email above. We acknowledge every
            complaint within 48 hours and resolve it within one month. If you are not satisfied, you may complain to the Data
            Protection Board of India after trying us first, or approach a consumer commission.
          </p>
          <p>
            This notice is in English. On request, we will provide it in Hindi or another language listed in the Eighth Schedule to
            the Constitution.
          </p>
        </div>

        <h2>13. Changes to this policy</h2>
        <p>
          We will post any new version here with a new date. Earlier versions are available on request. For important changes,
          including when Anaxly becomes a registered company, we will email the account holder, and we will ask for fresh consent
          where the law requires it.
        </p>

        <h2>14. Contact</h2>
        <div className="legal-box">
          <p><strong>Anaxly, Bajrang Saran</strong></p>
          <p>Email: <a href="mailto:support@anaxly.in">support@anaxly.in</a></p>
        </div>
      </article>
    </SiteShell>
  )
}
