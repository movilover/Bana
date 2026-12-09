// Helper for deploy-site-termux.sh. Talks to the GitHub REST API with the token given in BANA_GH_TOKEN.
// The token is only sent in the Authorization header: it is never printed, logged or written to disk.
//   node scripts/github-deploy-helper.mjs check-token   -> token valid + has the scopes a push of workflows needs
//   node scripts/github-deploy-helper.mjs ensure-pages  -> Pages source = "GitHub Actions" (creates / fixes it)
//   node scripts/github-deploy-helper.mjs wait          -> waits for the Actions run of the pushed commit and reports the result
import { execSync } from 'node:child_process';

const API = (process.env.BANA_API_BASE || 'https://api.github.com').replace(/\/$/, '');
const TOKEN = process.env.BANA_GH_TOKEN || '';
const sh = (c) => execSync(c, { encoding: 'utf8' }).trim();

function repoInfo() {
  let slug = process.env.BANA_REPO_SLUG || '';
  if (!slug) {
    const url = sh('git remote get-url origin');
    const m = url.match(/github\.com[:/]+([^/]+)\/([^/]+?)(?:\.git)?\/?$/i);
    if (!m) throw new Error('Cannot read the GitHub owner/repository from the remote URL.');
    slug = `${m[1]}/${m[2]}`;
  }
  const [owner, repo] = slug.split('/');
  const pagesUrl = repo.toLowerCase().endsWith('.github.io') ? `https://${repo}/` : `https://${owner}.github.io/${repo}/`;
  return { slug, owner, repo, pagesUrl };
}

async function gh(path, init = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'bana-deploy-helper',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body, headers: res.headers };
}

