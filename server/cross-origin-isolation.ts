// Python needs SharedArrayBuffer, which browsers expose only to cross-origin isolated pages.
// `credentialless` keeps third-party images working, but WebKit (Safari and every iOS browser)
// only isolates pages with `require-corp`.
export type EmbedderPolicy = 'credentialless' | 'require-corp';

export function embedderPolicyFor(userAgent: string | null | undefined): EmbedderPolicy {
  const agent = userAgent ?? '';
  const webKit = /AppleWebKit\//.test(agent) && !/(?:Chrome|Chromium)\//.test(agent);
  return webKit ? 'require-corp' : 'credentialless';
}

export function crossOriginIsolationHeaders(userAgent: string | null | undefined): Record<string, string> {
  return {
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': embedderPolicyFor(userAgent),
    Vary: 'User-Agent',
  };
}
