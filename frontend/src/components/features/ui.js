// Shared classes and helpers for the feature panels (smart lists, editions, chapters, sync).
export const inputClass = 'px-3 py-2 rounded-lg bg-background border border-border text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30';
export const primaryBtn = 'px-3 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-90 transition disabled:opacity-50';
export const secondaryBtn = 'px-3 py-2 rounded-lg border border-border text-xs font-medium text-foreground hover:bg-muted transition disabled:opacity-50';
export const dangerBtn = 'px-3 py-2 rounded-lg border border-destructive/40 text-xs font-medium text-destructive hover:bg-destructive/10 transition disabled:opacity-50';

// The server's message (already translated by api/client.js), or the request's own error.
export function errorText(err) {
  return err?.response?.data?.error || err?.message || String(err);
}
