"use client";

import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import ProtectedRoute from "@/components/auth/ProtectedRoute";
import DashboardLayout from "@/components/layout/DashboardLayout";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/context/ToastContext";
import { api, ApiError } from "@/lib/api";
import {
  getSafeImageSrc,
  isSafeDocumentUrl,
  openSafeDocument,
} from "@/lib/safeUrl";
import type { CounselorProfile } from "@/types";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_CRED_MIMES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/jpg",
  "image/png",
]);
const ALLOWED_QR_MIMES = new Set(["image/jpeg", "image/jpg", "image/png"]);

export default function CounselorProfileSetupPage() {
  const { user } = useAuth();
  const { toast, confirm } = useToast();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingCred, setUploadingCred] = useState(false);

  const [bio, setBio] = useState("");
  const [photoUrl, setPhotoUrl] = useState("");
  const [specializationsText, setSpecializationsText] = useState("");
  const [gcashNumber, setGcashNumber] = useState("");
  const [gcashQrUrl, setGcashQrUrl] = useState<string | null>(null);
  const [gcashQrFile, setGcashQrFile] = useState<File | null>(null);
  const [uploadingQr, setUploadingQr] = useState(false);
  const [qrImgError, setQrImgError] = useState(false);
  const [credentialUrl, setCredentialUrl] = useState<string | null>(null);
  const [credentialFile, setCredentialFile] = useState<File | null>(null);
  const [isVerified, setIsVerified] = useState<boolean>(false);

  useEffect(() => {
    if (user?.role !== "counselor") return;
    let active = true;
    api
      .get<CounselorProfile>("/counselors/me/profile")
      .then((profile) => {
        if (!active) return;
        setBio(profile.bio || "");
        setPhotoUrl(profile.photo_url || "");
        setSpecializationsText((profile.specialization_tags || []).join(", "));
        setGcashNumber(profile.gcash_number || "");
        setGcashQrUrl(profile.gcash_qr_url || null);
        setCredentialUrl(profile.credentials_url || null);
        setIsVerified(Boolean(profile.is_verified));
      })
      .catch(() => {
        if (active) toast.error("Unable to load your counselor profile.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.role, toast]);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    const specialization_tags = specializationsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    setSaving(true);
    try {
      await api.put("/counselors/me/profile", {
        bio: bio.trim() || null,
        photo_url: photoUrl.trim() || null,
        specialization_tags,
        gcash_number: gcashNumber.trim() || null,
      });
      toast.success("Profile updated successfully.");
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Unable to update profile.";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleCredentialChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    if (!file) {
      setCredentialFile(null);
      return;
    }
    if (!ALLOWED_CRED_MIMES.has(file.type)) {
      toast.error("Unsupported file type. Please upload PDF, JPG, or PNG.");
      e.target.value = "";
      setCredentialFile(null);
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      toast.error("File exceeds 5 MB limit.");
      e.target.value = "";
      setCredentialFile(null);
      return;
    }
    setCredentialFile(file);
  };

  const handleUploadCredential = async (e: FormEvent) => {
    e.preventDefault();
    if (!credentialFile) {
      toast.error("Please choose a credential file to upload.");
      return;
    }

    setUploadingCred(true);
    try {
      const formData = new FormData();
      formData.append("file", credentialFile);
      const res = await api.post<{ credentials_url?: string }>(
        "/counselors/me/credentials",
        formData
      );
      if (res?.credentials_url) {
        setCredentialUrl(res.credentials_url);
      }
      setCredentialFile(null);
      toast.success("PRC credential uploaded for review.");
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Failed to upload credential.";
      toast.error(msg);
    } finally {
      setUploadingCred(false);
    }
  };

  const handleGcashQrChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    if (!file) {
      setGcashQrFile(null);
      return;
    }
    if (!ALLOWED_QR_MIMES.has(file.type)) {
      toast.error("Unsupported file type. Please upload JPG or PNG.");
      e.target.value = "";
      setGcashQrFile(null);
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      toast.error("File exceeds 5 MB limit.");
      e.target.value = "";
      setGcashQrFile(null);
      return;
    }
    setGcashQrFile(file);
  };

  const handleUploadGcashQr = async (e: FormEvent) => {
    e.preventDefault();
    if (!gcashQrFile) {
      toast.error("Please choose a GCash QR image (JPG or PNG).");
      return;
    }

    setUploadingQr(true);
    try {
      const formData = new FormData();
      formData.append("file", gcashQrFile);
      const res = await api.post<{ gcash_qr_url?: string }>(
        "/counselors/me/gcash-qr",
        formData
      );
      if (res?.gcash_qr_url) {
        setGcashQrUrl(res.gcash_qr_url);
        setQrImgError(false);
      }
      setGcashQrFile(null);
      toast.success("GCash QR code uploaded.");
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Failed to upload GCash QR code.";
      toast.error(msg);
    } finally {
      setUploadingQr(false);
    }
  };

  const handleRemoveGcashQr = async () => {
    const ok = await confirm({
      title: "Remove GCash QR code?",
      message:
        "Clients will no longer see this QR image during payment until you upload a new one. Your other profile edits will not be saved.",
      confirmText: "Remove QR Code",
      cancelText: "Keep QR Code",
      variant: "danger",
    });
    if (!ok) return;

    setUploadingQr(true);
    try {
      await api.put("/counselors/me/profile", {
        gcash_qr_url: null,
      });
      setGcashQrUrl(null);
      setQrImgError(false);
      toast.success("GCash QR code removed.");
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Failed to remove GCash QR code.";
      toast.error(msg);
    } finally {
      setUploadingQr(false);
    }
  };

  return (
    <ProtectedRoute allowedRoles={["counselor"]}>
      <DashboardLayout role="counselor">
        <div className="space-y-6">
          <div>
            <h1 className="font-serif text-headline-lg text-text-primary">
              Profile &amp; Credentials
            </h1>
            <p className="mt-1 text-sm text-text-secondary">
              Keep your public bio, specializations, and PRC documentation up to
              date.
            </p>
          </div>

          {loading ? (
            <div className="h-80 animate-pulse rounded-[4px] border border-outline-variant bg-surface-bright" />
          ) : (
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
              <form
                onSubmit={handleSaveProfile}
                className="space-y-5 rounded-[4px] border border-outline-variant bg-surface-bright p-6 lg:col-span-7"
              >
                <div>
                  <label
                    htmlFor="profile-photo"
                    className="block text-sm font-medium text-text-primary"
                  >
                    Profile Photo URL (Optional)
                  </label>
                  <input
                    id="profile-photo"
                    type="url"
                    value={photoUrl}
                    onChange={(e) => setPhotoUrl(e.target.value)}
                    placeholder="https://…"
                    className="mt-1.5 w-full rounded-[4px] border border-outline-variant bg-background px-4 py-2.5 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                  />
                </div>

                <div>
                  <label
                    htmlFor="profile-specs"
                    className="block text-sm font-medium text-text-primary"
                  >
                    Specializations (comma-separated)
                  </label>
                  <input
                    id="profile-specs"
                    type="text"
                    value={specializationsText}
                    onChange={(e) => setSpecializationsText(e.target.value)}
                    placeholder="Anxiety, Depression, Stress & Burnout, Relationships"
                    className="mt-1.5 w-full rounded-[4px] border border-outline-variant bg-background px-4 py-2.5 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                  />
                </div>

                <div>
                  <label
                    htmlFor="profile-gcash"
                    className="block text-sm font-medium text-text-primary"
                  >
                    GCash Number (for client payments)
                  </label>
                  <input
                    id="profile-gcash"
                    type="tel"
                    value={gcashNumber}
                    onChange={(e) => setGcashNumber(e.target.value)}
                    placeholder="0917-123-4567"
                    className="mt-1.5 w-full rounded-[4px] border border-outline-variant bg-background px-4 py-2.5 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                  />
                  <p className="mt-1 text-xs text-text-muted">
                    Format: 09XX-XXX-XXXX. Shown to clients after they book a
                    session with you so they can send payment.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="profile-bio"
                    className="block text-sm font-medium text-text-primary"
                  >
                    Clinical Bio &amp; Approach
                  </label>
                  <textarea
                    id="profile-bio"
                    rows={5}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder="Describe your background, therapeutic modalities, and how you support clients…"
                    className="mt-1.5 w-full rounded-[4px] border border-outline-variant bg-background px-4 py-2.5 text-sm text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                  />
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex min-h-[44px] sm:min-h-[40px] items-center justify-center rounded-full bg-primary px-6 py-2.5 text-sm font-semibold text-on-primary transition-colors hover:bg-primary-hover disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                >
                  {saving ? "Saving…" : "Save Profile"}
                </button>
              </form>

              <div className="space-y-6 lg:col-span-5">
                <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-6">
                  <h2 className="font-serif text-xl font-medium text-text-primary">
                    GCash QR Code
                  </h2>
                  <p className="mt-1 text-xs text-text-secondary">
                    Upload your GCash QR code (JPG or PNG) so clients can scan
                    to pay for their session.
                  </p>

                  {getSafeImageSrc(gcashQrUrl) && (
                    <div className="mt-4 border-t border-outline-variant pt-4 text-center">
                      {qrImgError ? (
                        <p className="py-6 text-xs text-text-muted">
                          QR preview unavailable. Upload a new JPG or PNG image.
                        </p>
                      ) : (
                        <img
                          src={getSafeImageSrc(gcashQrUrl)!}
                          alt="Your GCash QR code"
                          onError={() => setQrImgError(true)}
                          className="mx-auto max-h-48 rounded-[4px] bg-white p-2 object-contain"
                        />
                      )}
                      <button
                        type="button"
                        disabled={uploadingQr}
                        onClick={handleRemoveGcashQr}
                        className="mt-3 inline-flex min-h-[44px] sm:min-h-[36px] items-center rounded-full border border-status-danger/30 bg-status-danger-bg px-4 py-1.5 text-xs font-semibold text-status-danger hover:bg-status-danger hover:text-white disabled:opacity-50"
                      >
                        Remove QR Code
                      </button>
                    </div>
                  )}

                  <form
                    onSubmit={handleUploadGcashQr}
                    className="mt-5 space-y-4"
                  >
                    <div>
                      <label
                        htmlFor="gcash-qr-file"
                        className="block text-xs font-semibold uppercase tracking-wider text-text-muted"
                      >
                        Upload QR Image
                      </label>
                      <input
                        id="gcash-qr-file"
                        type="file"
                        accept="image/jpeg,image/png"
                        onChange={handleGcashQrChange}
                        className="mt-2 block w-full rounded-[4px] border border-outline-variant bg-background p-2.5 text-xs text-text-secondary file:mr-3 file:rounded-full file:border-0 file:bg-secondary-container file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-secondary hover:file:bg-secondary/20"
                      />
                      {gcashQrFile && (
                        <p className="mt-1.5 text-xs text-text-secondary">
                          Selected: <strong>{gcashQrFile.name}</strong>
                        </p>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={uploadingQr || !gcashQrFile}
                      className="inline-flex min-h-[44px] sm:min-h-[40px] w-full items-center justify-center rounded-full border border-outline-variant bg-surface-bright px-5 py-2.5 text-sm font-semibold text-text-primary transition-colors hover:bg-surface-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                    >
                      {uploadingQr ? "Uploading…" : "Upload GCash QR"}
                    </button>
                  </form>
                </div>

                <div className="rounded-[4px] border border-outline-variant bg-surface-bright p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-serif text-xl font-medium text-text-primary">
                      PRC Verification Document
                    </h2>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        isVerified
                          ? "bg-status-success-bg text-status-success"
                          : "bg-status-warning-bg text-status-warning"
                      }`}
                    >
                      {isVerified ? "Verified" : "Pending Review"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-text-secondary">
                    Upload your PRC ID or certificate (PDF or image) for admin
                    review.
                  </p>

                  {credentialUrl && isSafeDocumentUrl(credentialUrl) && (
                    <div className="mt-4 rounded-[4px] border border-status-success/30 bg-status-success-bg p-3.5 text-xs text-status-success">
                      <p className="font-semibold">Credential on file</p>
                      <button
                        type="button"
                        onClick={() => openSafeDocument(credentialUrl)}
                        className="mt-1.5 inline-flex min-h-[44px] sm:min-h-[32px] items-center gap-1.5 font-semibold text-secondary underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary rounded"
                      >
                        <span
                          aria-hidden="true"
                          className="material-symbols-outlined text-[16px]"
                        >
                          description
                        </span>
                        <span>View uploaded document</span>
                      </button>
                    </div>
                  )}

                  <form
                    onSubmit={handleUploadCredential}
                    className="mt-5 space-y-4"
                  >
                    <div>
                      <label
                        htmlFor="credential-file"
                        className="block text-xs font-semibold uppercase tracking-wider text-text-muted"
                      >
                        Upload New File
                      </label>
                      <input
                        id="credential-file"
                        type="file"
                        accept="image/jpeg,image/png,.pdf"
                        onChange={handleCredentialChange}
                        className="mt-2 block w-full rounded-[4px] border border-outline-variant bg-background p-2.5 text-xs text-text-secondary file:mr-3 file:rounded-full file:border-0 file:bg-secondary-container file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-secondary hover:file:bg-secondary/20"
                      />
                      {credentialFile && (
                        <p className="mt-1.5 text-xs text-text-secondary">
                          Selected: <strong>{credentialFile.name}</strong>
                        </p>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={uploadingCred || !credentialFile}
                      className="inline-flex min-h-[44px] sm:min-h-[40px] w-full items-center justify-center rounded-full border border-outline-variant bg-surface-bright px-5 py-2.5 text-sm font-semibold text-text-primary transition-colors hover:bg-surface-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary"
                    >
                      {uploadingCred ? "Uploading…" : "Upload Credential"}
                    </button>
                  </form>
                </div>
              </div>
            </div>
          )}
        </div>
      </DashboardLayout>
    </ProtectedRoute>
  );
}
