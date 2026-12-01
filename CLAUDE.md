# ERP Zona Centro — mapa del proyecto

Lee esto primero. Te ahorra volver a explorar el repo desde cero.

## Qué es esto

ERP interno de **Zona Centro Inmobiliaria S.A.S**. Dos frentes en producción:
1. **Finca raíz** (Operaciones/Contabilidad/Financiero/Comercial): propietarios, inmuebles, contratos, arrendatarios, mantenimientos, mapa.
2. **Gestión Humana**: registro de empleados + autoservicio (perfil propio, foto).

No confundir con el otro proyecto del mismo cliente: **JV-Negocios-del-Cesar** (`C:\Users\adria\Documents\JV-Negocios-del-Cesar`), que es un dashboard de resultados de **joyerías**, repo y Firebase totalmente aparte. Si el usuario habla de "joyerías", "Bitácora", "PILA" fuera del contexto de empleados, o de "reportes semanales/mensuales", es ese otro proyecto, no este.

## Infraestructura

| | |
|---|---|
| Código | `C:\Users\adria\Documents\sistema erp` → GitHub `Apolo031/erp` (rama `main`) |
| Deploy | Vercel, team `negociosdelcesar`, proyecto `erp` → producción en **https://erp-five-wheat.vercel.app** (`erp-negociosdelcesar.vercel.app` es un alias del team protegido con Vercel Authentication: quien no tenga sesión en Vercel recibe 401) |
| Firebase | Proyecto `erp-zc` en plan **Blaze** (desde 2026-12-01, cuenta de facturación "Pago de Firebase", compartida con JV Negocios del Cesar). Auth + Firestore (nam5) + **Storage** (bucket `erp-zc.firebasestorage.app`, US-CENTRAL1) |
| Stack | Next.js 14 (App Router, JS no TS) + Firebase client SDK + firebase-admin (solo API routes) + Leaflet (mapa) + Chart.js (dashboard) |
| Login admin app | `admin@zonacentro.com` (Firebase Auth de `erp-zc` — **no** es el correo de Google del usuario) |

Build local: `npm run build`. Las API routes de Gestión Humana usan `firebase-admin` con inicialización perezosa (`src/lib/firebase/admin.js`), así que el build local NO necesita `FIREBASE_SERVICE_ACCOUNT_KEY` — solo falla en runtime si se llama esa ruta sin la variable puesta en Vercel.

## Dónde vive cada cosa

```
src/app/(app)/<módulo>/page.js          lista
src/app/(app)/<módulo>/[id]/page.js     alta/edición (id="nuevo" = crear)
src/features/<módulo>/service.js        API de Firestore + constantes + emptyX()
src/features/<módulo>/XxxForm.jsx       formulario (usado por [id]/page.js)
src/components/ui/*                     Kpi, DataTable, Pill, PageHead, Dropzone, FormMsg (compartidos)
src/lib/firestore/crud.js               collectionApi(nombre) genérico — create/update/remove/subscribe
src/lib/firebase/client.js              SDK cliente (NEXT_PUBLIC_FIREBASE_*)
src/lib/firebase/admin.js               SDK admin, SOLO server (FIREBASE_SERVICE_ACCOUNT_KEY), init perezosa
src/lib/firebase/counters.js            códigos secuenciales (INM-0143, ZC-2026-036...) vía counters/{nombre}
src/context/AuthContext.jsx             user, role, empleadoId, isAdmin, isGestionHumana, getIdToken()
src/components/layout/AuthGuard.jsx     redirige según rol; usar dentro de (app)/layout.js
src/components/layout/Sidebar.jsx       menú acordeón, un grupo por módulo, visibilidad por rol
```

**Patrón para agregar un módulo nuevo:** copiar la forma de `src/features/inmuebles` (el más completo: subdocumentos, contadores, coordenadas). Registrar sus 2 rutas en `src/app/(app)/<módulo>/`, y agregarlo a `Sidebar.jsx` dentro del grupo que corresponda.

## Módulos y su estado

