import Link from "next/link";
import { site } from "@/data/site";

export const metadata = {
  title: "Privacy Policy",
  description: "Privacy policy in compliance with the Philippines Data Privacy Act (RA 10173).",
};

export default function PrivacyPolicyPage() {
  return (
    <div className="max-w-4xl mx-auto px-4 py-16">
      <Link href="/" className="inline-flex min-h-[44px] sm:min-h-[32px] items-center gap-2 text-secondary hover:underline mb-8 font-label-lg">
        <span className="material-symbols-outlined text-[20px]">arrow_back</span> Back to Home
      </Link>
      
      <div className="bg-surface-bright border border-outline-variant p-8 md:p-12 rounded-[4px]">
        <h1 className="font-headline-xl text-primary mb-4">Privacy Policy</h1>
        <p className="font-body-md text-on-surface-variant mb-8">
          Last updated: December 2026
        </p>

        <div className="space-y-8 font-body-md text-on-surface leading-relaxed">
          <section>
            <p>
              At Alaga, accessible from our platform, one of our main priorities is the privacy of our users. 
              This Privacy Policy document contains types of information that is collected and recorded by Alaga 
              and how we use it, in compliance with the Data Privacy Act of 2012 (Republic Act No. 10173) of the Philippines.
            </p>
          </section>

          <section>
            <h2 className="font-headline-md text-primary mb-3">1. Information We Collect</h2>
            <p className="mb-2">We collect information that you provide directly to us when you use our platform:</p>
            <ul className="list-disc pl-6 space-y-2">
              <li><strong>Personal Information:</strong> Name, email address, password, and contact details provided during registration.</li>
              <li><strong>Health and Sensitive Information:</strong> Intake form answers, concern categories, counselor notes, and session schedules.</li>
              <li><strong>Financial Information:</strong> Manual GCash or bank transfer reference numbers and uploaded payment receipt images verified directly by your counselor.</li>
              <li><strong>Technical Information:</strong> Log files, IP addresses, browser types, and device information automatically collected when accessing the platform.</li>
            </ul>
          </section>

          <section>
            <h2 className="font-headline-md text-primary mb-3">2. How We Use Your Information</h2>
            <p className="mb-2">We use the collected information for various purposes, including to:</p>
            <ul className="list-disc pl-6 space-y-2">
              <li>Provide, operate, and maintain our counseling platform.</li>
              <li>Facilitate the booking, scheduling, and execution of therapy sessions.</li>
              <li>Process payments and provide transaction receipts.</li>
              <li>Communicate with you regarding updates, reminders, and platform changes.</li>
              <li>Improve platform performance and user experience.</li>
              <li>Comply with legal obligations and enforce our terms of service.</li>
            </ul>
          </section>

          <section>
            <h2 className="font-headline-md text-primary mb-3">3. Data Retention</h2>
            <p>
              We will retain your personal information only for as long as is necessary for the purposes set out 
              in this Privacy Policy. We will retain and use your information to the extent necessary to comply 
              with our legal obligations, resolve disputes, and enforce our policies. Health and session-related 
              records will be securely retained according to professional ethical guidelines and standard 
              healthcare retention laws.
            </p>
          </section>

          <section>
            <h2 className="font-headline-md text-primary mb-3">4. Your Rights as a Data Subject</h2>
            <p className="mb-2">Under RA 10173, you have the following rights concerning your personal data:</p>
            <ul className="list-disc pl-6 space-y-2">
              <li><strong>Right to be Informed:</strong> To know whether personal data pertaining to you is being processed.</li>
              <li><strong>Right to Access:</strong> To request copies of your personal data.</li>
              <li><strong>Right to Object:</strong> To object to the processing of your personal data.</li>
              <li><strong>Right to Erasure or Blocking:</strong> To suspend, withdraw, or order the blocking, removal, or destruction of your personal data.</li>
              <li><strong>Right to Damages:</strong> To be indemnified for any damages sustained due to inaccurate, incomplete, or unlawful processing.</li>
              <li><strong>Right to Rectification:</strong> To dispute inaccuracy or error in the personal data and have us correct it.</li>
              <li><strong>Right to Data Portability:</strong> To obtain a copy of your data in an electronic or structured format.</li>
            </ul>
          </section>

          <section>
            <h2 className="font-headline-md text-primary mb-3">5. Security Measures</h2>
            <p>
              We implement robust organizational, physical, and technical security measures to protect your data 
              from unauthorized access, accidental loss, or destruction. We utilize industry-standard encryption, 
              secure server hosting, and strict access controls. Only authorized personnel and your matched 
              counselor have access to your sensitive health information.
            </p>
          </section>

          <section>
            <h2 className="font-headline-md text-primary mb-3">6. Cookies &amp; Local Storage</h2>
            <p className="mb-2">
              Alaga uses only strictly necessary cookies and browser storage to keep your account signed in
              and protect forms against abuse. We do not use advertising or cross-site tracking cookies.
            </p>
            <ul className="list-disc pl-6 space-y-2">
              <li><strong><code>access_token</code> and <code>refresh_token</code> (HttpOnly cookies):</strong> Maintain your authenticated session securely.</li>
              <li><strong><code>oauth_state_nonce</code> (HttpOnly cookie):</strong> Protects Google Calendar connection requests against CSRF attacks.</li>
              <li><strong><code>alaga_has_session</code> (localStorage):</strong> Stores a boolean flag so the app knows whether to refresh your session across tabs.</li>
            </ul>
          </section>

          <section>
            <h2 className="font-headline-md text-primary mb-3">7. Third-Party Service Providers</h2>
            <p className="mb-2">
              We share the minimum data required with trusted infrastructure providers that operate Alaga:
            </p>
            <ul className="list-disc pl-6 space-y-2">
              <li><strong>Google Workspace &amp; APIs:</strong> Google Calendar and Google Meet for scheduling and video sessions, Gmail API for transactional emails, and reCAPTCHA v3 for spam and bot protection.</li>
              <li><strong>Sentry:</strong> Error and reliability monitoring. Sensitive query parameters, cookies, and authorization headers are scrubbed before events leave the app.</li>
              <li><strong>Hosting &amp; Database Providers:</strong> Vercel (web frontend), Render (API and background workers), PostgreSQL (data storage), and Redis (rate limiting and job scheduling).</li>
            </ul>
          </section>

          <section>
            <h2 className="font-headline-md text-primary mb-3">8. Age Requirement</h2>
            <p>
              Alaga is intended for adults aged 18 and older. We do not knowingly collect personal or health
              information directly from minors without verifiable parent or legal guardian consent. If you believe
              a minor has submitted data to Alaga, contact us so we can remove it promptly.
            </p>
          </section>

          <section>
            <h2 className="font-headline-md text-primary mb-3">9. Data Deletion &amp; Contact Us</h2>
            <p>
              If you have questions about this Privacy Policy or wish to request a copy, correction, or deletion
              of your account and personal data under RA 10173, contact our Data Protection Officer (DPO) at:
            </p>
            <div className="mt-4 p-4 bg-surface-container-low border border-outline-variant rounded-[4px] inline-block space-y-1">
              <p><strong>Operator:</strong> Alaga Counseling</p>
              <p><strong>DPO Email:</strong> <a href={`mailto:${site.email}`} className="text-secondary underline">{site.email}</a></p>
              <p><strong>Support Email:</strong> <a href={`mailto:${site.email}`} className="text-secondary underline">{site.email}</a></p>
              <p><strong>Location:</strong> Manila, Philippines</p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
