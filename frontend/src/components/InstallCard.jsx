import { useEffect, useState } from 'react';

const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

// Explains how to put Cairn on a phone's home screen. Hidden once it is installed.
export default function InstallCard() {
  const [prompt, setPrompt] = useState(null);
  const [installed, setInstalled] = useState(isStandalone());

  useEffect(() => {
    const onPrompt = (e) => {
      e.preventDefault();
      setPrompt(e);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (installed) return null;

  async function install() {
    prompt.prompt();
    await prompt.userChoice;
    setPrompt(null);
  }

  return (
    <div className="panel install-card">
      <h2>Put Cairn on your phone</h2>
      <p className="muted">
        It opens like an app from your home screen, without the browser bars. You still sign in with GitHub.
      </p>
      {prompt ? (
        <button className="btn" onClick={install}>Install Cairn</button>
      ) : isIos() ? (
        <ol className="install-steps">
          <li>Open this page in <strong>Safari</strong>.</li>
          <li>Tap the <strong>Share</strong> button.</li>
          <li>Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
        </ol>
      ) : (
        <ol className="install-steps">
          <li>Open this page in <strong>Chrome</strong> on your phone.</li>
          <li>Tap the <strong>⋮</strong> menu.</li>
          <li>Choose <strong>Install app</strong> (or <strong>Add to Home screen</strong>).</li>
        </ol>
      )}
    </div>
  );
}