| Módulo | Ruta | Estado |
|---|---|---|
| Consolidado | `/dashboard` | KPIs + gráfico (algunos valores son de ejemplo, ver comentario en el código) |
| Contratos | `/contratos` | **Contrato unificado** alimentado por el Excel maestro (ver abajo). Lista con filtros + descarga Excel, detalle de solo lectura con fotos, `/contratos/[id]/editar` = formulario de datos propios del ERP |
| Propietarios | `/propietarios` | Completo |
| Arrendatarios | `/arrendatarios` | Completo |
| Inmuebles | `/inmuebles` | Completo, con `lat`/`lng`, `pais`, `copropietarios[]` |
| Mantenimientos | `/mantenimientos` | Completo |
| Servicios públicos | `/servicios-publicos` | Facturas de energía/agua/gas por municipio y contrato, lectura con IA (ver abajo) |
| Mapa | `/mapa` | Leaflet, agrupado por ciudad (acordeón), filtros estado/país/propietario |
| Contabilidad / Financiero / Comercial | `/contabilidad` `/financiero` `/comercial` | **Placeholders vacíos**, sin construir |
| Gestión Humana → Empleados | `/gestion-humana/empleados` | Completo (ver detalle abajo) |
| Gestión Humana → Novedades | `/gestion-humana/novedades` | Completo: lista + aprobar/rechazar |
| Gestión Humana → Conceptos | `/gestion-humana/conceptos` | Catálogo de conceptos de nómina (parametrización, sin cálculo aún) |
| Mi perfil | `/mi-perfil` | Autoservicio: solo lectura + cambiar foto + solicitar/ver novedades propias |

### País activo (Colombia / Chile / Ecuador)

- Tras el login, el admin cae en **`/inicio` (Menú principal)**: datos de la empresa + una tarjeta por país con sus cifras. Al elegir un país, **todo el ERP de finca raíz** trabaja solo con ese país (Consolidado, Contratos, Inmuebles, Propietarios, Arrendatarios, Mantenimientos, Mapa). Gestión Humana y Mi perfil no dependen del país.
- `src/context/PaisContext.jsx` (`usePais()`), guardado en `localStorage` (`erp.paisActivo`). `AuthGuard` manda a `/inicio` si un admin entra a un módulo de finca raíz sin país elegido. El menú lateral muestra el país activo con botón "Cambiar".
- `src/lib/paises.js`: lista de países, `paisDe(registro)` (**sin `pais` = Colombia**), `formatMoneda(valor, pais)` (COP / CLP / USD — nunca sumar monedas de países distintos). `Flag.jsx` dibuja las banderas en SVG porque Windows no muestra los emojis de bandera.
- `src/lib/porPais.js` → `vinculosPorPais`: propietarios y arrendatarios no tienen país; pertenecen a un país si tienen inmuebles/contratos allí. Los que no tienen ninguno se muestran en Colombia. Mantenimientos siguen al país de su inmueble.
- Contratos e inmuebles creados a mano nacen con el país activo.

### Servicios públicos (facturas)

- Traído del proyecto aparte `zona-centro-inmobiliaria` (Firebase `zci-adrian`, GitHub adrianaragon-Zci) — allí quedaron 11 facturas de Popayán sin migrar.
- Rutas: `/servicios-publicos` (municipios del país activo, sacados de `contratos`) y `/servicios-publicos/[municipio]` (`todos` = vista general). Vista: `src/features/serviciosPublicos/FacturasView.jsx`; utilidades y parser del nombre de archivo ("CONTRATO 194 EPM.pdf") en `service.js`.
- Datos: colección `facturasServicios` (solo admin en `firestore.rules`), archivo en Storage `servicios-publicos/{facturaId}/{archivo}`. **Nunca se guarda un `getDownloadURL`** (salta las reglas): el original se abre con `GET /api/servicios-publicos/archivo?id=` (admin, firebase-admin).
- Lectura con IA: `POST /api/servicios-publicos/extraer {facturaId}` → `src/lib/serviciosPublicos/extraccion.js`: SDK `@anthropic-ai/sdk` con `beta.messages.parse` + esquema zod (structured outputs) + `fallbacks: 'default'`; modelo `claude-opus-5-5` (sobrescribible con `CLAUDE_MODEL_FACTURAS`). Requiere `ANTHROPIC_API_KEY` y `FIREBASE_SERVICE_ACCOUNT_KEY` en el servidor. La confianza (Alta/Media/Baja) y las alertas (mora, reconexión, saldo anterior, suma que no cuadra, lecturas, tarifa, pico vs. promedio de la factura) se calculan en código, no las decide el modelo. Los picos >15 % vs. el promedio de 3 meses anteriores se calculan en la vista.

