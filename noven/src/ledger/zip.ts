/**
 * 作品交换包与试玩包共用压缩、目录检查和解压校验。
 * 文件名使用 UTF-8（通用字符编码），不接受加密和分卷。
 * @module noven-ledger/zip
 */

import { deflateRawSync, inflateRawSync } from 'node:zlib'

// Bound decoded data as well as request bytes. Invalid archives can still be kept as files.
const MAX_EXPANDED = 256 * 1024 * 1024
const CRC_TABLE = new Int32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})

function crc32(buffer: Uint8Array): number {
  let crc = -1
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  return (crc ^ -1) >>> 0
}

/** 一个要写入的条目。 */
export interface ZipEntry { name: string; data: Uint8Array }

/**
 * 打包条目列表为 ZIP 字节。
 * @param entries - Named files to include.
 * @returns Archive bytes in the supplied order.
 */
export function writeZip(entries: readonly ZipEntry[]): Uint8Array {
  const chunks: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const entry of entries) {
    const nameBytes = new TextEncoder().encode(entry.name)
    const data = Buffer.from(entry.data)
    const compressed = deflateRawSync(data, { level: 6 })
    const crc = crc32(entry.data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(8, 8)
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(0, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(compressed.length, 18)
    local.writeUInt32LE(entry.data.length, 22)
    local.writeUInt16LE(nameBytes.length, 26)
    local.writeUInt16LE(0, 28)
    chunks.push(local, nameBytes, compressed)
    const directory = Buffer.alloc(46)
    directory.writeUInt32LE(0x02014b50, 0)
    directory.writeUInt16LE(20, 4)
    directory.writeUInt16LE(20, 6)
    directory.writeUInt16LE(0x0800, 8)
    directory.writeUInt16LE(8, 10)
    directory.writeUInt16LE(0, 12)
    directory.writeUInt16LE(0, 14)
    directory.writeUInt32LE(crc, 16)
    directory.writeUInt32LE(compressed.length, 20)
    directory.writeUInt32LE(entry.data.length, 24)
    directory.writeUInt16LE(nameBytes.length, 28)
    directory.writeUInt32LE(offset, 42)
    central.push(directory, nameBytes)
    offset += local.length + nameBytes.length + compressed.length
  }
  const centralBytes = Buffer.concat(central.map(entry => Buffer.from(entry)))
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(centralBytes.length, 12)
  end.writeUInt32LE(offset, 16)
  return new Uint8Array(Buffer.concat([...chunks.map(chunk => Buffer.from(chunk)), centralBytes, end]))
}

/**
 * [设计意图] 作品交换和试玩安装只认同一份包目录与内容。先核目录和文件名，
 * 再由调用者选择要打开的文件，并在解压前检查每件和总量。不能给损坏或重名的
 * 文件开第二条读取路径。调用者必须完整遍历后才能提交本次导入。
 * @param bytes The original archive, retained by the caller if conversion fails.
 * @returns A lazy iterator over the archive directory.
 * @yields Bounded entries with verified names and a checksum-checked reader.
 */
export function* zipEntries(bytes: Uint8Array): Generator<{ name: string; size: number; read: () => Buffer<ArrayBuffer> }, void, unknown> {
  const buffer = Buffer.from(bytes)
  // locate EOCD from the tail
  let end = -1
  for (let i = buffer.length - 22; i >= 0 && i >= buffer.length - 22 - 65536; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      end = i
      break
    }
  }
  if (end < 0) throw new Error('zip_eocd_missing')
  const count = buffer.readUInt16LE(end + 10)
  if (buffer.readUInt32LE(end + 4) || buffer.readUInt16LE(end + 8) !== count) throw new Error('zip_split')
  if (buffer.readUInt16LE(end + 20) + end + 22 !== buffer.length) throw new Error('zip_truncated')
  const utf8 = new TextDecoder('utf-8', { fatal: true })
  let offset = buffer.readUInt32LE(end + 16)
  const directory = offset
  if (directory + buffer.readUInt32LE(end + 12) !== end) throw new Error('zip_central_size')
  const names = new Set<string>()
  for (let index = 0; index < count; index++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('zip_central_invalid')
    const method = buffer.readUInt16LE(offset + 10)
    if (buffer.readUInt16LE(offset + 8) & 1) throw new Error('zip_encrypted')
    const size = buffer.readUInt32LE(offset + 24)
    const mode = (buffer.readUInt32LE(offset + 38) >>> 16) & 0o170000
    if (mode === 0o120000) throw new Error('zip_symlink')
    const crc = buffer.readUInt32LE(offset + 16)
    const compressedSize = buffer.readUInt32LE(offset + 20)
    const nameLength = buffer.readUInt16LE(offset + 28)
    const extraLength = buffer.readUInt16LE(offset + 30)
    const commentLength = buffer.readUInt16LE(offset + 32)
    const localOffset = buffer.readUInt32LE(offset + 42)
    const name = utf8.decode(buffer.subarray(offset + 46, offset + 46 + nameLength))
    if (buffer.readUInt32LE(localOffset) !== 0x04034b50 || buffer.readUInt16LE(localOffset + 8) !== method) throw new Error('zip_local_invalid')
    const flags = buffer.readUInt16LE(offset + 8)
    if (buffer.readUInt16LE(localOffset + 6) !== flags) throw new Error('zip_local_mismatch')
    if (!(flags & 8) && (buffer.readUInt32LE(localOffset + 14) !== crc
      || buffer.readUInt32LE(localOffset + 18) !== compressedSize
      || buffer.readUInt32LE(localOffset + 22) !== size)) throw new Error('zip_local_mismatch')
    const localNameLength = buffer.readUInt16LE(localOffset + 26)
    const localExtraLength = buffer.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + localNameLength + localExtraLength
    if (dataStart + compressedSize > directory || utf8.decode(buffer.subarray(localOffset + 30, localOffset + 30 + localNameLength)) !== name) {
      throw new Error('zip_local_mismatch')
    }
    if (names.has(name)) throw new Error(`zip_duplicate_entry:${name}`)
    names.add(name)
    const read = () => {
      if (size > MAX_EXPANDED) throw new Error('zip_size')
      const raw = buffer.subarray(dataStart, dataStart + compressedSize)
      const data = method === 0 ? raw : method === 8 ? inflateRawSync(raw, { maxOutputLength: Math.max(1, size) }) : undefined
      if (data === undefined) throw new Error(`zip_method_unsupported:${String(method)}`)
      if (data.byteLength !== size || crc32(data) !== crc) throw new Error('zip_corrupt')
      return data
    }
    yield { name, size, read }
    offset += 46 + nameLength + extraLength + commentLength
  }
  if (offset !== end) throw new Error('zip_central_invalid')
}

/**
 * Decode a complete exchange archive within the aggregate budget.
 * @param bytes Original file.
 * @returns Verified contents keyed by unmodified names.
 */
export function readZip(bytes: Uint8Array): Map<string, Uint8Array> {
  const entries = new Map<string, Uint8Array>()
  let left = MAX_EXPANDED
  for (const entry of zipEntries(bytes)) {
    if (entry.size > left) throw new Error('zip_size')
    left -= entry.size
    entries.set(entry.name, entry.read())
  }
  return entries
}
