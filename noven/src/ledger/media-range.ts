import type { FileHandle } from 'node:fs/promises'

/** Inclusive offsets into one preview or media file. */
export interface ByteRange {
  readonly start: number
  readonly end: number
}

/**
 * Resolve one HTTP `Range` header against a file size.
 * @param header - Raw `Range` header value, or null.
 * @param size - File size in bytes.
 * @returns The inclusive range, or undefined when the header is absent or unusable.
 */
export function parseByteRange(header: string | null, size: number): ByteRange | undefined {
  if (header === null || !Number.isSafeInteger(size) || size <= 0) return undefined
  const match = /^bytes=(\d*)-(\d*)$/iu.exec(header.trim())
  if (match === null) return undefined
  const [, rawStart, rawEnd] = match
  if (rawStart === '' && rawEnd === '') return undefined
  let start: number
  let end: number
  if (rawStart === '') {
    const suffix = Number(rawEnd)
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return undefined
    start = Math.max(0, size - suffix)
    end = size - 1
  } else {
    start = Number(rawStart)
    end = rawEnd === '' ? size - 1 : Number(rawEnd)
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= size) return undefined
  return { start, end: Math.min(end, size - 1) }
}

interface MediaChunk {
  status: number
  total: number
  headers: Record<string, string>
  bytes: Buffer<ArrayBuffer>
}

/**
 * [设计意图] 房间影片与两种工作台预览必须按同一字节边界播放。
 * 拖动进度只读请求的片段。预览脚本只追加在响应里，不改变用户原件。
 * 空文件或范围错了要能明确区分，不能改为发送整个大文件。
 * @param handle The already verified, open original.
 * @param size Its length before any optional presentation suffix.
 * @param header Single range requested by the player.
 * @param headOnly Whether the client wants only the response headers.
 * @param tail Optional runtime script after a running preview's last byte.
 * @returns The response status, media headers and requested bytes.
 */
export async function readMediaRange(handle: FileHandle, size: number, header: string | null, headOnly = false, tail?: Buffer): Promise<MediaChunk> {
  const total = size + (tail?.byteLength ?? 0)
  const range = parseByteRange(header, total)
  const headers: Record<string, string> = { 'Accept-Ranges': 'bytes' }
  if (!range && header && /^bytes=/iu.test(header.trim())) {
    headers['Content-Range'] = 'bytes */' + total
    headers['Content-Length'] = '0'
    return { status: 416, total, headers, bytes: Buffer.alloc(0) }
  }
  const start = range?.start ?? 0
  const end = range?.end ?? total - 1
  const length = end - start + 1
  headers['Content-Length'] = String(length)
  if (range) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + total
  const status = range ? 206 : 200
  if (headOnly || !length) return { status, total, headers, bytes: Buffer.alloc(0) }
  const bytes = Buffer.alloc(length)
  const fromFile = Math.max(0, Math.min(length, size - start))
  let offset = 0
  while (offset < fromFile) {
    const { bytesRead } = await handle.read(bytes, offset, fromFile - offset, start + offset)
    if (bytesRead === 0) throw new Error('File changed during preview')
    offset += bytesRead
  }
  if (tail && fromFile < length) tail.copy(bytes, fromFile, Math.max(0, start - size), end + 1 - size)
  return { status, total, headers, bytes }
}
