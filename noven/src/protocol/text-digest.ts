/** Calculate a portable text identifier without copying the source into an address.
 * @param text Exact characters to compare.
 * @returns The lowercase SHA-256 digest of the UTF-8 bytes.
 */
export async function textDigest(text: string) {
  const bytes = new TextEncoder().encode(text)
  const key = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(key, (n) => n.toString(16).padStart(2, '0')).join('')
}
