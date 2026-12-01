'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { PAISES, paisInfo } from '@/lib/paises';

/**
 * País en el que se está trabajando. Se elige en el menú principal (/inicio)
 * y aplica a todo el ERP de finca raíz: contratos, inmuebles, propietarios,
 * arrendatarios, mantenimientos, mapa y consolidado. Se recuerda en este
 * navegador (localStorage), así que al volver a entrar sigue el mismo país.
 */
const STORAGE_KEY = 'erp.paisActivo';
const PaisContext = createContext(null);

export function PaisProvider({ children }) {
  const [pais, setPaisState] = useState(null);
  const [listo, setListo] = useState(false);

  useEffect(() => {
    const guardado = window.localStorage.getItem(STORAGE_KEY);
    if (PAISES.some((p) => p.value === guardado)) setPaisState(guardado);
    setListo(true);
  }, []);

  const setPais = useCallback((value) => {
    if (!PAISES.some((p) => p.value === value)) return;
    window.localStorage.setItem(STORAGE_KEY, value);
    setPaisState(value);
  }, []);

  const value = {
    /** País activo, o null si todavía no se ha elegido. */
    pais,
    info: pais ? paisInfo(pais) : null,
    /** true cuando ya se leyó lo guardado en el navegador. */
    listo,
    setPais,
  };

  return <PaisContext.Provider value={value}>{children}</PaisContext.Provider>;
}

export function usePais() {
  const ctx = useContext(PaisContext);
  if (!ctx) throw new Error('usePais debe usarse dentro de <PaisProvider>');
  return ctx;
}
