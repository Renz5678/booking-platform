"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import "./globals.css";
import { hostGrotesk, zodiak } from "./fonts";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en" className={`${hostGrotesk.variable} ${zodiak.variable}`}>
      <body className="flex min-h-screen flex-col items-center justify-center bg-background px-4 text-center text-text-primary">
        <div className="max-w-md space-y-4 rounded-[4px] border border-outline-variant bg-surface-bright p-8">
          <h1 className="font-serif text-2xl font-medium">
            Something went wrong
          </h1>
          <p className="text-sm text-text-secondary">
            An unexpected error interrupted this page. You can try loading it
            again or return home.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => reset()}
              className="inline-flex min-h-[44px] items-center rounded-full bg-primary px-6 py-2.5 text-sm font-semibold text-on-primary hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
            >
              Try again
            </button>
            <button
              type="button"
              onClick={() => {
                window.location.href = "/";
              }}
              className="inline-flex min-h-[44px] items-center rounded-full border border-outline-variant bg-surface-bright px-6 py-2.5 text-sm font-semibold text-text-primary hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
            >
              Go home
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
