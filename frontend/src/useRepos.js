import { useEffect, useState } from 'react';
import { api } from './api.js';

// Public repos the signed-in person can use, for the suggestion list on repo fields.
export function useRepoSuggestions(enabled) {
  const [repos, setRepos] = useState([]);
  useEffect(() => {
    if (!enabled) return;
    api('/github/repos')
      .then(setRepos)
      .catch(() => setRepos([])); // suggestions are optional; typing still works
  }, [enabled]);
  return repos;
}
