import { useState } from 'react';

const LIMIT = 300; // lines drawn at first; bigger changes get a "show all" button

// The changed lines of one file, coloured like on GitHub. Everything is drawn as plain text.
export default function DiffView({ patch, cut }) {
  const [all, setAll] = useState(false);
  const lines = String(patch || '').split('\n');
  const shown = all ? lines : lines.slice(0, LIMIT);
  return (
    <div className="diff" role="region" aria-label="Changed lines">
      <pre>
        {shown.map((line, i) => {
          const kind = line.startsWith('@@') ? 'hunk' : line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : 'ctx';
          return (
            <span key={i} className={`dl ${kind}`}>
              {line || ' '}
              {'\n'}
            </span>
          );
        })}
      </pre>
      {!all && lines.length > LIMIT && (
        <button type="button" className="btn small secondary" onClick={() => setAll(true)}>
          Show all {lines.length} lines
        </button>
      )}
      {cut && <p className="muted small-text">Only the start of this change is shown. See the rest on GitHub.</p>}
    </div>
  );
}
