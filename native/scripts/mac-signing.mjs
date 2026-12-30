// Keep the public certificate outside both the source checkout and the app profile.
import { execFileSync } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, rmdirSync, writeFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { join } from 'node:path'
import { profile, root } from './identity.mjs'

const owner = userInfo()
const library = join(owner.homedir, 'Library')
const directory = join(library, 'Application Support', 'Noven Signing')
const pin = join(directory, profile.appId + '.cer')
const login = join(library, 'Keychains', 'login.keychain-db')
const label = 'Noven Desk Local Code Signing'
const usage = '1.3.6.1.5.5.7.3.3'
const run = (tool, args) =>
  execFileSync(tool, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

function certificates() {
  const output = run('/usr/bin/security', ['find-certificate', '-a', '-c', label, '-p', login])
  return (output.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) ?? [])
    .map((pem) => new X509Certificate(pem))
    .filter((cert) => cert.subject === 'CN=' + label)
}

function validate(cert) {
  if (cert.subject !== 'CN=' + label || cert.ca || !cert.keyUsage?.includes(usage) ||
      !cert.verify(cert.publicKey) || Date.now() < Date.parse(cert.validFrom) ||
      Date.now() >= Date.parse(cert.validTo)) {
    throw new Error('诺文签名证书无效或已到期。已停止，未更换身份。')
  }
  // The system signing tool selects an identity by its certificate fingerprint.
  return cert.fingerprint.replaceAll(':', '')
}

function checkOwned(file, isDirectory) {
  const stat = lstatSync(file)
  if (stat.uid !== owner.uid || (stat.mode & 0o022) ||
      !(isDirectory ? stat.isDirectory() : stat.isFile())) {
    throw new Error('签名记录的归属或权限不正确。')
  }
}

/** Return the pinned certificate selector without requesting private key access. */
export function pinnedIdentity() {
  if (!existsSync(pin)) {
    throw new Error('缺少诺文签名记录。首次配置请运行 node native/scripts/mac-signing.mjs setup（初始化本机签名）。')
  }
  checkOwned(directory, true)
  checkOwned(pin, false)
  return validate(new X509Certificate(readFileSync(pin)))
}

/** Require the original signing key and its exact public certificate in the login keychain. */
export function signingIdentity() {
  const id = pinnedIdentity()
  const expected = readFileSync(pin)
  const identities = run('/usr/bin/security', ['find-identity', '-p', 'codesigning', login])
  if (!certificates().some((cert) => cert.raw.equals(expected) && validate(cert) === id) ||
      !identities.split('\n').some((line) => line.trim().split(/\s+/)[1] === id)) {
    throw new Error('登录钥匙串中找不到原签名身份。请恢复原钥匙串，打包不会改用临时签名。')
  }
  return id
}

function setup() {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  checkOwned(directory, true)
  const lock = join(directory, '.initializing')
  mkdirSync(lock, { mode: 0o700 })
  try {
    if (existsSync(pin)) return signingIdentity()
    if (certificates().length) {
      throw new Error('登录钥匙串中已有同名证书。请恢复原签名记录，避免误换身份。')
    }
    // The system importer reads the available bytes immediately. Give it the entire pair at once.
    const pair = execFileSync('/usr/bin/openssl', [
      'req', '-newkey', 'rsa:3072', '-nodes', '-x509', '-days', '3650', '-sha256',
      '-config', join(root, 'scripts/local-signing.cnf'),
      '-keyout', '/dev/stdout', '-out', '/dev/stdout'
    ], { stdio: ['ignore', 'pipe', 'ignore'] })
    try {
      execFileSync('/usr/bin/security', [
        'import', '/dev/stdin', '-f', 'pemseq', '-k', login, '-T', '/usr/bin/codesign', '-x'
      ], { input: pair, stdio: ['pipe', 'ignore', 'pipe'] })
    } finally {
      pair.fill(0)
    }
    const issued = certificates()
    if (issued.length !== 1) throw new Error('无法唯一确认新签名证书。')
    validate(issued[0])
    writeFileSync(pin, issued[0].raw, { flag: 'wx', mode: 0o600 })
    return signingIdentity()
  } finally {
    rmdirSync(lock)
  }
}

/**
 * Check the rule the system will remember across upgrades, including the absence of a build hash.
 * @param {string} path Signed executable or application.
 * @param {string} identifier Expected application identifier.
 * @param {string} id Pinned certificate selector.
 */
export function verifyRequirement(path, identifier, id) {
  if (!/^[A-Za-z0-9.-]+$/.test(identifier) || !/^[A-F0-9]{40}$/.test(id)) {
    throw new Error('签名标识不符合要求。')
  }
  const actual = run('/usr/bin/codesign', ['--display', '-r-', path]).trim()
  const requirement = 'identifier "' + identifier + '" and certificate leaf = H"' +
    id.toLowerCase() + '"'
  if (actual !== 'designated => ' + requirement) {
    throw new Error('应用未使用诺文固定签名规则，已拒绝使用。' + path)
  }
  run('/usr/bin/codesign', ['--verify', '--strict', '-R=' + requirement, path])
}

if (import.meta.main) {
  try {
    if (process.platform !== 'darwin' || process.getuid() === 0) throw new Error('请使用本机普通账户签名。')
    switch (process.argv[2]) {
      case 'setup':
        setup()
        console.log('已确认本机固定签名身份。')
        break
      case 'identity':
        console.log(signingIdentity())
        break
      case 'verify':
        verifyRequirement(process.argv[3], profile.appId, pinnedIdentity())
        break
      default:
        throw new Error('请选择初始化、查询或验证操作。')
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
