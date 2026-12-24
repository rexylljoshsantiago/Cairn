import { useState } from 'react';
import { copyText } from '../api.js';

export default function CopyField({ label, value, secret = false }) {
  const [shown, setShown] = useState(!secret);
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (await copyText(value)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  }

  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="copy-row">
        <input readOnly value={shown ? value : '•'.repeat(24)} onFocus={(e) => e.target.select()} />
        {secret && (
          <button type="button" className="btn small secondary" onClick={() => setShown(!shown)}>
            {shown ? 'Hide' : 'Show'}
          </button>
        )}
        <button type="button" className="btn small" onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}
