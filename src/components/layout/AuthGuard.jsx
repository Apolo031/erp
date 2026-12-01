'use client';

import { useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { usePais } from '@/context/PaisContext';

// Módulos de finca raíz: trabajan sobre un país, que se elige en /inicio.
const RUTAS_POR_PAIS = ['/dashboard', '/contratos', '/propietarios', '/arrendatarios', '/inmuebles', '/mantenimientos', '/mapa', '/servicios-publicos', '/contabilidad', '/financiero', '/comercial'];

export default function AuthGuard({ children }) {
  const { user, loading, role, roleLoading, isAdmin, isGestionHumana } = useAuth();
  const { pais, listo: paisListo } = usePais();
  const router = useRouter();
  const pathname = usePathname();

  const necesitaPais = isAdmin && RUTAS_POR_PAIS.some((r) => pathname.startsWith(r));

  useEffect(() => {
    if (!loading && !user) { router.replace('/login'); return; }
    if (loading || roleLoading || !user) return;

    const enGestionHumana = pathname.startsWith('/gestion-humana');
    const enMiPerfil = pathname.startsWith('/mi-perfil');

    if (role === 'usuario' && !enMiPerfil) {
      router.replace('/mi-perfil');
    } else if (isGestionHumana && !isAdmin && !enGestionHumana && !enMiPerfil) {
      router.replace('/gestion-humana/empleados');
    } else if (necesitaPais && paisListo && !pais) {
      // Todavía no se ha elegido país: primero el menú principal.
      router.replace('/inicio');
    }
  }, [loading, roleLoading, user, role, isAdmin, isGestionHumana, pathname, router, necesitaPais, paisListo, pais]);

  if (loading || !user || roleLoading || (necesitaPais && (!paisListo || !pais))) {
    return (
      <div className="login-screen">
        <p style={{ color: 'var(--mute)', fontSize: '.9rem' }}>Cargando...</p>
      </div>
    );
  }

  if (!role) {
    return (
      <div className="login-screen">
        <div className="login-card" style={{ textAlign: 'center' }}>
          <h1 className="display">Sin acceso asignado</h1>
          <p className="sub">Tu cuenta no tiene un rol asignado todavía. Pídele a Gestión Humana que te lo configure.</p>
        </div>
      </div>
    );
  }

  return children;
}
