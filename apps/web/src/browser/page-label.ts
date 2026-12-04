const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;

function bare(text: string): string {
  return text
    .trim()
    .replace(SCHEME, '')
    .replace(/^www\./i, '')
    .replace(/\/+$/, '')
    .toLowerCase();
}

function readable(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

export function addressLabel(url: string): string {
  if (!URL.canParse(url)) return url;
  const parsed = new URL(url);
  const host = parsed.host.replace(/^www\./i, '');
  const path = readable(parsed.pathname).replace(/\/+$/, '');
  return host === '' ? url : `${host}${path}`;
}

export function isAddressTitle(title: string, url: string): boolean {
  const shown = bare(title);
  if (shown === '') return true;
  if (SCHEME.test(title.trim())) return true;
  const address = bare(url);
  return shown === address || shown === bare(address.split(/[?#]/)[0] ?? '');
}

export function pageLabel(title: string, url: string): string {
  return isAddressTitle(title, url) ? addressLabel(url) : title.trim();
}

export function pageAddress(title: string, url: string): string | null {
  if (!isAddressTitle(title, url)) return url;
  const plain = URL.canParse(url) && new URL(url).search === '' && new URL(url).hash === '';
  return plain ? null : url;
}