### Contratos — Excel maestro unificado

- Fuente de verdad: Excel **"CONTRATOS GEOLOCALIZACION.xlsx"** en Google Drive (id `1bWcyFZOuUIkQcr3ghO0rhj2xcw87inrr`, sobrescribible con env `CONTRATOS_SHEET_ID`). Se leen las hojas **COLOMBIA / CHILE / ECUADOR** (Chile y Ecuador hoy vacías). Una fila = un contrato; filas `DISPONIBLE` con contrato "N" = inmuebles vacantes (se guardan en `contratos` con `estado: 'disponible'`).
- `src/features/contratos/importParser.js`: lee el .xlsx (SheetJS, instalado desde cdn.sheetjs.com, no del registro npm) ubicando columnas **por encabezado**, hasta 6 grupos `PROPETARIO n / PORCENTAJE / CANON POR PROPIETARIO / ADMINISTRADO POR`. Clave estable `claveImport`: `CO-194` o `CO-DISP-<municipio>-<dirección>`.
- `importSync.js`: `planImport` (vista previa: crear/actualizar/sin cambios/eliminar + propietarios sin empatar) y `applyImport` (escritura en lotes desde el **cliente**, con las reglas normales de admin — no hace falta tocar `firestore.rules`). Escrituras merge: nunca pisa fotos, documentos, fechas, comisión, coordenadas ni vínculos `inmuebleId`/`arrendatarioId` existentes. Contratos viejos sin `claveImport` se empatan por `numeroContratoOrigen`.
- Propietarios del Excel vienen con nombres cortos/typos ("Vásquez S. E Hijos", "Huemberto Gonzalez"): se empatan por `normalizeNombre` y, si no, el usuario elige en la vista previa; la elección se guarda en `propietarios/{id}.alias[]` para próximas cargas.
- "Actualizar desde Google Sheets" → `GET /api/contratos/fuente-google` (solo admin) descarga el archivo con la cuenta de servicio (`firebase-adminsdk-fbsvc@erp-zc.iam.gserviceaccount.com`, JWT propio con scope `drive.readonly`, `src/lib/google/driveFile.js`). Requiere: **API de Google Drive activada** en el proyecto erp-zc y el archivo **compartido como Lector** con esa cuenta.
- Fotos del contrato: `contratos.fotos[]` como data URL comprimidas (máx. 6, ~750 KB en total por el límite de 1 MB del documento).

### Gestión Humana — detalle

