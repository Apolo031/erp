import Sidebar from '@/components/layout/Sidebar';
import AuthGuard from '@/components/layout/AuthGuard';
import { PaisProvider } from '@/context/PaisContext';

export default function AppLayout({ children }) {
  return (
    <PaisProvider>
      <AuthGuard>
        <div className="app">
          <Sidebar />
          <main>{children}</main>
        </div>
      </AuthGuard>
    </PaisProvider>
  );
}
