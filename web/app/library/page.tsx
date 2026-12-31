import { LibraryClient } from '@/components/LibraryClient';
import { RequireAuth } from '@/components/RequireAuth';

export default function LibraryPage() {
  return (
    <RequireAuth>
      <LibraryClient />
    </RequireAuth>
  );
}
