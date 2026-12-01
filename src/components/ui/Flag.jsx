/**
 * Bandera simplificada en SVG. Windows no dibuja los emojis de bandera (🇨🇴
 * se ve como "CO"), así que se dibujan aquí para que se vean igual en todos
 * los equipos.
 */
export default function Flag({ pais, size = 18 }) {
  const h = Math.round((size * 2) / 3);
  const common = { width: size, height: h, viewBox: '0 0 30 20', className: 'flag-svg', role: 'img', 'aria-label': pais };
  if (pais === 'Chile') {
    return (
      <svg {...common}>
        <rect width="30" height="20" fill="#D52B1E" />
        <rect width="30" height="10" fill="#fff" />
        <rect width="10" height="10" fill="#0039A6" />
        <path d="M5 2.2l.9 2.7h2.8l-2.3 1.7.9 2.7L5 7.6 2.7 9.3l.9-2.7-2.3-1.7h2.8z" fill="#fff" />
      </svg>
    );
  }
  // Colombia y Ecuador comparten franjas (amarillo 1/2, azul 1/4, rojo 1/4);
  // Ecuador lleva el escudo, simplificado como un círculo.
  return (
    <svg {...common}>
      <rect width="30" height="20" fill="#CE1126" />
      <rect width="30" height="15" fill={pais === 'Ecuador' ? '#034EA2' : '#003893'} />
      <rect width="30" height="10" fill="#FCD116" />
      {pais === 'Ecuador' && <circle cx="15" cy="10" r="3.2" fill="#8C6A2E" stroke="#fff" strokeWidth=".8" />}
    </svg>
  );
}