- 15 empleados reales ya importados desde datos de Bitácora (`empleados` en Firestore): identificación, datos laborales, salario, seguridad social (EPS/pensión/ARL/caja), bancarios, familiares, pagos fijos.
- El usuario admin (`admin@zonacentro.com`) está vinculado a su propio empleado (Adrian Camilo Aragón Rangel) vía `usuarios/{uid}.empleadoId`.
- Crear cuenta de acceso a un empleado: botón en la ficha → `POST /api/empleados/crear-cuenta` (Admin SDK, sin contraseña — genera un enlace de "definir contraseña" que Gestión Humana copia y le manda al empleado). Requiere `FIREBASE_SERVICE_ACCOUNT_KEY` en Vercel.
- **Novedades y solicitudes** (`novedades` en Firestore): vacaciones, permisos (por horas/jornada), licencias (remunerada/no remunerada), incapacidades. El empleado solicita desde Mi Perfil (con soporte PDF/imagen opcional, mismo límite ~700KB); Gestión Humana aprueba/rechaza con comentario en `/gestion-humana/novedades`. Historial visible en Mi Perfil (propio) y en la ficha del empleado (GH). Requiere el índice compuesto `novedades`: `empleadoId ASC, createdAt DESC` (ya creado en Firebase Console → Firestore → Índices).
- **Prestaciones sociales** (`prestaciones` en Firestore): cesantías, intereses a las cesantías y prima de servicios por empleado — solo seguimiento (Gestión Humana registra valor causado/pagado y fecha de vencimiento), sin cálculo legal automático todavía. Alerta en la lista de Empleados cuando una queda a ≤30 días de vencer. `empleados.diasVacacionesDisponibles` guarda el saldo de vacaciones (editable solo por GH).
- **Conceptos de nómina** (`conceptosNomina` en Firestore, módulo "Conceptos"): catálogo de conceptos (código, tipo devengado/deducción, forma de cálculo, cuenta contable). Botón para cargar el catálogo estándar de Colombia con un clic. Es la parametrización base para un futuro motor de liquidación — todavía no calcula nómina.
- **Orden acordado con el usuario para lo que falta de la visión Bitácora:** Novedades ✅ → Prestaciones (seguimiento) ✅ → Conceptos/parametrización ✅ → sigue **Nómina con cálculo automático** (alto riesgo legal/tributario: deducciones de ley, retención en la fuente — validar cada fórmula con el usuario antes de usarla en producción) → Reportes → PILA/nómina electrónica. La visión completa está descrita en `C:\Users\adria\Desktop\Inf ERP\gh\SOFTWARE NOMINA BITAKORA.docx`.

## Modelo de roles (crítico, no romperlo)

Roles en `usuarios/{uid}.role`: `admin` | `gestion_humana` | `usuario`. Se lee desde `AuthContext` (listener en vivo sobre `usuarios/{uid}`) y se aplica en dos capas:

1. **Firestore rules** (`firestore.rules`, fuente de verdad real):
   - `propietarios/arrendatarios/inmuebles/contratos/mantenimientos`: solo `admin`.
   - `empleados`: lectura/escritura total para `admin`/`gestion_humana`; un `usuario` normal solo puede leer su propio doc (`usuarios/{uid}.empleadoId == docId`) y solo puede *actualizar* los campos `foto`/`updatedAt` de ese mismo doc.
   - `usuarios/{uid}`: cada quien lee el suyo; solo GH/admin escribe (asigna roles).
   - `counters`: admin o GH.
2. **UI** (`AuthGuard.jsx` + `Sidebar.jsx`): redirige/oculta según rol, pero es solo conveniencia — la seguridad real está en las rules.

Para tocar las reglas: el archivo `firestore.rules` del repo es la fuente que se **debe publicar manualmente** en Firebase Console → Firestore → Reglas (no hay CI que lo haga). Si cambias este archivo, publícalo también en la consola o quedan desincronizados.

## Firestore: colecciones

`propietarios`, `arrendatarios`, `inmuebles`, `contratos`, `mantenimientos`, `counters`, `empleados`, `usuarios`, `novedades`, `prestaciones`, `conceptosNomina`. Ver los `service.js` de cada `features/<módulo>` para el shape exacto de cada documento — están escritos como la fuente de verdad del esquema (no hay un schema separado).

`src/lib/firestore/crud.js` soporta `whereClauses: [[campo, operador, valor], ...]` en `collectionApi(nombre, opciones)` — necesario cuando la regla de seguridad es "solo tus propios registros" (ej. `novedades` filtrado por `empleadoId`), porque Firestore rechaza una consulta sin el `where` que la regla espera, aunque el usuario tendría permiso documento por documento. Si agregas un `where` nuevo en un módulo, probablemente necesites un índice compuesto (Firestore te da un link al fallar, o créalo a mano en Firestore → Índices).

