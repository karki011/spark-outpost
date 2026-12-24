import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { writeFileSync, readFileSync } from 'node:fs';

const [action, file, repo, identity, digest] = globalThis.process.argv.slice(2);
if (action === 'request') {
  const token = randomBytes(32).toString('hex');
  writeFileSync(file, 'SPARK_GITHUB_GATEWAY_TOKEN=' + token + '\n', { mode: 0o600, flag: 'wx' });
  globalThis.console.log(createHash('sha256').update(token).digest('hex'));
} else {
  if (
    !['grant', 'revoke'].includes(action) ||
    !/^[\w.-]+\/[\w.-]+$/.test(repo) ||
    !/^[a-f0-9]{64}$/.test(digest)
  )
    throw Error('Expected grant|revoke config owner/repo login|id digest');
  const { origin, ADMIN_TOKEN, REPO_ID, INSTALLATION_ID } = JSON.parse(readFileSync(file, 'utf8'));
  if (
    new globalThis.URL(origin).origin !== origin ||
    !origin.startsWith('https://') ||
    !ADMIN_TOKEN
  )
    throw Error('Check the operator config');
  let user = identity;
  if (action === 'grant') {
    if (!/^[\w-]+$/.test(identity)) throw Error('Invalid login');
    const api = (path) =>
      JSON.parse(
        execFileSync('gh', ['api', '--hostname', 'github.com', 'repos/' + repo + path], {
          encoding: 'utf8',
        }),
      );
    const target = api('');
    if (String(target.id) !== REPO_ID || !target.permissions?.admin)
      throw Error('Expected repository admin');
    const member = api('/collaborators/' + identity + '/permission');
    if (
      !['admin', 'maintain', 'write'].includes(member.permission) ||
      member.user?.login?.toLowerCase() !== identity.toLowerCase()
    )
      throw Error('Expected a verified writer');
    user = String(member.user.id);
  }
  if (!/^[1-9]\d{0,15}$/.test(user)) throw Error('Invalid GitHub ID');
  const result = await globalThis.fetch(origin + '/v1/grants', {
    method: action === 'grant' ? 'POST' : 'DELETE',
    redirect: 'error',
    headers: {
      Authorization: 'Bearer ' + ADMIN_TOKEN,
      'X-Repo-Id': REPO_ID,
      'X-Installation-Id': INSTALLATION_ID,
      'X-Device-Digest': digest,
      'X-Github-User': user,
    },
  });
  if (result.status !== 204) throw Error('Grant operation failed: ' + result.status);
  globalThis.console.log(action, user);
}
