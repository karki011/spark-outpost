import { isIP } from 'node:net';
import { isPlaceholderValue } from '@spark-outpost/contracts';
import { isSensitiveEnvKey } from './redact.ts';

const MIN_SENSITIVE_LENGTH = 6;
const MIN_OPAQUE_LENGTH = 16;
const PIECE_BREAK = /[\\/.:@?&=#]/;
const WEB_SCHEME = /^(?:https?|wss?):\/\//i;
const HOST = /^(?:(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}|localhost)(?::\d{1,5})?$/i;
const FILE_PATH = /^(?:(?:~|\.{1,2})?[\\/]|[a-z]:[\\/])[^+=]*$/i;
const EMAIL = /^[^\s@/:]+@[^\s@/:]+\.[a-z]{2,}$/i;
const VERSION = /^v?\d+(?:\.\d+)+(?:[-+][0-9a-z.+-]+)?$/i;
const IP_PORT = /^\[([0-9a-f:.]+)\](?::\d{1,5})?$|^([0-9.]+)(?::\d{1,5})?$|^([0-9a-f:.]+)$/i;

function opaque(text: string): boolean {
  return text.length >= MIN_OPAQUE_LENGTH && /\d/.test(text) && /[a-z]/i.test(text);
}

function hasOpaquePiece(value: string): boolean {
  return value.split(PIECE_BREAK).some(opaque);
}

function isIpAddress(value: string): boolean {
  const found = IP_PORT.exec(value);
  return found !== null && isIP(found[1] ?? found[2] ?? found[3] ?? '') !== 0;
}

function isPlainWebUrl(value: string): boolean {
  if (!WEB_SCHEME.test(value) || !URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.username !== '' || url.password !== '') return false;
  return ![...url.searchParams].some(([name, param]) => worthHiding(name, param));
}

function hasPlainShape(value: string): boolean {
  return (
    isPlainWebUrl(value) ||
    HOST.test(value) ||
    isIpAddress(value) ||
    FILE_PATH.test(value) ||
    EMAIL.test(value) ||
    VERSION.test(value)
  );
}

function isPlainValue(value: string): boolean {
  return hasPlainShape(value) && !hasOpaquePiece(value);
}

export function worthHiding(key: string, value: string): boolean {
  if (/\s/.test(value) || isPlaceholderValue(value)) return false;
  if (isSensitiveEnvKey(key)) return value.length >= MIN_SENSITIVE_LENGTH;
  return opaque(value) && !isPlainValue(value);
}
