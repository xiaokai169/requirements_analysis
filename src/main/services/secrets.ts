import { safeStorage } from 'electron'

/**
 * 密钥加解密：优先使用系统密钥链（DPAPI / Keychain）
 * 若系统不支持加密，则降级为 base64 编码并明确标记，避免明文落盘
 */
export function encryptSecret(plain: string): string {
  if (!plain) return ''
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return `enc:${safeStorage.encryptString(plain).toString('base64')}`
    }
  } catch (error) {
    console.warn('[secrets] 系统加密不可用，降级存储', error)
  }
  return `b64:${Buffer.from(plain, 'utf-8').toString('base64')}`
}

export function decryptSecret(cipher: string | undefined): string {
  if (!cipher) return ''
  try {
    if (cipher.startsWith('enc:')) {
      return safeStorage.decryptString(Buffer.from(cipher.slice(4), 'base64'))
    }
    if (cipher.startsWith('b64:')) {
      return Buffer.from(cipher.slice(4), 'base64').toString('utf-8')
    }
  } catch (error) {
    console.error('[secrets] 解密失败', error)
  }
  return ''
}

/** 生成脱敏提示，如 sk-****abcd */
export function maskSecret(plain: string): string {
  if (!plain) return ''
  if (plain.length <= 8) return '****'
  return `${plain.slice(0, 3)}****${plain.slice(-4)}`
}

/** 日志脱敏：替换常见密钥字样 */
export function redact(text: string): string {
  return text
    .replace(/(sk-[A-Za-z0-9_-]{8,})/g, 'sk-****')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1****')
    .replace(/("api_?key"\s*:\s*")[^"]+(")/gi, '$1****$2')
}
