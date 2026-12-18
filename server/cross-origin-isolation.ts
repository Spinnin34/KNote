// Python needs SharedArrayBuffer, which browsers expose only to cross-origin isolated pages.
// `credentialless` keeps third-party images working, but WebKit (Safari and every iOS browser)
// only isolates pages with `require-corp`.
export type EmbedderPolicy = 'credentialless' | 'require-corp';

export function embedderPolicyFor(userAgent: string | null | undefined): EmbedderPolicy {
  const agent = userAgent ?? '';
  const webKit = /AppleWebKit\//.test(agent) && !/(?:Chrome|Chromium)\//.test(agent);
  return webKit ? 'require-corp' : 'credentialless';
}

// Only the HTML document chooses its policy by browser. Workers and other files always use
// `require-corp`: every browser accepts it for a worker, and CDNs such as Cloudflare cache
// scripts without honouring `Vary: User-Agent`, so a per-browser value could reach the wrong one.
export function crossOriginIsolationHeaders(
  userAgent: string | null | undefined,
  { document = true }: { document?: boolean } = {},
): Record<string, string> {
  const headers: Record<string, string> = {
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': document ? embedderPolicyFor(userAgent) : 'require-corp',
  };
  if (document) headers.Vary = 'User-Agent';
  return headers;
}
