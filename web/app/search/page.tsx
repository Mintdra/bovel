import { RequireAuth } from '@/components/RequireAuth';
import { SearchClient } from '@/components/SearchClient';

export default function SearchPage() {
  return (
    <RequireAuth>
      <SearchClient />
    </RequireAuth>
  );
}
