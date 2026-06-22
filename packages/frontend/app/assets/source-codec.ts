import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate'

const prefix = 'd1.'

export function encodeSource(source: string): string {
  return prefix + toBase64Url(deflateSync(strToU8(source), { level: 9 }))
}

export function decodeSource(value: string): string {
  if (!value.startsWith(prefix)) return value
  return strFromU8(inflateSync(fromBase64Url(value.slice(prefix.length))))
}

export function isCompressedSource(value: string): boolean {
  return value.startsWith(prefix)
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

function fromBase64Url(value: string): Uint8Array {
  let base64 = value.replaceAll('-', '+').replaceAll('_', '/')
  base64 += '='.repeat((4 - base64.length % 4) % 4)
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))
}
