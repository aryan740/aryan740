import fs from 'node:fs';
import path from 'node:path';

const USERNAME = 'aryan740';
const MAX_ITEMS = 6;
const README_PATH = path.resolve(process.cwd(), 'README.md');
const START_MARKER = '<!-- ACTIVITY:START -->';
const END_MARKER = '<!-- ACTIVITY:END -->';

const headers = {
  'User-Agent': 'aryan740-profile-updater',
  Accept: 'application/vnd.github+json',
};
if (process.env.GITHUB_TOKEN) {
  headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
}

function formatShortDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

function cleanCommitMsg(msg) {
  if (!msg) return '';
  const firstLine = String(msg).split('\n')[0].trim();
  const safe = firstLine.replace(/\|/g, '-').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return safe.length > 78 ? `${safe.slice(0, 75).trimEnd()}…` : safe;
}

async function fetchLatestCommit(fullName) {
  try {
    const res = await fetch(`https://api.github.com/repos/${fullName}/commits?per_page=1`, { headers });
    if (!res.ok) return null;
    const data = await res.json();
    const latest = Array.isArray(data) ? data[0] : null;
    if (!latest?.commit) return null;
    return {
      iso: latest.commit.author?.date || latest.commit.committer?.date,
      message: cleanCommitMsg(latest.commit.message),
      sha: latest.sha?.slice(0, 7),
      url: latest.html_url,
    };
  } catch {
    return null;
  }
}

async function main() {
  const [eventsRes, reposRes] = await Promise.all([
    fetch(`https://api.github.com/users/${USERNAME}/events/public?per_page=50`, { headers }),
    fetch(`https://api.github.com/users/${USERNAME}/repos?sort=pushed&per_page=12`, { headers }),
  ]);

  // Collect best (newest) entry per repo, keyed by full repo name.
  const byRepo = new Map();

  const record = (repoName, entry) => {
    if (!repoName || repoName === `${USERNAME}/${USERNAME}`) return;
    const ts = new Date(entry.iso).getTime();
    if (!Number.isFinite(ts)) return;
    const existing = byRepo.get(repoName);
    if (!existing || ts > existing.ts) {
      byRepo.set(repoName, { ...entry, repoName, ts });
    }
  };

  if (eventsRes.ok) {
    const events = await eventsRes.json();
    for (const ev of Array.isArray(events) ? events : []) {
      const repoName = ev?.repo?.name;
      if (!repoName || repoName === `${USERNAME}/${USERNAME}`) continue;
      const shortRepo = repoName.replace(`${USERNAME}/`, '');
      const repoUrl = `https://github.com/${repoName}`;

      if (ev.type === 'PushEvent') {
        const commits = ev.payload?.commits || [];
        const latestMsg = cleanCommitMsg(commits[commits.length - 1]?.message);
        const count = ev.payload?.size || commits.length || 1;
        record(repoName, {
          iso: ev.created_at,
          kind: 'push',
          shortRepo,
          repoUrl,
          text: latestMsg
            ? `\`${latestMsg}\``
            : `Pushed ${count === 1 ? '1 commit' : `${count} commits`}`,
        });
      } else if (ev.type === 'PullRequestEvent') {
        const action = ev.payload?.action || 'updated';
        const title = cleanCommitMsg(ev.payload?.pull_request?.title);
        record(repoName, {
          iso: ev.created_at,
          kind: 'pr',
          shortRepo,
          repoUrl,
          text: `${action.charAt(0).toUpperCase() + action.slice(1)} PR${title ? `: \`${title}\`` : ''}`,
        });
      } else if (ev.type === 'ForkEvent') {
        record(repoName, {
          iso: ev.created_at,
          kind: 'fork',
          shortRepo,
          repoUrl,
          text: 'Forked repository',
        });
      } else if (ev.type === 'CreateEvent' && ev.payload?.ref_type === 'repository') {
        record(repoName, {
          iso: ev.created_at,
          kind: 'create',
          shortRepo,
          repoUrl,
          text: 'Created repository',
        });
      }
    }
  }

  // Merge recently pushed own repos directly (avoids GitHub public events lag).
  if (reposRes.ok) {
    const repos = await reposRes.json();
    const candidates = (Array.isArray(repos) ? repos : [])
      .filter((r) => r?.full_name && r.full_name !== `${USERNAME}/${USERNAME}` && !r.fork)
      .slice(0, 8);

    const commits = await Promise.all(
      candidates.map(async (repo) => ({ repo, latest: await fetchLatestCommit(repo.full_name) }))
    );

    for (const { repo, latest } of commits) {
      const iso = latest?.iso || repo.pushed_at || repo.updated_at;
      const summary = latest?.message
        ? `\`${latest.message}\``
        : `Updated${repo.language ? ` (${repo.language})` : ''}`;
      record(repo.full_name, {
        iso,
        kind: 'commit',
        shortRepo: repo.name,
        repoUrl: repo.html_url,
        text: summary,
      });
    }
  }

  // Sort strictly newest → oldest and take top MAX_ITEMS.
  const entries = Array.from(byRepo.values())
    .sort((a, b) => b.ts - a.ts)
    .slice(0, MAX_ITEMS);

  const lines = entries.map(
    (e) => `- **${formatShortDate(e.iso)}** — [${e.shortRepo}](${e.repoUrl}): ${e.text}`
  );

  const readme = fs.readFileSync(README_PATH, 'utf8');
  const startIdx = readme.indexOf(START_MARKER);
  const endIdx = readme.indexOf(END_MARKER);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    throw new Error('Activity markers not found in README.md');
  }

  const block =
    lines.length > 0
      ? lines.join('\n')
      : `- Exploring repositories and building projects on [GitHub](https://github.com/${USERNAME})`;

  const headingRegex = /### Recent GitHub Activity[^\n]*/;
  let updated =
    readme.slice(0, startIdx + START_MARKER.length) +
    '\n' +
    block +
    '\n' +
    readme.slice(endIdx);
  updated = updated.replace(
    headingRegex,
    '### Recent GitHub Activity *(auto-updated every 2 hours via GitHub Actions)*'
  );

  if (updated !== readme) {
    fs.writeFileSync(README_PATH, updated, 'utf8');
    console.log('Updated activity block:\n' + block);
  } else {
    console.log('README.md activity already up to date.');
  }
}

main().catch((err) => {
  console.error('Activity update skipped:', err.message);
  process.exitCode = 1;
});
