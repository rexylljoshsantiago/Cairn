import { useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from '../components/Icon.jsx';

// A plain-language manual for the whole app. Each part opens and closes.
const SECTIONS = [
  {
    id: 'start',
    title: 'Quick start (5 minutes)',
    body: (
      <ol>
        <li><strong>Sign in with GitHub.</strong> There is no separate password. Cairn only asks for what it needs: to read your repositories and to add a webhook.</li>
        <li><strong>Create a project.</strong> On the home page, give it a name and pick the GitHub repository your group uses. The repository is required, and Cairn checks that it exists.</li>
        <li><strong>Invite your group.</strong> Open the project, then <em>Team</em>, and copy the invite link. Teammates open it, sign in and press Join.</li>
        <li><strong>Check the webhook.</strong> The project header should say <em>Webhook connected</em>. That is how GitHub tells Cairn about every push. If it does not, see "Something is not working" below.</li>
        <li><strong>Push something.</strong> Within a few seconds it shows up in Recent activity, and your teammates see a "Time to pull" banner.</li>
      </ol>
    ),
  },
  {
    id: 'pull',
    title: 'The "Time to pull" banner',
    body: (
      <>
        <p>This is the main idea of Cairn. When a teammate pushes to the main branch, everyone else sees a banner at the top of the project saying who pushed and how many commits. A red dot also appears next to the project in the menu, and the browser tab title changes.</p>
        <ul>
          <li>It only counts pushes by <strong>other people</strong> to the <strong>main branch</strong>, because that is what <code>git pull</code> brings in.</li>
          <li>Press <strong>Copy</strong> to copy the command, run it in your project folder, then press <strong>I have pulled</strong>. The banner goes away until the next push.</li>
          <li>Press <strong>See what changed</strong> to read the commit messages and the files before you pull.</li>
          <li>The first time you open a project, Cairn starts counting from that moment, so old history is not announced as new.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'changes',
    title: 'See what changed in a push',
    body: (
      <>
        <p>Under the banner, and on every push in <em>Recent activity</em>, press <strong>See what changed</strong>.</p>
        <ul>
          <li>You see the commit messages and each file with how many lines were added (green) and removed (red).</li>
          <li>Tap a file to see the changed lines, like on GitHub.</li>
          <li>A file marked <strong>you edit this</strong> is also in your own unmerged work. Pull carefully, because it may clash with your changes.</li>
          <li>Pictures and very large changes have no preview. Cairn links to GitHub for those.</li>
          <li>Pushes made before this feature existed show a short note instead.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'files',
    title: 'The Files page',
    body: (
      <>
        <p><em>Files</em> in the project menu shows the folders of the main branch. Files changed in the last 14 days carry a mark such as <em>edited by maria · 2 h ago</em>. Tap the mark to see what that push changed. Use the search box to find a file, or turn on <em>Only recent changes</em>. Tapping a file name opens it on GitHub.</p>
      </>
    ),
  },
  {
    id: 'board',
    title: 'The task board',
    body: (
      <>
        <p>The <em>Board</em> has four columns: <strong>To do, In progress, In review, Done</strong>. Add a task with the box at the top, assign it to a teammate, and drag cards between columns. Tap a card to edit it.</p>
        <p>Every task has a number like <code>#3</code>. Write that number in a commit message or a pull request title and the card moves by itself:</p>
        <ul>
          <li>A commit that mentions <code>#3</code> moves it from To do to <strong>In progress</strong>. Example: <code>git commit -m "Add login form #3"</code></li>
          <li>Opening a pull request that mentions it moves the card to <strong>In review</strong>. A draft pull request only moves it to In progress.</li>
          <li>Merging the pull request moves it to <strong>Done</strong>. If the pull request is closed without merging, the card goes back to In progress.</li>
        </ul>
        <p>Cards only move forward by themselves, so Cairn never undoes your manual choice. Each automatic move leaves a small note on the card saying why.</p>
      </>
    ),
  },
  {
    id: 'overview',
    title: 'Overview: who is active',
    body: (
      <>
        <p>The <em>Overview</em> page counts commits, pushes and pull requests for the last 7, 30 or 90 days. <strong>Who is active</strong> shows one square per day for the last 8 weeks for each person, like the GitHub contribution graph. Darker squares mean more commits and merged pull requests that day.</p>
        <ul>
          <li>The dot next to a name is green when the person did something in the last 3 days, yellow within a week, and red after that.</li>
          <li>Cairn matches commits to people by their GitHub name or e-mail. If a commit cannot be matched, it still counts in <em>Whole team</em>.</li>
          <li>Press <strong>Sync from GitHub</strong> to load older activity (the main branch, up to 90 days). New activity arrives by itself.</li>
        </ul>
      </>
    ),
  },
  {
    id: 'overlap',
    title: 'Overlapping work warning',
    body: (
      <>
        <p>When two people change the <strong>same file on different branches</strong> that are not merged yet, Cairn shows a yellow warning to both of them, lists it on the Overview, and can tell your Discord. Talk to each other before merging so nobody redoes work.</p>
        <p>It ignores lock files and build folders, only looks at the last 21 days, and clears by itself when a branch is merged or deleted. It only sees pushes that arrive after the webhook was connected.</p>
      </>
    ),
  },
  {
    id: 'team',
    title: 'Team and invites',
    body: (
      <>
        <p>The <em>Team</em> page lists the members and the people GitHub says can access the repository. If someone is a member of the project but has no access to the repository, Cairn tells you, so you can add them as a collaborator on GitHub.</p>
        <p>The owner is whoever created the project. Only the owner can open <em>Settings</em>, change the repository, connect Discord, remove other members, or delete the project. Members can leave a project by themselves. The owner cannot leave, only delete it.</p>
      </>
    ),
  },
  {
    id: 'discord',
    title: 'Discord notifications (owner)',
    body: (
      <>
        <p>Cairn can post in your group's Discord channel. In Discord open the channel's settings, then <em>Integrations → Webhooks → New Webhook → Copy Webhook URL</em>. In Cairn go to <em>Settings → Discord notifications</em>, paste it, press <strong>Connect</strong>, then <strong>Send test message</strong>.</p>
        <p>You choose which messages to send: pushes to the main branch, pull requests, cards that moved by themselves, and overlapping work. Keep the link private, because anyone who has it can post in your channel.</p>
      </>
    ),
  },
  {
    id: 'private',
    title: 'Private repositories',
    body: (
      <>
        <p>Private repositories work, but GitHub only has one all-or-nothing permission for them, which reaches all of your private repositories. So Cairn asks for it only when you press <strong>Allow private repositories</strong> in Settings or when you pick a private repository.</p>
        <p>To join a private project, GitHub must confirm that the person already has access to the repository.</p>
      </>
    ),
  },
  {
    id: 'phone',
    title: 'Use it on your phone',
    body: (
      <>
        <p>Cairn works in any phone browser, and you can install it like an app. On Android open it in Chrome and choose <em>Install app</em>. On iPhone open it in Safari, tap <em>Share</em>, then <em>Add to Home Screen</em>. On a phone the menu is the bar at the bottom of the screen. Use <strong>Menu</strong> for Settings, the theme switch and Log out.</p>
        <p>It needs an internet connection. Your data is never saved on the phone.</p>
      </>
    ),
  },
  {
    id: 'help',
    title: 'Something is not working',
    body: (
      <dl>
        <dt>"Webhook not connected"</dt>
        <dd>Only someone who is an admin of the repository can create the webhook. Ask the owner of the repository to open <em>Settings → GitHub webhook</em> and press <em>Create webhook automatically</em>, or follow "Add it by hand" on that page.</dd>
        <dt>Nothing shows up after I push</dt>
        <dd>Check the webhook status in Settings. On GitHub, open the repository's <em>Settings → Webhooks</em> and look at recent deliveries for a red mark. Pushes to tags are ignored.</dd>
        <dt>The first page load is slow</dt>
        <dd>On the free hosting plan the app falls asleep after about 15 minutes without visitors. The first visit takes up to a minute to wake it.</dd>
        <dt>"Sign in again" appears</dt>
        <dd>GitHub no longer accepts your saved login, or the app needs a new permission. Press the button and approve.</dd>
        <dt>My commits do not show for me</dt>
        <dd>Git uses the name and e-mail from <code>git config</code>. Set the same e-mail you use on GitHub: <code>git config --global user.email "you@example.com"</code>.</dd>
        <dt>A card did not move</dt>
        <dd>The number must be written like <code>#3</code> and the task must exist in this project. Merge commits like "Merge pull request #5" are ignored for the pull request's own number.</dd>
      </dl>
    ),
  },
];

export default function Guide() {
  const [open, setOpen] = useState(() => new Set(['start']));
  const all = open.size === SECTIONS.length;
  const toggle = (id) =>
    setOpen((cur) => {
      const s = new Set(cur);
      s.has(id) ? s.delete(id) : s.add(id);
      return s;
    });

  return (
    <>
      <p className="eyebrow">Help</p>
      <h1 className="page-title">How Cairn works</h1>
      <p className="page-lead">
        Cairn watches your group's GitHub repository and tells everyone what changed, who is doing what, and when to pull.
        New to Git? The <Link to="/commands">Git commands</Link> page has the commands you need.
      </p>
      <div className="guide-tools">
        <button type="button" className="btn small secondary" onClick={() => setOpen(all ? new Set() : new Set(SECTIONS.map((s) => s.id)))}>
          {all ? 'Collapse all' : 'Expand all'}
        </button>
      </div>
      <div className="guide">
        {SECTIONS.map((s, i) => (
          <section key={s.id} id={s.id} className={`guide-item${open.has(s.id) ? ' open' : ''}`}>
            <button type="button" className="guide-head" onClick={() => toggle(s.id)} aria-expanded={open.has(s.id)} aria-controls={`${s.id}-body`}>
              <span className="guide-num">{i + 1}</span>
              <span className="guide-title">{s.title}</span>
              <span className="guide-chev"><Icon name="chevron" size={16} /></span>
            </button>
            {open.has(s.id) && <div className="guide-body" id={`${s.id}-body`}>{s.body}</div>}
          </section>
        ))}
      </div>
    </>
  );
}
