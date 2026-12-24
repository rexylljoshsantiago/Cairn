import { useOutletContext } from 'react-router-dom';
import Board from '../components/Board.jsx';

export default function BoardPage() {
  const { project } = useOutletContext();
  return <Board projectId={project.id} members={project.members} />;
}
