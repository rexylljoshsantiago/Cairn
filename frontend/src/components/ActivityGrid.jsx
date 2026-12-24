import { timeAgo } from '../api.js';

// How dark a square is. Thresholds are the same for everyone so rows can be compared.
const level = (n) => (n === 0 ? 0 : n === 1 ? 1 : n <= 3 ? 2 : n <= 6 ? 3 : 4);
const STATUS_LABEL = { active: 'Active', quiet: 'Quiet', inactive: 'Inactive', none: 'No activity yet' };
const sum = (a) => a.reduce((x, y) => x + y, 0);

function prettyDate(iso, withWeekday = true) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: withWeekday ? 'short' : undefined,
    month: 'short',
    day: 'numeric',
  });
}

function Cells({ name, daily, dayLabels }) {
  return (
    <div
      className="act-cells"
      role="img"
      aria-label={`${name}: ${sum(daily)} contributions in the last ${daily.length} days`}
    >
      {daily.map((n, i) => (
        <span
          key={dayLabels[i]}
          className={`cell lv${level(n)}`}
          title={`${name}: ${n} ${n === 1 ? 'contribution' : 'contributions'} on ${prettyDate(dayLabels[i])}`}
        />
      ))}
    </div>
  );
}

function PersonRow({ person, dayLabels }) {
  const pr = person.prsMerged ? ` · ${person.prsMerged} PR${person.prsMerged === 1 ? '' : 's'} merged` : '';
  return (
    <div className="act-row">
      <div className="act-who">
        <img className="avatar-sm" src={person.avatarUrl} alt="" />
        <div className="act-name">
          <div>
            <strong>{person.login}</strong>
            <span className={`dot ${person.status}`} title={STATUS_LABEL[person.status]} />
          </div>
          <div className="muted small-text">
            {person.lastActiveAt ? `Last active ${timeAgo(person.lastActiveAt)}` : 'No activity yet'}
          </div>
          <div className="muted small-text">
            {person.commits} commit{person.commits === 1 ? '' : 's'}
            {pr}
          </div>
        </div>
      </div>
      <Cells name={person.login} daily={person.daily} dayLabels={dayLabels} />
    </div>
  );
}

export default function ActivityGrid({ people, dayLabels, teamDaily, unmatched }) {
  const onBoard = people.filter((p) => p.onBoard);
  const others = people.filter((p) => !p.onBoard);

  return (
    <div className="act">
      <div className="act-scroll">
        <div className="act-inner">
          <div className="act-row act-axis">
            <div className="act-who" />
            <div className="act-axis-labels muted small-text">
              <span>{prettyDate(dayLabels[0], false)}</span>
              <span>today</span>
            </div>
          </div>

          <div className="act-row">
            <div className="act-who">
              <span className="avatar-sm avatar-team">All</span>
              <div className="act-name">
                <strong>Whole team</strong>
                <div className="muted small-text">Everything, including unmatched commits</div>
              </div>
            </div>
            <Cells name="Whole team" daily={teamDaily} dayLabels={dayLabels} />
          </div>

          {onBoard.map((p) => (
            <PersonRow key={p.login} person={p} dayLabels={dayLabels} />
          ))}

          {others.length > 0 && (
            <>
              <p className="act-sub muted small-text">Contributors who are not on the board</p>
              {others.map((p) => (
                <PersonRow key={p.login} person={p} dayLabels={dayLabels} />
              ))}
            </>
          )}
        </div>
      </div>

      <div className="act-legend muted small-text">
        Less
        {[0, 1, 2, 3, 4].map((n) => (
          <span key={n} className={`cell lv${n}`} />
        ))}
        More · a square is one day: commits plus pull requests they merged
      </div>

      {unmatched.commits > 0 && (
        <details className="notice warn">
          <summary>
            {unmatched.commits} commit{unmatched.commits === 1 ? '' : 's'} could not be matched to a GitHub
            account
            {unmatched.names.length > 0 && ` (${unmatched.names.join(', ')})`}
          </summary>
          <p className="muted small-text">
            Git labels each commit with the e-mail set on that person&apos;s computer. If it is not an e-mail
            on their GitHub account, the commit counts for the team but not for them. They can fix it by
            running <code>git config --global user.email &quot;their-github-email&quot;</code> and by adding
            that e-mail in GitHub → Settings → Emails. Older commits stay unmatched.
          </p>
        </details>
      )}
    </div>
  );
}
