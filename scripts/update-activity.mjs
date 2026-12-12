import fs from 'node:fs';
import path from 'node:path';

const USERNAME = 'aryan740';
const README_PATH = path.resolve(process.cwd(), 'README.md');
const START_MARKER = '<!-- ACTIVITY:START -->';
const END_MARKER = '<!-- ACTIVITY:END -->';

function formatShortDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function summarizeEvent(event) {
  const repoName = event?.repo?.name || '';
  const shortRepo = repoName.replace(`${USERNAME}/`, '');
  const repoUrl = `https://github.com/${repoName}`;
  const when = formatShortDate(event.created_at);

  switch (event.type) {
    case 'PushEvent': {
      const count = event.payload?.size || event.payload?.commits?.length || 1;
      const label = count === 1 ? '1 commit' : `${count} commits`;
      return `- **${when}** — Pushed ${label} to [${shortRepo}](${repoUrl})`;
    }
    case 'CreateEvent': {
      const refType = event.payload?.ref_type || 'branch';
      return `- **${when}** — Created ${refType} in [${shortRepo}](${repoUrl})`;
    }
    case 'PullRequestEvent': {
      const action = event.payload?.action || 'updated';
      return `- **${when}** — ${action.charAt(0).toUpperCase() + action.slice(1)} a PR in [${shortRepo}](${repoUrl})`;
    }
    case 'IssuesEvent': {
      const action = event.payload?.action || 'updated';
      return `- **${when}** — ${action.charAt(0).toUpperCase() + action.slice(1)} an issue in [${shortRepo}](${repoUrl})`;
    }
    case 'WatchEvent':
      return `- **${when}** — Starred [${repoName}](${repoUrl})`;
    case 'ForkEvent':
      return `- **${when}** — Forked [${repoName}](${repoUrl})`;
    default:
      return null;
  }
}

async function main() {
  const headers = {
    'User-Agent': 'aryan740-profile-updater',
    Accept: 'application/vnd.github+json',
  };
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  const [eventsRes, reposRes] = await Promise.all([
    fetch(`https://api.github.com/users/${USERNAME}/events/public?per_page=30`, { headers }),
    fetch(`https://api.github.com/users/${USERNAME}/repos?sort=pushed&per_page=10`, { headers })
  ]);

  const lines = [];
  const seenRepos = new Set();

  if (eventsRes.ok) {
    const events = await eventsRes.json();
    for (const event of Array.isArray(events) ? events : []) {
      const repoName = event?.repo?.name;
      if (!repoName || repoName === `${USERNAME}/${USERNAME}` || seenRepos.has(repoName)) continue;
      const summary = summarizeEvent(event);
      if (!summary) continue;
      seenRepos.add(repoName);
      lines.push(summary);
      if (lines.length >= 5) break;
    }
  }

  if (lines.length < 5 && reposRes.ok) {
    const repos = await reposRes.json();
    for (const repo of Array.isArray(repos) ? repos : []) {
      if (!repo?.full_name || repo.full_name === `${USERNAME}/${USERNAME}` || repo.fork || seenRepos.has(repo.full_name)) {
        continue;
      }
      seenRepos.add(repo.full_name);
      const when = formatShortDate(repo.pushed_at || repo.updated_at);
      const lang = repo.language ? ` (${repo.language})` : '';
      lines.push(`- **${when}** — Updated [${repo.name}](${repo.html_url})${lang}`);
      if (lines.length >= 5) break;
    }
  }

  const readme = fs.readFileSync(README_PATH, 'utf8');
  const startIdx = readme.indexOf(START_MARKER);
  const endIdx = readme.indexOf(END_MARKER);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    throw new Error('Activity markers not found in README.md');
  }

  const block = lines.length > 0
    ? lines.join('\n')
    : `- Exploring repositories and building projects on [GitHub](https://github.com/${USERNAME})`;

  const updated =
    readme.slice(0, startIdx + START_MARKER.length) +
    '\n' +
    block +
    '\n' +
    readme.slice(endIdx);

  if (updated !== readme) {
    fs.writeFileSync(README_PATH, updated, 'utf8');
    console.log('README.md activity updated.');
  } else {
    console.log('README.md activity already up to date.');
  }
}

main().catch((err) => {
  console.error('Activity update skipped:', err.message);
  process.exitCode = 1;
});
