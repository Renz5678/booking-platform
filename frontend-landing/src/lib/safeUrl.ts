const SAFE_IMAGE_DATA_RE =
  /^data:image\/(jpeg|jpg|png);base64,[A-Za-z0-9+/=]+$/;
const SAFE_DOC_DATA_RE =
  /^data:(application\/pdf|image\/jpeg|image\/jpg|image\/png);base64,[A-Za-z0-9+/=]+$/;

export function getSafeHttpUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.href;
    }
  } catch {
    return null;
  }
  return null;
}

export function getSafeImageSrc(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (SAFE_IMAGE_DATA_RE.test(trimmed)) return trimmed;
  return getSafeHttpUrl(trimmed);
}

export function getSafePhotoSrc(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }
  return getSafeHttpUrl(trimmed);
}

export function isSafeDocumentUrl(raw?: string | null): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  return SAFE_DOC_DATA_RE.test(trimmed) || Boolean(getSafeHttpUrl(trimmed));
}

export function openSafeDocument(raw?: string | null): boolean {
  if (!raw || typeof window === "undefined") return false;
  const trimmed = raw.trim();

  const httpUrl = getSafeHttpUrl(trimmed);
  if (httpUrl) {
    window.open(httpUrl, "_blank", "noopener,noreferrer");
    return true;
  }

  const match = trimmed.match(
    /^data:(application\/pdf|image\/jpeg|image\/jpg|image\/png);base64,([A-Za-z0-9+/=]+)$/
  );
  if (!match) return false;

  try {
    const mime = match[1] === "image/jpg" ? "image/jpeg" : match[1];
    const binary = window.atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mime });
    const blobUrl = URL.createObjectURL(blob);
    window.open(blobUrl, "_blank", "noopener,noreferrer");
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    return true;
  } catch {
    return false;
  }
}
