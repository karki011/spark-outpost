import { isSensitiveEnvKey, secretKinds } from './secrets.ts';

const prefix =
  /^(?:please )?(?:(?:open|launch) (?:the )?(?:command )?terminal(?: app)?[, ]+(?:and )?)?export +/i;
export function terminalRequest(text: string) {
  const trimmed = text.trim();
  return (
    prefix.test(trimmed) && (/\bterminal\b/i.test(trimmed) || /=|\bequal|\w+_\w+/i.test(trimmed))
  );
}

export function directExport(text: string) {
  if (text.length > 160 || /\p{C}/u.test(text) || !terminalRequest(text)) return null;
  const match =
    /^(demo|app|project|test|example|my)(?:_| (?:underscore )?)([a-z0-9_]{1,30})(?: *= *| +(?:equals?|equal to) +)([a-z0-9_-]{1,24})[.!?]?$/i.exec(
      text.trim().replace(prefix, ''),
    );
  if (!match) return null;
  const key = (match[1] + '_' + match[2]).toUpperCase();
  const value = match[3]!;
  if (
    isSensitiveEnvKey(key) ||
    /SECRET|TOKEN|PASSWORD|PASSWD|AUTH|CREDENTIAL|KEY|COOKIE/i.test(key) ||
    secretKinds(value).length
  )
    return null;
  return 'export:' + key + '=' + value;
}
