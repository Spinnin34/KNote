// @vitest-environment node
import { expect, test } from 'vitest';
import { crossOriginIsolationHeaders, embedderPolicyFor } from './cross-origin-isolation';

test('WebKit browsers receive the embedder policy they can isolate with', () => {
  const safariMac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15';
  const safariIos = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
  const chromeIos = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0 Mobile/15E148 Safari/604.1';
  const chrome = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
  const edge = `${chrome} Edg/143.0.0.0`;
  const firefox = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0';

  expect(embedderPolicyFor(safariMac)).toBe('require-corp');
  expect(embedderPolicyFor(safariIos)).toBe('require-corp');
  expect(embedderPolicyFor(chromeIos)).toBe('require-corp');
  expect(embedderPolicyFor(chrome)).toBe('credentialless');
  expect(embedderPolicyFor(edge)).toBe('credentialless');
  expect(embedderPolicyFor(firefox)).toBe('credentialless');
  expect(embedderPolicyFor(undefined)).toBe('credentialless');
});

test('only documents vary their embedder policy by browser', () => {
  const chrome = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
  expect(crossOriginIsolationHeaders(chrome)).toEqual({
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'credentialless',
    Vary: 'User-Agent',
  });
  expect(crossOriginIsolationHeaders(chrome, { document: false })).toEqual({
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'require-corp',
  });
});
