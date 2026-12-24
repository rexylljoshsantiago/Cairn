import { useState } from 'react';
import { copyText } from '../api.js';

// A plain-language Git cheat sheet. <branch> style placeholders are things you replace.
const GROUPS = [
  { title: 'Start', items: [
    ['git clone <repo-url>', 'Download the project to your computer (once).'],
    ['git status', 'See what you changed and which branch you are on.'],
    ['git branch --show-current', 'Print the name of your current branch.'],
  ]},
  { title: 'Stay up to date (what Cairn tells you to do)', items: [
    ['git pull origin main', 'Get your teammates\' new work from main. Do this when Cairn says "Time to pull".'],
    ['git fetch', 'Look at what is new on GitHub without changing your files yet.'],
    ['git log --oneline -10', 'See the last 10 commits in short form.'],
    ['git diff', 'See your changes that are not committed yet.'],
  ]},
  { title: 'Work on a feature', items: [
    ['git switch -c feature/<name>', 'Make a new branch for your task and move to it.'],
    ['git switch <branch>', 'Move to another branch.'],
    ['git add .', 'Stage all your changes for the next commit.'],
    ['git commit -m "Add login form #3"', 'Save a snapshot. Writing #3 links it to task 3 on the Cairn board.'],
    ['git push -u origin feature/<name>', 'Upload a new branch to GitHub the first time.'],
    ['git push', 'Upload your new commits.'],
  ]},
  { title: 'Bring work together', items: [
    ['git switch main && git pull origin main', 'Update main on your computer.'],
    ['git switch feature/<name> && git merge main', 'Bring the latest main into your branch before opening a pull request.'],
    ['git merge --abort', 'Cancel a merge that went wrong and go back to before it.'],
  ]},
  { title: 'Fix mistakes', items: [
    ['git restore <file>', 'Throw away your uncommitted changes in one file.'],
    ['git restore --staged <file>', 'Un-stage a file but keep your changes.'],
    ['git commit --amend -m "New message"', 'Fix the message of your last commit (only if you have not pushed it).'],
    ['git revert <commit-id>', 'Undo a pushed commit by adding a new commit that cancels it. Safe for teams.'],
    ['git stash', 'Hide your unfinished changes for a moment. Bring them back with git stash pop.'],
  ]},
];

function Row({ cmd, note }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    if (await copyText(cmd)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    }
  }
  return (
    <li className="cmd-row">
      <div>
        <code>{cmd}</code>
        <span className="muted small-text">{note}</span>
      </div>
      <button type="button" className="btn small secondary" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
    </li>
  );
}

export default function Commands() {
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const groups = GROUPS.map((g) => ({
    ...g,
    items: g.items.filter(([c, n]) => !needle || c.toLowerCase().includes(needle) || n.toLowerCase().includes(needle)),
  })).filter((g) => g.items.length);

  return (
    <>
      <p className="eyebrow">Help</p>
      <h1 className="page-title">Git commands</h1>
      <p className="page-lead">
        The ones you need most in a group project. Replace anything in &lt;angle brackets&gt;, and use
        <code> master </code> instead of <code>main</code> if your repository does.
      </p>
      <input
        className="cmd-search"
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search, e.g. undo, branch, pull"
        aria-label="Search commands"
      />
      {groups.length === 0 && <p className="muted">Nothing matches “{q}”.</p>}
      {groups.map((g) => (
        <div className="panel" key={g.title}>
          <h2>{g.title}</h2>
          <ul className="cmd-list">
            {g.items.map(([c, n]) => <Row key={c} cmd={c} note={n} />)}
          </ul>
        </div>
      ))}
    </>
  );
}
