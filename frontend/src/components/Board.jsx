import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { api, timeAgo } from '../api.js';
import { useProjectEvents } from '../stream.js';
import { safeGithubUrl } from './Feed.jsx';

const COLUMNS = [
  { key: 'todo', label: 'To do' },
  { key: 'in_progress', label: 'In progress' },
  { key: 'in_review', label: 'In review' },
  { key: 'done', label: 'Done' },
];
const KEYS = COLUMNS.map((c) => c.key);

function Card({ task, onOpen, overlay = false }) {
  const sortable = useSortable({ id: task.id });
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = sortable;
  const style = overlay ? undefined : { transform: CSS.Transform.toString(transform), transition };
  const prs = task.links.filter((l) => l.kind === 'pr').length;
  const commits = task.links.filter((l) => l.kind === 'commit').length;
  return (
    <div
      ref={overlay ? undefined : setNodeRef}
      style={style}
      className={`task-card${isDragging && !overlay ? ' ghost' : ''}${overlay ? ' lifted' : ''}`}
      onClick={() => onOpen && onOpen(task)}
      {...(overlay ? {} : attributes)}
      {...(overlay ? {} : listeners)}
    >
      <div className="task-top">
        <span className="task-num">#{task.number}</span>
        {task.assignee && (
          <img className="avatar-xs" src={task.assignee.avatarUrl} alt="" title={task.assignee.username} />
        )}
      </div>
      <div className="task-title">{task.title}</div>
      {(prs > 0 || commits > 0 || task.assignee) && (
        <div className="task-meta">
          {task.assignee && <span>{task.assignee.username}</span>}
          {prs > 0 && <span>{prs} PR{prs === 1 ? '' : 's'}</span>}
          {commits > 0 && <span>{commits} commit{commits === 1 ? '' : 's'}</span>}
        </div>
      )}
      {task.autoNote && <div className="task-auto">⚡ {task.autoNote}</div>}
    </div>
  );
}

function Column({ column, ids, byId, onOpen }) {
  const { setNodeRef, isOver } = useDroppable({ id: column.key });
  return (
    <div className="board-col" data-s={column.key}>
      <div className="board-col-head">
        <span className="status-mark" />
        <span className="label">{column.label}</span>
        <span className="count">{ids.length}</span>
      </div>
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <div ref={setNodeRef} className={`board-drop${isOver ? ' over' : ''}`}>
          {ids.map((id) => byId[id] && <Card key={id} task={byId[id]} onOpen={onOpen} />)}
          {ids.length === 0 && <div className="board-empty">Drop a card here</div>}
        </div>
      </SortableContext>
    </div>
  );
}

function linkLabel(l) {
  return l.kind === 'pr' ? `PR #${l.ref}` : l.ref;
}

