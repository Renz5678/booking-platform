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
                2. Emergency &amp; Crisis Support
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
                3. Booking &amp; Manual Payment Verification
              </h2>
              <p className="mt-3">
                When you submit a booking request, your selected time slot is
                reserved with status <strong className="text-primary">Pending Payment</strong>.
                Complete your GCash payment to the counselor details shown on
                your booking page and upload proof of payment. Your counselor
                verifies the receipt and confirms the session.
              </p>
            </section>

            <section>
              <h2 className="font-serif text-2xl text-primary">
                4. Rescheduling &amp; Cancellations
              </h2>
              <p className="mt-3">
                You may request to reschedule or cancel a session directly from
                your client dashboard before the scheduled start time. Refunds
                for verified manual payments are coordinated directly with your
                counselor and our care desk.
              </p>
            </section>

            <section>
              <h2 className="font-serif text-2xl text-primary">
                5. Privacy &amp; Confidentiality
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
                for full details.
              </p>
            </section>

            <section>
              <h2 className="font-serif text-2xl text-primary">
                6. Contact
              </h2>
              <p className="mt-3">
                For questions about these terms or assistance with a booking,
                email{" "}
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
                .
              </p>
            </section>
          </div>
        </article>
      </div>
    </div>
  );
}
