// Uploads exported files to this repository as one commit, using the person's own access token.
import { REPO } from './updater.js';

export async function upload(token, files, message, fetcher = (...a) => fetch(...a)) {
  const api = async (path, body, method = body ? 'POST' : 'GET') => {
    const res = await fetcher(`https://api.github.com/repos/${REPO}/${path}`, {
      method, cache: 'no-store', body: body && JSON.stringify(body),
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) throw new Error('GitHub did not accept the token. Make a new one and save it again.');
    if (res.status === 403 || res.status === 404) throw new Error('The token cannot write to this repository. It needs Contents: Read and write.');
    if (!res.ok) throw Object.assign(new Error(`GitHub answered ${res.status}.`), { status: res.status });
    return res.json();
  };
  const tree = [];
  for (const f of files) {   // f = { path, base64 }
    const blob = await api('git/blobs', { content: f.base64, encoding: 'base64' });
    tree.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  for (let attempt = 0; ; attempt++) {
    const head = (await api('git/ref/heads/main')).object.sha;
    const base = (await api(`git/commits/${head}`)).tree.sha;
    const made = await api('git/trees', { base_tree: base, tree });
    const commit = await api('git/commits', { message, tree: made.sha, parents: [head] });
    try { await api('git/refs/heads/main', { sha: commit.sha }, 'PATCH'); return commit.sha; }
    catch (e) { if (e.status !== 422 || attempt >= 2) throw e; }   // main moved while we worked: redo on the new head
  }
}
