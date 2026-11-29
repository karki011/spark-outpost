import { REDACTED_MARKER } from '@spark-outpost/contracts';

const NEVER_SAVED = 'It is never saved or shown.';

const REASONS: Record<string, string> = {
  secret_value: `Spark hid a value from one of this project's secret files, such as .env. ${NEVER_SAVED}`,
  secret_file: `Spark hid the contents of a secret file, such as .env. ${NEVER_SAVED}`,
  env: `Spark hid the value of a setting whose name looks like a key or password. ${NEVER_SAVED}`,
  url_password: `Spark hid the password inside a web address. ${NEVER_SAVED}`,
  jwt: `Spark hid a sign-in token (a JWT). ${NEVER_SAVED}`,
  private_key: `Spark hid a private key. ${NEVER_SAVED}`,
  bearer: `Spark hid the token in an Authorization header. ${NEVER_SAVED}`,
  basic_auth: `Spark hid the username and password in an Authorization header. ${NEVER_SAVED}`,
  authorization: `Spark hid the value of an Authorization field. ${NEVER_SAVED}`,
  api_key: `Spark hid something that looks like an API key. ${NEVER_SAVED}`,
  aws_key: `Spark hid something that looks like an AWS access key. ${NEVER_SAVED}`,
  github_token: `Spark hid something that looks like a GitHub token. ${NEVER_SAVED}`,
  slack_token: `Spark hid something that looks like a Slack token. ${NEVER_SAVED}`,
  encoded_token: `Spark hid a token written in encoded form. ${NEVER_SAVED}`,
  token: `Spark hid the value of a field whose name looks like a token. ${NEVER_SAVED}`,
  password: `Spark hid the value of a field whose name looks like a password. ${NEVER_SAVED}`,
  secret: `Spark hid the value of a field whose name looks like a secret. ${NEVER_SAVED}`,
  credential: `Spark hid the value of a field whose name looks like a credential. ${NEVER_SAVED}`,
  account_email: `Spark hid the email address of a signed-in account. ${NEVER_SAVED}`,
  mcp_secret: `Spark hid a key or token from an MCP server's settings. ${NEVER_SAVED}`,
};

const UNKNOWN_REASON = `Spark hid text that looks like a secret. ${NEVER_SAVED}`;

export function hiddenReason(kind: string): string {
  return Object.hasOwn(REASONS, kind) ? REASONS[kind]! : UNKNOWN_REASON;
}

export interface MarkerPart {
  text: string;
  kind: string | null;
}

function kindOf(marker: string): string {
  return marker.slice('[redacted:'.length, -1);
}

export function hasMarker(text: string): boolean {
  return text.includes('[redacted:') && text.search(REDACTED_MARKER) !== -1;
}

export function markerParts(text: string): MarkerPart[] {
  if (!text.includes('[redacted:')) return [{ text, kind: null }];
  const parts: MarkerPart[] = [];
  let from = 0;
  for (const found of text.matchAll(REDACTED_MARKER)) {
    if (found.index > from) parts.push({ text: text.slice(from, found.index), kind: null });
    parts.push({ text: found[0], kind: kindOf(found[0]) });
    from = found.index + found[0].length;
  }
  if (from < text.length || parts.length === 0) parts.push({ text: text.slice(from), kind: null });
  return parts;
}

export interface MarkerPiece<Segment> extends MarkerPart {
  segment: Segment;
}

export function markerPieces<Segment extends { text: string }>(
  segments: readonly Segment[],
): MarkerPiece<Segment>[] {
  const line = segments.map((segment) => segment.text).join('');
  if (!hasMarker(line))
    return segments.map((segment) => ({ segment, text: segment.text, kind: null }));
  const pieces: MarkerPiece<Segment>[] = [];
  let index = 0;
  let within = 0;
  for (const part of markerParts(line)) {
    let left = part.text.length;
    const owner = segments[index];
    if (part.kind !== null && owner) pieces.push({ segment: owner, ...part });
    while (left > 0) {
      const segment = segments[index]!;
      const taken = Math.min(left, segment.text.length - within);
      if (part.kind === null && taken > 0) {
        pieces.push({ segment, text: segment.text.slice(within, within + taken), kind: null });
      }
      left -= taken;
      within += taken;
      if (within === segment.text.length) {
        index += 1;
        within = 0;
      }
    }
  }
  return pieces;
}
