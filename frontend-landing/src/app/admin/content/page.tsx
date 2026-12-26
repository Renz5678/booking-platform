"use client";

import { useEffect, useState } from "react";
import ProtectedRoute from "@/components/auth/ProtectedRoute";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { api, ApiError } from "@/lib/api";
import { invalidateSiteContentCache } from "@/lib/content";

interface QuoteItem {
  text: string;
  author: string;
}

interface FaqItem {
  question: string;
  answer: string;
}

function normalizeQuotes(
  parsed: unknown
): Array<{ text: string; author: string }> {
  if (!Array.isArray(parsed)) return [];
  return parsed.map(
    (q: { quote?: string; text?: string; author?: string }) => ({
      text: q?.text || q?.quote || "",
      author: q?.author || "",
    })
  );
}

function normalizeFaqs(
  parsed: unknown
): Array<{ question: string; answer: string }> {
  if (!Array.isArray(parsed)) return [];
  return parsed.map(
    (f: {
      q?: string;
      a?: string;
      question?: string;
      answer?: string;
    }) => ({
      question: f?.question || f?.q || "",
      answer: f?.answer || f?.a || "",
    })
  );
}

export default function AdminContentPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [rawMode, setRawMode] = useState(false);

  const [quotes, setQuotes] = useState<QuoteItem[]>([]);
  const [faqs, setFaqs] = useState<FaqItem[]>([]);
  const [crisisText, setCrisisText] = useState("");

  const [rawQuotes, setRawQuotes] = useState("[]");
  const [rawFaqs, setRawFaqs] = useState("[]");

  useEffect(() => {
    if (user?.role !== "admin") return;
    let active = true;
    api
      .get<
        | Array<{ key: string; value: string }>
        | { items?: Array<{ key: string; value: string }> }
      >("/admin/content")
      .then((res) => {
        if (!active) return;
        const items = Array.isArray(res) ? res : res?.items || [];

        const qBlock =
          items.find((i) => i.key === "quotes") ||
          items.find((i) => i.key === "homepage_quotes");
        if (qBlock) {
          setRawQuotes(qBlock.value);
          try {
            const parsed = JSON.parse(qBlock.value);
            if (Array.isArray(parsed)) {
              setQuotes(normalizeQuotes(parsed));
            }
          } catch {
            // keep empty
          }
        }

        const fBlock =
          items.find((i) => i.key === "faq") ||
          items.find((i) => i.key === "faq_entries");
        if (fBlock) {
          setRawFaqs(fBlock.value);
          try {
            const parsed = JSON.parse(fBlock.value);
            if (Array.isArray(parsed)) {
              setFaqs(normalizeFaqs(parsed));
            }
          } catch {
            // keep empty
          }
        }

        const cBlock =
          items.find((i) => i.key === "crisis_banner") ||
          items.find((i) => i.key === "crisis_banner_text");
        if (cBlock) setCrisisText(cBlock.value);
      })
      .catch(() => {
        if (active) toast.error("Unable to load site content.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.role, toast]);

  const saveContentKey = async (key: string, value: string) => {
    if (key === "crisis_banner" && value.trim().length > 0 && !value.includes("1553")) {
      toast.error(
        "Crisis banner text must include the 1553 hotline number."
      );
      return;
    }
    if ((key === "quotes" || key === "faq") && rawMode) {
      try {
        const parsed = JSON.parse(value);
        if (!Array.isArray(parsed)) {
          toast.error("JSON must be an array.");
          return;
        }
      } catch {
        toast.error("Invalid JSON syntax — fix before saving.");
        return;
      }
    }
    setSavingKey(key);
    try {
      await api.put(`/admin/content/${key}`, { value });
      invalidateSiteContentCache();
      toast.success(`Updated ${key.replace(/_/g, " ")}.`);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : `Failed to save ${key}.`;
      toast.error(msg);
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <ProtectedRoute allowedRoles={["admin"]}>
      <DashboardLayout role="admin">
        <div className="space-y-8">
          <div>
            <h1 className="font-serif text-headline-lg text-text-primary">
              Site Content
            </h1>
            <p className="mt-1 text-sm text-text-secondary">
              Edit homepage quotes, FAQ entries, and the crisis banner notice.
            </p>
          </div>

          {loading ? (
            <div className="h-64 animate-pulse rounded-[4px] border border-outline-variant bg-surface-bright" />
          ) : (
            <div className="space-y-6">
              {/* Crisis Banner */}
              <section className="rounded-[4px] border border-outline-variant bg-surface-bright p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-serif text-xl font-medium text-text-primary">
                    Crisis Banner Text
                  </h2>
                  <button
                    type="button"
                    disabled={savingKey === "crisis_banner"}
                    onClick={() =>
                      saveContentKey("crisis_banner", crisisText)
                    }
                    className="min-h-[44px] sm:min-h-[36px] rounded-full bg-primary px-5 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-50"
                  >
                    {savingKey === "crisis_banner" ? "Saving…" : "Save Banner"}
                  </button>
                </div>
                <div>
                  <label
                    htmlFor="crisis-banner-text"
                    className="block text-xs font-semibold text-text-primary mb-1.5"
                  >
                    Banner message (must include 1553)
                  </label>
                  <textarea
                    id="crisis-banner-text"
                    rows={2}
                    value={crisisText}
                    onChange={(e) => setCrisisText(e.target.value)}
                    placeholder="In immediate crisis? Call NCMH 1553 or 0917-899-8727 (24/7)."
                    className="w-full rounded-[4px] border border-outline-variant bg-background px-4 py-2.5 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                  />
                </div>
              </section>

              {/* Homepage Quotes */}
              <section className="rounded-[4px] border border-outline-variant bg-surface-bright p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-serif text-xl font-medium text-text-primary">
                    Homepage Quotes
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    {!rawMode && (
                      <button
                        type="button"
                        onClick={() =>
                          setQuotes((prev) => [
                            ...prev,
                            { text: "", author: "" },
                          ])
                        }
                        className="min-h-[44px] sm:min-h-[36px] rounded-full border border-outline-variant bg-surface-bright px-4 py-2 text-xs font-semibold text-text-primary hover:bg-surface-muted"
                      >
                        Add Quote
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={savingKey === "quotes"}
                      onClick={() =>
                        saveContentKey(
                          "quotes",
                          rawMode
                            ? rawQuotes
                            : JSON.stringify(
                                quotes.map((q) => ({
                                  text: q.text,
                                  author: q.author,
                                }))
                              )
                        )
                      }
                      className="min-h-[44px] sm:min-h-[36px] rounded-full bg-primary px-5 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-50"
                    >
                      {savingKey === "quotes" ? "Saving…" : "Save Quotes"}
                    </button>
                  </div>
                </div>

                {rawMode ? (
                  <div>
                    <label
                      htmlFor="raw-quotes-json"
                      className="block text-xs font-semibold text-text-primary mb-1.5"
                    >
                      Quotes JSON
                    </label>
                    <textarea
                      id="raw-quotes-json"
                      rows={8}
                      value={rawQuotes}
                      onChange={(e) => setRawQuotes(e.target.value)}
                      className="w-full rounded-[4px] border border-outline-variant bg-background p-4 font-mono text-xs text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                    />
                  </div>
                ) : quotes.length === 0 ? (
                  <p className="text-sm text-text-muted">
                    No custom quotes configured (defaults are shown on the
                    homepage).
                  </p>
                ) : (
                  <div className="space-y-3">
                    {quotes.map((q, idx) => (
                      <div
                        key={idx}
                        className="rounded-[4px] border border-outline-variant bg-background p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-text-muted">
                            Quote {idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setQuotes((prev) =>
                                prev.filter((_, i) => i !== idx)
                              )
                            }
                            className="inline-flex min-h-[44px] sm:min-h-[28px] items-center px-1 text-xs font-semibold text-status-danger underline"
                          >
                            Remove
                          </button>
                        </div>
                        <div>
                          <label
                            htmlFor={`quote-text-${idx}`}
                            className="block text-xs font-semibold text-text-primary mb-1"
                          >
                            Quote text
                          </label>
                          <textarea
                            id={`quote-text-${idx}`}
                            rows={2}
                            value={q.text}
                            onChange={(e) =>
                              setQuotes((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? { ...item, text: e.target.value }
                                    : item
                                )
                              )
                            }
                            placeholder="Quote text…"
                            className="w-full rounded-[4px] border border-outline-variant bg-surface-bright px-3.5 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor={`quote-author-${idx}`}
                            className="block text-xs font-semibold text-text-primary mb-1"
                          >
                            Author / attribution
                          </label>
                          <input
                            id={`quote-author-${idx}`}
                            type="text"
                            value={q.author}
                            onChange={(e) =>
                              setQuotes((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? { ...item, author: e.target.value }
                                    : item
                                )
                              )
                            }
                            placeholder="Author / attribution"
                            className="w-full rounded-[4px] border border-outline-variant bg-surface-bright px-3.5 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* FAQ Entries */}
              <section className="rounded-[4px] border border-outline-variant bg-surface-bright p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-serif text-xl font-medium text-text-primary">
                    FAQ Entries
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    {!rawMode && (
                      <button
                        type="button"
                        onClick={() =>
                          setFaqs((prev) => [
                            ...prev,
                            { question: "", answer: "" },
                          ])
                        }
                        className="min-h-[44px] sm:min-h-[36px] rounded-full border border-outline-variant bg-surface-bright px-4 py-2 text-xs font-semibold text-text-primary hover:bg-surface-muted"
                      >
                        Add FAQ
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={savingKey === "faq"}
                      onClick={() =>
                        saveContentKey(
                          "faq",
                          rawMode
                            ? rawFaqs
                            : JSON.stringify(
                                faqs.map((f) => ({
                                  q: f.question,
                                  a: f.answer,
                                }))
                              )
                        )
                      }
                      className="min-h-[44px] sm:min-h-[36px] rounded-full bg-primary px-5 py-2 text-xs font-semibold text-on-primary hover:bg-primary-hover disabled:opacity-50"
                    >
                      {savingKey === "faq" ? "Saving…" : "Save FAQs"}
                    </button>
                  </div>
                </div>

                {rawMode ? (
                  <div>
                    <label
                      htmlFor="raw-faq-json"
                      className="block text-xs font-semibold text-text-primary mb-1.5"
                    >
                      FAQ JSON
                    </label>
                    <textarea
                      id="raw-faq-json"
                      rows={10}
                      value={rawFaqs}
                      onChange={(e) => setRawFaqs(e.target.value)}
                      className="w-full rounded-[4px] border border-outline-variant bg-background p-4 font-mono text-xs text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                    />
                  </div>
                ) : faqs.length === 0 ? (
                  <p className="text-sm text-text-muted">
                    No custom FAQ entries configured (defaults are shown on
                    /faq).
                  </p>
                ) : (
                  <div className="space-y-3">
                    {faqs.map((faq, idx) => (
                      <div
                        key={idx}
                        className="rounded-[4px] border border-outline-variant bg-background p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-text-muted">
                            FAQ {idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setFaqs((prev) =>
                                prev.filter((_, i) => i !== idx)
                              )
                            }
                            className="inline-flex min-h-[44px] sm:min-h-[28px] items-center px-1 text-xs font-semibold text-status-danger underline"
                          >
                            Remove
                          </button>
                        </div>
                        <div>
                          <label
                            htmlFor={`faq-question-${idx}`}
                            className="block text-xs font-semibold text-text-primary mb-1"
                          >
                            Question
                          </label>
                          <textarea
                            id={`faq-question-${idx}`}
                            rows={2}
                            value={faq.question}
                            onChange={(e) =>
                              setFaqs((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? { ...item, question: e.target.value }
                                    : item
                                )
                              )
                            }
                            placeholder="Question"
                            className="w-full rounded-[4px] border border-outline-variant bg-surface-bright px-3.5 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor={`faq-answer-${idx}`}
                            className="block text-xs font-semibold text-text-primary mb-1"
                          >
                            Answer
                          </label>
                          <textarea
                            id={`faq-answer-${idx}`}
                            rows={3}
                            value={faq.answer}
                            onChange={(e) =>
                              setFaqs((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? { ...item, answer: e.target.value }
                                    : item
                                )
                              )
                            }
                            placeholder="Answer"
                            className="w-full rounded-[4px] border border-outline-variant bg-surface-bright px-3.5 py-2 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Advanced Raw JSON Disclosure */}
              <details className="rounded-[4px] border border-outline-variant bg-surface-container-low p-4">
                <summary className="cursor-pointer min-h-[44px] sm:min-h-[32px] flex items-center text-xs font-semibold text-text-primary">
                  Advanced: Edit Raw JSON
                </summary>
                <div className="mt-3 pt-3 border-t border-outline-variant flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-text-secondary">
                    Toggle raw JSON mode to edit quote and FAQ arrays directly.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      if (!rawMode) {
                        setRawQuotes(JSON.stringify(quotes, null, 2));
                        setRawFaqs(JSON.stringify(faqs, null, 2));
                      } else {
                        try {
                          const pq = JSON.parse(rawQuotes);
                          if (Array.isArray(pq)) setQuotes(normalizeQuotes(pq));
                          const pf = JSON.parse(rawFaqs);
                          if (Array.isArray(pf)) setFaqs(normalizeFaqs(pf));
                        } catch {
                          toast.error(
                            "Invalid JSON syntax — fix before switching."
                          );
                          return;
                        }
                      }
                      setRawMode((prev) => !prev);
                    }}
                    className="min-h-[44px] sm:min-h-[36px] rounded-full border border-outline-variant bg-surface-bright px-4 py-2 text-xs font-semibold text-text-primary hover:bg-surface-muted"
                  >
                    {rawMode ? "Switch to Visual Editor" : "Enable Raw JSON Mode"}
                  </button>
                </div>
              </details>
            </div>
          )}
        </div>
      </DashboardLayout>
    </ProtectedRoute>
  );
}
