export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString();
}

export function formatMirrorHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
