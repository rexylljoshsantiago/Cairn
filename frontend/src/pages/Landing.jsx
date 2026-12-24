import { useEffect, useRef } from 'react';
import { loginUrl } from '../api.js';
import Icon, { BrandMark } from '../components/Icon.jsx';

const FEATURES = [
  { icon: 'arrow', title: 'Know when to pull', text: 'The moment a teammate pushes to main, everyone else sees a banner with who pushed and the exact command to run.' },
  { icon: 'file', title: 'See what changed', text: 'Read the commit messages and the changed lines before you pull, and see which files clash with your own work.' },
  { icon: 'board', title: 'A board that moves itself', text: 'Write #3 in a commit or pull request and card 3 moves to In progress, In review and Done on its own.' },
  { icon: 'team', title: 'See who is active', text: 'A square for every day, for every member, like the GitHub graph. Quiet teammates are easy to spot.' },
  { icon: 'folder', title: 'Browse the project files', text: 'The folder structure of your repository, with recent changes marked by who made them and when.' },
  { icon: 'overview', title: 'Warns about overlapping work', text: 'When two people edit the same file on different branches, both get a heads-up before it becomes a merge conflict.' },
];

const STEPS = [
  { n: 1, title: 'Sign in with GitHub', text: 'No new password. Cairn only reads your repositories and adds a webhook.' },
  { n: 2, title: 'Create a project', text: 'Pick your group\'s repository, then send the invite link to your teammates.' },
  { n: 3, title: 'Just keep pushing', text: 'Cairn listens to GitHub. Your board, activity and pull reminders update by themselves.' },
];

// Paste your Facebook profile link between the quotes (for example 'https://www.facebook.com/your.name').
// While it is empty, the name shows as plain text instead of a link.
const FACEBOOK_URL = '';
const FACEBOOK_NAME = 'Rexyll Santiago';

const FAQ = [
  ['Is it free?', 'Yes. Cairn runs on free hosting and a free database, and it costs your group nothing.'],
  ['Does it change my code?', 'No. Cairn never writes to your repository. It only reads it and listens to GitHub\'s webhook messages.'],
  ['What does it ask GitHub for?', 'Permission to read your public repositories and to add one webhook. Private repositories are optional and only asked for when you choose to use one.'],
  ['Does it work on a phone?', 'Yes. It fits any screen, and you can install it on your home screen like an app.'],
];

