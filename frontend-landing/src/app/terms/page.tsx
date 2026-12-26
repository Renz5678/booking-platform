import type { Metadata } from "next";
import Link from "next/link";
import { site } from "@/data/site";

export const metadata: Metadata = {
  title: "Terms of Service",
  description:
    "Terms of Service for using the Alaga online counseling booking platform.",
};

export default function TermsOfServicePage() {
  return (
    <div className="bg-background py-14 sm:py-20">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
        <div className="mb-6">
          <Link
            href="/"
            className="inline-flex min-h-[44px] sm:min-h-[32px] items-center gap-1.5 text-sm font-medium text-secondary hover:underline"
          >
            <span
              aria-hidden="true"
              className="material-symbols-outlined text-[18px]"
            >
              arrow_back
            </span>
            <span>Back to Home</span>
          </Link>
        </div>

        <article className="rounded-[4px] border border-outline-variant bg-surface-bright p-7 sm:p-12">
          <header className="border-b border-outline-variant pb-7">
            <h1 className="font-serif text-headline-xl text-primary">
              Terms of Service
            </h1>
            <p className="mt-3 text-sm text-on-surface-variant">
              Effective December 2026
            </p>
          </header>

          <div className="mt-8 space-y-8 text-sm leading-relaxed text-on-surface-variant sm:text-base">
            <section>
              <h2 className="font-serif text-2xl text-primary">
                1. Platform Role
              </h2>
              <p className="mt-3">
                {site.name} provides a scheduling and intake platform that
                connects clients with independent, PRC-licensed counselors and
                psychologists in the Philippines. Counseling services are
                delivered directly by the selected practitioner.
              </p>
            </section>

            <section>
              <h2 className="font-serif text-2xl text-primary">
                2. Eligibility &amp; Age Requirement
              </h2>
              <p className="mt-3">
                You must be at least 18 years old to create an account and book
                sessions independently on {site.name}. Care for minors requires
                direct arrangement by a parent or legal guardian with a licensed
                practitioner outside this self-service booking flow.
              </p>
            </section>

            <section>
              <h2 className="font-serif text-2xl text-primary">
                3. Emergency &amp; Crisis Support
              </h2>
              <p className="mt-3">
                {site.name} is not an emergency service. If you are in immediate
                danger or experiencing a mental health crisis, call the National
                Center for Mental Health (NCMH) crisis hotline at{" "}
                <a
                  href={`tel:${site.hotline}`}
                  className="font-semibold text-secondary underline"
                >
                  {site.hotline}
                </a>{" "}
                or visit your nearest emergency room.
              </p>
            </section>

            <section>
              <h2 className="font-serif text-2xl text-primary">
                4. Booking, Manual Payment &amp; Verification
              </h2>
              <p className="mt-3">
                Sessions are priced at a flat rate of{" "}
                <strong className="text-primary">&#8369;1,500 per hour</strong>{" "}
                with no hidden platform fees. When you submit a booking request,
                your slot is held for 60 minutes with status{" "}
                <strong className="text-primary">Pending Payment</strong>.
                Complete your GCash or bank transfer using the counselor details
                shown on your booking page and upload proof of payment. Unpaid
                bookings without uploaded proof are cancelled automatically
                after 60 minutes. Your counselor verifies the receipt and
                confirms the session.
              </p>
            </section>

            <section>
              <h2 className="font-serif text-2xl text-primary">
                5. Rescheduling, Cancellations &amp; Refund Policy
              </h2>
              <ul className="mt-3 list-disc space-y-2 pl-6">
                <li>
                  <strong className="text-primary">Client cancellations (24+ hours before start):</strong>{" "}
                  Eligible for a full refund. Manual GCash/bank refunds are
                  coordinated with your counselor and processed within 3–7
                  business days.
                </li>
                <li>
                  <strong className="text-primary">Client cancellations (under 24 hours before start):</strong>{" "}
                  Processed without a refund to respect the counselor&rsquo;s
                  reserved time.
                </li>
                <li>
                  <strong className="text-primary">Rescheduling:</strong>{" "}
                  Confirmed sessions may be rescheduled up to 24 hours before
                  the scheduled start time and must keep the same session
                  duration.
                </li>
                <li>
                  <strong className="text-primary">Started or past sessions:</strong>{" "}
                  Confirmed sessions cannot be cancelled or rescheduled once the
                  start time has passed.
                </li>
                <li>
                  <strong className="text-primary">Counselor-initiated cancellations:</strong>{" "}
                  Always eligible for a full refund regardless of timing.
                </li>
              </ul>
            </section>

            <section>
              <h2 className="font-serif text-2xl text-primary">
                6. Privacy &amp; Confidentiality
              </h2>
              <p className="mt-3">
                All personal information, intake forms, and payment proofs are
                handled in accordance with the Philippine Data Privacy Act of
                2012 ({site.privacyLaw}). Read our{" "}
                <Link
                  href="/privacy-policy"
                  className="font-semibold text-secondary underline"
                >
                  Privacy Policy
                </Link>{" "}
                for full details, including cookies, third-party providers, and
                data deletion requests.
              </p>
            </section>

            <section>
              <h2 className="font-serif text-2xl text-primary">
                7. Business Details &amp; Contact
              </h2>
              <p className="mt-3">
                {site.name} Counseling operates online from Manila, Philippines.
                For booking assistance, refund inquiries, or questions about
                these terms, email{" "}
                <a
                  href={`mailto:${site.email}`}
                  className="font-semibold text-secondary underline"
                >
                  {site.email}
                </a>{" "}
                or visit our{" "}
                <Link
                  href="/contact"
                  className="font-semibold text-secondary underline"
                >
                  Contact page
                </Link>
                . For privacy or data deletion requests, email{" "}
                <a
                  href={`mailto:${site.email}`}
                  className="font-semibold text-secondary underline"
                >
                  {site.email}
                </a>
                .
              </p>
            </section>
          </div>
        </article>
      </div>
    </div>
  );
}
