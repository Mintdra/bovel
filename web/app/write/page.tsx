import { RequireAuth } from '@/components/RequireAuth';
import { WritingHome } from '@/components/WritingHome';

export default function WritePage() {
  return (
    <RequireAuth>
      <WritingHome />
    </RequireAuth>
  );
}
