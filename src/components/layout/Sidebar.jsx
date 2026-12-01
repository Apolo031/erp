'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { PAISES, paisDesdeParam } from '@/lib/paises';
import Flag from '@/components/ui/Flag';

const OPERACIONES_GROUPS = [
  {
    title: 'Operaciones',
    items: [
      {
        href: '/dashboard',
        label: 'Consolidado',
        icon: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
      },
      {
        href: '/contratos',
        label: 'Contratos',
        porPais: true,
        icon: <><path d="M7 3h8l4 4v14H7z" /><path d="M11 3v5h5" /><path d="M9 13h6M9 17h6" /></>,
      },
      {
        href: '/propietarios',
        label: 'Propietarios',
        icon: <><circle cx="9" cy="8" r="3" /><path d="M2 20c0-3.3 3.1-6 7-6s7 2.7 7 6" /><circle cx="18" cy="9" r="2.4" /><path d="M16 20c.2-2.4 1.9-4.3 4.2-4.8" /></>,
      },
      {
        href: '/arrendatarios',
        label: 'Arrendatarios',
        icon: <><circle cx="12" cy="8" r="3.4" /><path d="M5 20c.5-3.7 3.3-6.2 7-6.2S18.5 16.3 19 20" /></>,
      },
      {
        href: '/inmuebles',
        label: 'Inmuebles',
        porPais: true,
        icon: <><path d="M3 21V9l9-6 9 6v12" /><path d="M9 21v-7h6v7" /></>,
      },
      {
        href: '/mantenimientos',
        label: 'Mantenimientos',
        icon: <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L2 19l3 3 7.3-7.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2-2z" />,
      },
      {
        href: '/mapa',
        label: 'Mapa',
        icon: <><path d="M9 3 3 6v15l6-3 6 3 6-3V3l-6 3-6-3Z" /><path d="M9 3v15M15 6v15" /></>,
      },
    ],
  },
  {
    title: 'Contabilidad',
    items: [
      {
        href: '/contabilidad',
        label: 'Contabilidad',
        icon: <><rect x="5" y="3" width="14" height="18" rx="2" /><path d="M9 7h6" /><circle cx="9" cy="12" r=".6" fill="currentColor" /><circle cx="12" cy="12" r=".6" fill="currentColor" /><circle cx="15" cy="12" r=".6" fill="currentColor" /><circle cx="9" cy="16" r=".6" fill="currentColor" /><circle cx="12" cy="16" r=".6" fill="currentColor" /><circle cx="15" cy="16" r=".6" fill="currentColor" /></>,
      },
    ],
  },
  {
    title: 'Financiero',
    items: [
      {
        href: '/financiero',
        label: 'Financiero',
        icon: <><path d="M3 17l6-6 4 4 8-8" /><path d="M15 7h6v6" /></>,
      },
    ],
  },
  {
    title: 'Comercial',
    items: [
      {
        href: '/comercial',
        label: 'Comercial',
        icon: <><path d="M6 8h12l-1 12H7L6 8Z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></>,
      },
    ],
  },
];

const GESTION_HUMANA_GROUP = {
  title: 'Gestión Humana',
  items: [
    {
      href: '/gestion-humana/empleados',
      label: 'Empleados',
      icon: <><circle cx="9" cy="8" r="3" /><path d="M2 20c0-3.3 3.1-6 7-6s7 2.7 7 6" /><circle cx="18" cy="9" r="2.4" /><path d="M16 20c.2-2.4 1.9-4.3 4.2-4.8" /></>,
    },
    {
      href: '/gestion-humana/novedades',
      label: 'Novedades',
      icon: <><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M8 2v4M16 2v4M3 10h18" /><path d="m9 15 2 2 4-4" /></>,
    },
    {
      href: '/gestion-humana/conceptos',
      label: 'Conceptos',
      icon: <><path d="M9 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4" /><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" /><path d="M9 8h6M9 12h6M9 16h4" /></>,
    },
  ],
};

const MI_CUENTA_GROUP = {
  title: 'Mi cuenta',
  items: [
    {
      href: '/mi-perfil',
      label: 'Mi perfil',
      icon: <><circle cx="12" cy="8" r="3.4" /><path d="M5 20c.5-3.7 3.3-6.2 7-6.2S18.5 16.3 19 20" /></>,
    },
  ],
};

export default function Sidebar() {
  const pathname = usePathname();
  const paisActual = paisDesdeParam(useSearchParams().get('pais'));
  const { logout, isAdmin, isGestionHumana } = useAuth();

  const groups = [
    ...(isAdmin ? OPERACIONES_GROUPS : []),
    ...(isGestionHumana ? [GESTION_HUMANA_GROUP] : []),
    MI_CUENTA_GROUP,
  ];

  const activeGroupTitle = groups.find((g) => g.items.some((item) => pathname.startsWith(item.href)))?.title;
  const [openGroup, setOpenGroup] = useState(activeGroupTitle || groups[0]?.title);

  function toggleGroup(title) {
    setOpenGroup((prev) => (prev === title ? null : title));
  }

  return (
    <nav className="side">
      <div className="brand">
        <div className="logo">
          <svg viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 21V9l9-6 9 6v12" /><path d="M9 21v-7h6v7" />
          </svg>
        </div>
        <div>
          <div className="name">Zona Centro</div>
          <div className="sub">Inmobiliaria</div>
        </div>
      </div>

      {groups.map((group) => {
        const isOpen = openGroup === group.title;
        return (
          <div key={group.title} className="nav-group">
            <button type="button" className="nav-group-title" onClick={() => toggleGroup(group.title)}>
              {group.title}
              <svg className={`nav-group-chevron${isOpen ? ' open' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            <div className={`nav-group-items${isOpen ? ' open' : ''}`}>
              {group.items.map((item) => {
                const active = pathname.startsWith(item.href);
                return (
                  <div key={item.href}>
                    <Link
                      href={item.porPais ? `${item.href}?pais=${encodeURIComponent(paisActual)}` : item.href}
                      className={`nav-item${active ? ' active' : ''}`}
                    >
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        {item.icon}
                      </svg>
                      {item.label}
                    </Link>
                    {/* Submenú por país: visible mientras se está en esa sección. */}
                    {item.porPais && active && (
                      <div className="nav-sub">
                        {PAISES.map((p) => (
                          <Link
                            key={p.value}
                            href={`${item.href}?pais=${encodeURIComponent(p.value)}`}
                            className={`nav-sub-item${paisActual === p.value ? ' active' : ''}`}
                          >
                            <Flag pais={p.value} size={16} />
                            {p.value}
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}

      <div className="nav-footer">
        <button className="nav-item" onClick={logout} type="button">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="M16 17l5-5-5-5" /><path d="M21 12H9" />
          </svg>
          Cerrar sesión
        </button>
      </div>
    </nav>
  );
}