## Gotchas ya resueltos (no los reintroduzcas)

- **`export const dynamic = 'force-dynamic'`** en `src/app/layout.js`: necesario porque el panel es 100% autenticado, no tiene sentido pre-renderizar estático, y evita que el build necesite las env vars de Firebase.
- **Inicialización perezosa de `firebase-admin`** (`src/lib/firebase/admin.js`, patrón Proxy): sin esto, `next build` falla si `FIREBASE_SERVICE_ACCOUNT_KEY` no existe en el entorno de build, porque Next evalúa el módulo al recolectar datos de las API routes.
- **`firebase-admin` fijado en v13 (no subir a v14)**: v14 trae `jwks-rsa@4` → `jose@6` (solo ESM). En Vercel las API routes caían con `ERR_REQUIRE_ESM` (500 en `/api/empleados/*`) aunque el proyecto use Node 24, porque el cargador de funciones de Vercel no permite `require()` de ESM. En local no se nota (Node 26 sí lo permite); para reproducirlo: `NODE_OPTIONS=--no-experimental-require-module npx next start`.
- **Nunca peguar API keys/credenciales en formularios de terceros (Vercel, etc.) yo mismo** — Firebase config pública (`NEXT_PUBLIC_*`) sí se puede escribir en archivos locales `.env.local`; `FIREBASE_SERVICE_ACCOUNT_KEY` (secreto real) el usuario lo pega él mismo en Vercel.
- **Editor de reglas de Firebase Console (Monaco)**: `Ctrl+A` no selecciona de forma confiable. Para reemplazar todo el contenido: click al inicio, `Shift+click` (drag) hasta el final visible, y usar la acción `type` para sobrescribir — sí respeta la selección y reemplaza correctamente.
- **Descargas de Firebase Console (claves de servicio, KML de Google My Maps)** quedan como `.tmp` en Descargas — hay que renombrarlas/moverlas, no aparecen con su nombre final.
- **Storage activo desde 2026-12-01.** Las fotos que ya existían (propietarios, inmuebles, empleados, contratos) siguen como `data:` URL en Firestore (tope ~700KB); lo nuevo y pesado (facturas de servicios públicos) va a Storage.
- **Reglas de Storage** (`storage.rules`, publicar a mano en Console → Storage → Reglas): todo solo para `admin`, leyendo `usuarios/{uid}.role` con `firestore.get()` (se otorgó el permiso IAM entre servicios). `servicios-publicos/{facturaId}/{archivo}`: solo PDF/imagen, < 15 MB. Probado: admin sube/lee metadatos/borra; .txt y rutas fuera del esquema quedan bloqueados.
- **CORS del bucket sin configurar**: `getBytes()`/`getBlob()` desde el navegador no responden. `getDownloadURL()` sí funciona, pero ese enlace lleva un token que **salta las reglas** (cualquiera con el enlace descarga): no guardarlo para facturas. Antes de construir el visor de facturas: configurar CORS (`gsutil cors set` con localhost:3000 y erp-five-wheat.vercel.app) o servir el archivo por una API route con firebase-admin.

## Import de datos reales ya hecho

- 266 inmuebles / 234 contratos / 135 arrendatarios / 20 propietarios, desde `CONTRATOS GEOLOCALIZACION.xlsx` + un mapa de Google My Maps ("INMUEBLES ADMINISTRADOS POR ZCI") cruzado por número de contrato para las coordenadas.
- 15 empleados desde el export de Bitácora (`Información total empleados.xlsx`, dentro de `attachments.zip`).
- Los scripts de import fueron ad-hoc (Node + `firebase-admin`, llave de servicio temporal generada y borrada después de usar) — no quedaron guardados en el repo porque eran de un solo uso. Si hay que reimportar o hacer un import similar, el patrón es: generar clave de servicio en Firebase Console → Cuentas de servicio, transformar el Excel con `xlsx` (paquete npm), escribir con `firebase-admin/firestore` en lotes (`batch`), borrar la clave al terminar.
