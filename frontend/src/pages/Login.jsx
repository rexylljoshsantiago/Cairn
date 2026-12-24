import { loginUrl } from '../api.js';
import Icon, { BrandMark } from '../components/Icon.jsx';

export default function Login({ error, returnTo, afterLoginKey }) {
  // Remember where the person was heading so we can send them back after GitHub login.
  function rememberPage() {
    try {
      if (returnTo && returnTo !== '/') sessionStorage.setItem(afterLoginKey, returnTo);
    } catch {
      /* ignore */
    }
  }

  return (
    <main className="signin">
      <section className="signin-art">
        <div className="brand" style={{ padding: 0 }}>
          <BrandMark size={44} />
          <span>Cairn</span>
        </div>
        <div>
          <h2>Know when to <em>pull.</em></h2>
          <p>
            Cairn is a task board for your group project. It listens to GitHub, so everyone sees
            what changed and who is doing what.
          </p>
          <div className="mini-board" aria-hidden="true">
            <div className="mini-col"><b>To do</b><div className="mini-card" /><div className="mini-card" /></div>
            <div className="mini-col"><b>Doing</b><div className="mini-card hot" /><div className="mini-card" /></div>
            <div className="mini-col"><b>Done</b><div className="mini-card" /></div>
          </div>
        </div>
        <span />
      </section>

      <section className="signin-form">
        <div className="signin-box">
          <p className="eyebrow">Welcome</p>
          <h1>Sign in to start</h1>
          <p className="muted">Use your GitHub account. There is no separate password.</p>
          <a className="btn" href={loginUrl} onClick={rememberPage}>
            <Icon name="github" size={20} />
            Continue with GitHub
          </a>
          <p className="muted fine-print">
            We ask GitHub to read your public repositories and to add a webhook, so the board can
            follow your project.
          </p>
          {error && <p className="error">{error}</p>}
        </div>
      </section>
    </main>
  );
}
