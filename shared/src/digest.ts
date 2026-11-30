interface WebCryptoLike {
  subtle: { digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer> };
}
declare const TextEncoder: new () => { encode(text: string): Uint8Array };

/** SHA-256 over the sorted set of ids. Equal digests mean both sides hold the same revisions. */
export async function digestIds(ids: Iterable<string>): Promise<string> {
  const { crypto } = globalThis as unknown as { crypto: WebCryptoLike };
  const bytes = new TextEncoder().encode([...new Set(ids)].sort().join('\n'));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}
