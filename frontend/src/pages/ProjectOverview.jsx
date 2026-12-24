import { useOutletContext } from 'react-router-dom';
import Dashboard from '../components/Dashboard.jsx';
import { ConflictsPanel } from '../components/Conflicts.jsx';

export default function Overview() {
  const { project } = useOutletContext();
  if (!project.repoFullName) return null;
  return (
    <>
      <ConflictsPanel projectId={project.id} />
      <Dashboard projectId={project.id} />
    </>
  );
}