function TaskModal({ task, members, onClose, onSaved, onDeleted }) {
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [assignee, setAssignee] = useState(task.assignee ? String(task.assignee.id) : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/projects/${task.projectId}/tasks/${task.id}`, {
        method: 'PATCH',
        body: { title, description, assigneeId: assignee ? Number(assignee) : null },
      });
      onSaved();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function remove() {
    if (!window.confirm(`Delete task #${task.number}?`)) return;
    try {
      await api(`/projects/${task.projectId}/tasks/${task.id}`, { method: 'DELETE' });
      onDeleted();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="modal" onSubmit={save} role="dialog" aria-label={`Task #${task.number}`}>
        <h2>Task #{task.number}</h2>
        <label>
          Title
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required autoFocus />
        </label>
        <label>
          Description
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} maxLength={3000} />
        </label>
        <label>
          Assigned to
          <select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            <option value="">Nobody</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>{m.username}</option>
            ))}
          </select>
        </label>

        {task.autoNote && <p className="task-auto-note">⚡ {task.autoNote}</p>}

        <div className="modal-links">
          <strong>Linked from GitHub</strong>
          {task.links.length === 0 ? (
            <p className="muted small-text">
              Nothing yet. Write <code>#{task.number}</code> in a commit message or a pull request title.
            </p>
          ) : (
            <ul className="list">
              {task.links.map((l) => {
                const href = safeGithubUrl(l.url);
                const text = l.title || (l.kind === 'pr' ? 'Pull request' : 'Commit');
                return (
                  <li key={`${l.kind}-${l.ref}`} className="link-row">
                    <code>{linkLabel(l)}</code>
                    {l.state && <span className={`badge pr-${l.state}`}>{l.state}</span>}
                    {href ? <a href={href} target="_blank" rel="noreferrer">{text}</a> : <span>{text}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {error && <p className="error">{error}</p>}
        <div className="row modal-actions">
          <button className="btn" disabled={busy}>Save</button>
          <button type="button" className="btn secondary" onClick={onClose}>Cancel</button>
          <span className="grow" />
          <button type="button" className="btn small danger-btn" onClick={remove}>Delete</button>
        </div>
        <p className="muted small-text">Created {timeAgo(task.createdAt)}</p>
      </form>
    </div>
  );
}

function group(tasks) {
  const out = { todo: [], in_progress: [], in_review: [], done: [] };
  [...tasks]
    .sort((a, b) => a.position - b.position || a.id - b.id)
    .forEach((t) => out[t.status] && out[t.status].push(t.id));
  return out;
}

export default function Board({ projectId, members }) {
  const [tasks, setTasks] = useState([]);
  const [items, setItems] = useState(group([]));
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [activeId, setActiveId] = useState(null);
  const [open, setOpen] = useState(null);
  const [title, setTitle] = useState('');
  const [assignee, setAssignee] = useState('');
  const [adding, setAdding] = useState(false);
  const dragging = useRef(false);
  const dragStart = useRef(null);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const load = useCallback(async () => {
    if (dragging.current) return; // do not shuffle cards under someone's finger
    try {
      const data = await api(`/projects/${projectId}/tasks`);
      const withProject = data.tasks.map((t) => ({ ...t, projectId }));
      setTasks(withProject);
      setItems(group(withProject));
      setError('');
    } catch (err) {
      setError(err.message);
    }
    setLoaded(true);
  }, [projectId]);

  const loadRef = useRef(load);
  loadRef.current = load;

  const timer = useRef(null);
  useProjectEvents(projectId, (type) => {
    if (type !== 'tasks' && type !== 'reconnect') return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => loadRef.current(), 250);
  });
  useEffect(() => {
    load();
    const poll = setInterval(() => {
      if (document.visibilityState === 'visible') loadRef.current();
    }, 60000);
    return () => {
      clearInterval(poll);
      clearTimeout(timer.current);
    };
  }, [projectId, load]);

  const byId = Object.fromEntries(tasks.map((t) => [t.id, t]));
  const containerOf = (id, from = items) => (KEYS.includes(id) ? id : KEYS.find((k) => from[k].includes(id)));

  function onDragStart(e) {
    dragging.current = true;
    dragStart.current = items;
    setActiveId(e.active.id);
  }

  function onDragOver({ active, over }) {
    if (!over) return;
    setItems((prev) => {
      const from = containerOf(active.id, prev);
      const to = containerOf(over.id, prev);
      if (!from || !to || from === to) return prev;
      const target = prev[to];
      const overIndex = target.indexOf(over.id);
      const index = overIndex >= 0 ? overIndex : target.length;
      return {
        ...prev,
        [from]: prev[from].filter((id) => id !== active.id),
        [to]: [...target.slice(0, index), active.id, ...target.slice(index)],
      };
    });
  }

  async function onDragEnd({ active, over }) {
    setActiveId(null);
    let next = items;
    if (over) {
      const from = containerOf(active.id, items);
      const to = containerOf(over.id, items);
      if (from && from === to) {
        const oldIndex = items[from].indexOf(active.id);
        const newIndex = items[to].includes(over.id) ? items[to].indexOf(over.id) : oldIndex;
        if (oldIndex !== newIndex) {
          next = { ...items, [to]: arrayMove(items[to], oldIndex, newIndex) };
          setItems(next);
        }
      }
    }
    dragging.current = false;

    const status = containerOf(active.id, next);
    const index = status ? next[status].indexOf(active.id) : -1;
    const before = dragStart.current;
    const unchanged = before && containerOf(active.id, before) === status && before[status].indexOf(active.id) === index;
    if (!status || unchanged) return load();
    try {
      await api(`/projects/${projectId}/tasks/${active.id}/move`, { method: 'POST', body: { status, index } });
    } catch (err) {
      setError(err.message);
    }
    load();
  }

  function onDragCancel() {
    dragging.current = false;
    setActiveId(null);
    load();
  }

  async function addTask(e) {
    e.preventDefault();
    if (!title.trim()) return;
    setAdding(true);
    try {
      await api(`/projects/${projectId}/tasks`, {
        method: 'POST',
        body: { title, assigneeId: assignee ? Number(assignee) : null },
      });
      setTitle('');
      await load();
    } catch (err) {
      setError(err.message);
    }
    setAdding(false);
  }

  const active = activeId ? byId[activeId] : null;

  return (
    <div className="board-panel">
      <p className="eyebrow">Board</p>
      <h2 className="page-lead" style={{ margin: '0 0 6px', fontFamily: 'var(--font-head)', fontSize: '1.5rem', color: 'var(--text)', fontWeight: 540 }}>Who is doing what</h2>
      <p className="muted">
        Write a task’s number, like <code>#3</code>, in a commit message or a pull request title and its card
        moves by itself: a commit starts it, a pull request puts it in review, and merging finishes it.
      </p>

      <form className="add-task" onSubmit={addTask}>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New task, for example “Build the login page”"
          maxLength={200}
          aria-label="New task title"
        />
        <select value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label="Assign to">
          <option value="">Nobody</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>{m.username}</option>
          ))}
        </select>
        <button className="btn" disabled={adding || !title.trim()}>Add</button>
      </form>

      {error && <p className="error">{error}</p>}
      {!loaded && <p className="muted">Loading…</p>}

      {loaded && (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCorners}
          onDragStart={onDragStart}
          onDragOver={onDragOver}
          onDragEnd={onDragEnd}
          onDragCancel={onDragCancel}
        >
          <div className="board">
            {COLUMNS.map((c) => (
              <Column key={c.key} column={c} ids={items[c.key]} byId={byId} onOpen={setOpen} />
            ))}
          </div>
          <DragOverlay>{active ? <Card task={active} overlay /> : null}</DragOverlay>
        </DndContext>
      )}

      {open && byId[open.id] && (
        <TaskModal
          key={open.id}
          task={byId[open.id]}
          members={members}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null);
            load();
          }}
          onDeleted={() => {
            setOpen(null);
            load();
          }}
        />
      )}
    </div>
  );
}