const say = (m) => console.log(m);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function checkToken() {
  if (!TOKEN) return say('No token given: git will ask for your password (paste the token there).');
  const r = await gh('/user');
  if (r.status === 401) {
    say('ERROR: GitHub rejected the token (invalid, expired or deleted). Create a new token with "repo" and "workflow" permissions.');
    process.exit(1);
  }
  if (r.status !== 200) {
    say(`WARNING: could not verify the token (HTTP ${r.status}). Continuing; the push will tell if it fails.`);
    return;
  }
  const scopes = (r.headers.get('x-oauth-scopes') || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (scopes.length > 0) {
    const missing = ['repo', 'workflow'].filter((s) => !scopes.includes(s));
    if (missing.length > 0) {
      say(`ERROR: the token is valid but is missing permission: ${missing.join(', ')}. Edit the token on GitHub and tick it, then run the command again.`);
      process.exit(1);
    }
  }
  say(`Token OK (user: ${r.body?.login || 'unknown'}).`);
}

async function ensurePages() {
  if (!TOKEN) return say('Skipping Pages check (no token).');
  const { slug } = repoInfo();
  const r = await gh(`/repos/${slug}/pages`);
  if (r.status === 200) {
    if (r.body?.build_type === 'workflow') return say('GitHub Pages source is already "GitHub Actions".');
    const u = await gh(`/repos/${slug}/pages`, { method: 'PUT', body: JSON.stringify({ build_type: 'workflow' }) });
    return say(u.status === 204 || u.status === 200 ? 'GitHub Pages source switched to "GitHub Actions".' : `WARNING: could not switch Pages source (HTTP ${u.status}). Set it manually: Settings > Pages > Source = GitHub Actions.`);
  }
  if (r.status === 404) {
    const c = await gh(`/repos/${slug}/pages`, { method: 'POST', body: JSON.stringify({ build_type: 'workflow' }) });
    return say(c.status === 201 || c.status === 200 ? 'GitHub Pages enabled with source "GitHub Actions".' : `WARNING: could not enable Pages (HTTP ${c.status}). Set it manually: Settings > Pages > Source = GitHub Actions.`);
  }
  say(`WARNING: could not read the Pages settings (HTTP ${r.status}). Make sure Settings > Pages > Source = GitHub Actions.`);
}

async function waitForDeploy() {
  const { slug, pagesUrl } = repoInfo();
  const sha = sh('git rev-parse HEAD');
  const maxMs = Number(process.env.BANA_WAIT_MS || 12 * 60 * 1000);
  const every = Number(process.env.BANA_POLL_MS || 10000);
  const started = Date.now();
  say(`Watching GitHub Actions for commit ${sha.slice(0, 7)} (up to ${Math.round(maxMs / 60000)} minutes)...`);
  let last = '';
  let pages = null;
  let allRuns = [];
  while (Date.now() - started < maxMs) {
    const r = await gh(`/repos/${slug}/actions/runs?head_sha=${sha}&per_page=20`);
    const runs = r.body?.workflow_runs || [];
    allRuns = runs;
    pages = runs.find((x) => /pages/i.test(x.name || '')) || null;
    const line = runs.map((x) => `${x.name}: ${x.status}${x.conclusion ? '/' + x.conclusion : ''}`).join(' | ') || 'waiting for the run to start...';
    if (line !== last) say(`  ${line}`);
    last = line;
    if (pages && pages.status === 'completed') break;
    if (!pages && Date.now() - started > 120000 && runs.length === 0) {
      say(`No workflow run started. Check ${`https://github.com/${slug}/actions`} (are Actions enabled for this repository?).`);
      return;
    }
    await sleep(every);
  }
  if (!pages || pages.status !== 'completed') {
    say(`Still running or not finished. Follow it here: https://github.com/${slug}/actions`);
    return;
  }
  // The test/CI workflow runs next to the Pages workflow: show its result too, so a red check never goes unexplained.
  const reportOthers = async () => {
    for (const run of allRuns) {
      if (run.id === pages.id) continue;
      if (run.status !== 'completed') {
        say(`  Other check "${run.name}" is still running: ${run.html_url}`);
        continue;
      }
      if (run.conclusion === 'success') {
        say(`  Other check "${run.name}": passed.`);
        continue;
      }
      say(`  Other check "${run.name}": ${run.conclusion}. Details: ${run.html_url}`);
      const jj = await gh(`/repos/${slug}/actions/runs/${run.id}/jobs`);
      for (const job of jj.body?.jobs || []) {
        for (const step of job.steps || []) {
          if (step.conclusion === 'failure') say(`    Failed step: ${job.name} > ${step.name}`);
        }
      }
    }
  };
  if (pages.conclusion === 'success') {
    say('');
    say('DEPLOY SUCCESS.');
    say(`  User site : ${pagesUrl}`);
    say(`  Admin     : ${pagesUrl}admin/`);
    try {
      const probe = await fetch(pagesUrl, { method: 'HEAD' });
      say(`  Live check: HTTP ${probe.status}${probe.status === 200 ? ' (site is up)' : ' (the CDN can take a minute: refresh later)'}`);
    } catch {
      say('  Live check: could not reach the site from this phone right now.');
    }
    await reportOthers();
    return;
  }
  say('');
  say(`DEPLOY FAILED (${pages.conclusion}). Details: ${pages.html_url}`);
  const j = await gh(`/repos/${slug}/actions/runs/${pages.id}/jobs`);
  for (const job of j.body?.jobs || []) {
    for (const step of job.steps || []) {
      if (step.conclusion === 'failure') say(`  Failed step: ${job.name} > ${step.name}`);
    }
  }
  await reportOthers();
  say('Send me the failed step name above (and the last lines of its log) and I will fix it.');
  process.exit(2);
}

const cmd = process.argv[2];
try {
  if (cmd === 'check-token') await checkToken();
  else if (cmd === 'ensure-pages') await ensurePages();
  else if (cmd === 'wait') await waitForDeploy();
  else {
    console.log('usage: github-deploy-helper.mjs check-token | ensure-pages | wait');
    process.exit(1);
  }
} catch (e) {
  console.log(`Helper problem: ${e.message}`);
  process.exit(cmd === 'check-token' ? 1 : 0);
}