export default function Landing() {
  const root = useRef(null);

  // Fade sections in as they scroll into view. Content stays visible if scripting or
  // IntersectionObserver is unavailable, or if the visitor prefers reduced motion.
  useEffect(() => {
    const el = root.current;
    if (!el || !('IntersectionObserver' in window)) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const targets = el.querySelectorAll('.lp-shot, .lp-section, .lp-final');
    el.classList.add('lp-anim');
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      }),
      { threshold: 0.12, rootMargin: '0px 0px -6% 0px' }
    );
    targets.forEach((t) => io.observe(t));
    return () => { io.disconnect(); el.classList.remove('lp-anim'); };
  }, []);

  return (
    <div className="lp" ref={root}>
      <header className="lp-nav">
        <a href="/" className="brand"><BrandMark size={34} /><span>Cairn</span></a>
        <nav aria-label="Page sections">
          <a href="#features">Features</a>
          <a href="#how">How it works</a>
          <a href="#faq">FAQ</a>
        </nav>
        <a className="btn small" href={loginUrl}><Icon name="github" size={16} /> Sign in</a>
      </header>

      <section className="lp-hero">
        <div className="lp-hero-text">
          <p className="lp-eyebrow">For group projects on GitHub</p>
          <h1>Know when to <em>pull.</em></h1>
          <p className="lp-lead">
            Cairn watches your group's repository and tells everyone what changed, who is doing what, and when it is
            time to pull. No more "did you push?" in the group chat.
          </p>
          <div className="lp-cta">
            <a className="btn lp-big" href={loginUrl}><Icon name="github" size={20} /> Continue with GitHub</a>
            <a className="btn secondary lp-big" href="#how">See how it works</a>
          </div>
          <ul className="lp-chips">
            <li>Free</li>
            <li>Works on your phone</li>
            <li>No new password</li>
          </ul>
        </div>
        <div className="lp-hero-art" aria-hidden="true">
          <div className="lp-blob" />
          <img className="lp-otter" src="/mascot.png" alt="" />
          <div className="lp-float lp-float-a"><span className="dot" /> <strong>maria</strong> pushed 3 commits to <code>main</code></div>
          <div className="lp-float lp-float-b">Time to pull <code>git pull origin main</code></div>
        </div>
      </section>

      <section className="lp-shot lp-wide" aria-label="Pull banner and changes preview">
        <div className="lp-window">
          <img src="/landing/pull.webp" alt="The Time to pull banner with the changed files and lines shown below it" width="1536" height="1372" loading="lazy" />
        </div>
        <p className="lp-caption">Read what a teammate pushed before you pull it, and see which files you are also editing.</p>
      </section>

      <section id="features" className="lp-section">
        <p className="lp-eyebrow">Features</p>
        <h2>Everything a student group needs, nothing it doesn't</h2>
        <div className="lp-grid">
          {FEATURES.map((f) => (
            <article key={f.title} className="lp-card">
              <span className="lp-ico"><Icon name={f.icon} size={20} /></span>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="lp-section lp-split">
        <div>
          <p className="lp-eyebrow">Task board</p>
          <h2>Type <code>#3</code>. The card moves.</h2>
          <p className="lp-lead">
            Mention a task number in a commit message or a pull request title. A commit starts the card, a pull request
            puts it in review, and merging it finishes the job. Cairn leaves a note on the card saying why it moved.
          </p>
          <pre className="lp-code"><code>git commit -m "Add search page #4"</code></pre>
        </div>
        <div className="lp-window"><img src="/landing/board.webp" alt="A board with four columns: To do, In progress, In review and Done" width="1536" height="564" loading="lazy" /></div>
      </section>

      <section className="lp-section lp-split rev">
        <div>
          <p className="lp-eyebrow">Project files</p>
          <h2>Always see where the work happened</h2>
          <p className="lp-lead">
            Browse your repository's folders inside Cairn. Files changed in the last two weeks carry a mark with the name
            of the person and the time. Tap it to see exactly what they changed.
          </p>
        </div>
        <div className="lp-window"><img src="/landing/files.webp" alt="The folder tree of a project with recently changed files marked" width="1536" height="1180" loading="lazy" /></div>
      </section>

      <section id="how" className="lp-section">
        <p className="lp-eyebrow">How it works</p>
        <h2>Ready in about five minutes</h2>
        <ol className="lp-steps">
          {STEPS.map((s) => (
            <li key={s.n} className="lp-card">
              <span className="lp-num">{s.n}</span>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="lp-section lp-trust">
        <div className="lp-trust-card">
          <h2>Built to be honest about your data</h2>
          <ul>
            <li>Cairn never changes your code. It only reads, and listens to GitHub.</li>
            <li>Your GitHub login token is stored encrypted.</li>
            <li>Private repositories are opt-in, because GitHub's permission for them is wide.</li>
            <li>Discord messages are optional and can be switched off for each kind of event.</li>
          </ul>
        </div>
      </section>

      <section id="faq" className="lp-section">
        <p className="lp-eyebrow">Questions</p>
        <h2>Good to know</h2>
        <div className="lp-faq">
          {FAQ.map(([q, a]) => (
            <details key={q}>
              <summary>{q}</summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="lp-final">
        <img src="/mascot.png" alt="" className="lp-final-otter" />
        <h2>Stop asking "did you push?"</h2>
        <p>Sign in with GitHub and have your group connected in minutes.</p>
        <a className="btn lp-big" href={loginUrl}><Icon name="github" size={20} /> Continue with GitHub</a>
      </section>

      <div className="lp-footband">
        <footer className="lp-foot">
          <a href="/" className="lp-foot-brand"><BrandMark size={30} /><span>Cairn</span></a>
          <div className="lp-foot-contact">
            <span>Questions or feedback? Email us</span>
            <a href="mailto:rexyllsantiago1@gmail.com">rexyllsantiago1@gmail.com</a>
            {FACEBOOK_URL ? (
              <a className="fb" href={FACEBOOK_URL} target="_blank" rel="noopener noreferrer">Facebook: {FACEBOOK_NAME}</a>
            ) : (
              <span className="fb">Facebook: {FACEBOOK_NAME}</span>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
