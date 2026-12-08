// Valida el sitio de reclamo antes de que se convierta en un enlace, en el
// navegador. Es el gemelo en JavaScript de tools/_claim_site.py: la misma
// regla, en dos lenguajes, porque el enlace se escribe en dos sitios (las
// paginas estaticas las genera Python; el reporte gratis lo pinta esta pagina
// leyendo el indice de acuerdos). tools/test-claim-site.py corre el mismo
// corpus por los dos y falla si discrepan en una sola entrada, asi que este
// archivo y _claim_site.py tienen que moverse juntos.
//
// Este valor no es nuestro: sale de raspar la pagina de otro con una regular y
// luego se publica como "el unico sitio donde un reclamo cuenta". Si la fuente
// cambia de maqueta o la extraccion muerde texto que no era el dominio,
// publicariamos ese destino con nuestra recomendacion encima. Por eso nada se
// pinta sin pasar por aqui: lo que no sea un host claramente bien formado se
// descarta y la tarjeta dice que no hay sitio registrado.

// Un host normal: etiquetas alfanumericas separadas por puntos y un TLD de
// letras. Sin credenciales, sin puerto, sin espacios, sin dos puntos.
const HOST = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i;

// Caminos como FTC.gov/enforcement/refunds/cafepress-settlement. Se permiten,
// pero solo con los caracteres de una ruta corriente.
const RUTA = /^[A-Za-z0-9._~\-/%]{0,160}$/;

const ESQUEMAS_MALOS = ['javascript:', 'data:', 'vbscript:', 'file:', 'about:', 'blob:'];

// Caracteres que no caben en un host de fiar: espacios, control, backslash,
// credenciales y los signos de un fragmento de HTML mal raspado.
const MALOS = ['\n', '\r', '\t', ' ', '\\', '@', '<', '>', '"', "'"];

/**
 * Devuelve una URL https segura, o null si el valor no es de fiar.
 * Nunca lanza: entra cualquier cosa que haya quedado en el JSON y sale un
 * enlace publicable o nada.
 * @param {unknown} valor
 * @returns {string | null}
 */
export function normalizar(valor) {
  if (!valor || typeof valor !== 'string') return null;
  // Solo por la cola. Limpiar tambien la cabeza era mas permisivo de lo que
  // parece: convertia <evil.com y "evil.com en un enlace a evil.com con
  // nuestra recomendacion encima, en vez de descartar un valor que
  // evidentemente salio mal de la extraccion. Lo que lleve esos caracteres
  // delante cae en la comprobacion de abajo, que es lo correcto.
  let s = valor.trim().replace(/[.,;)"'<>]+$/, '');
  if (!s || s.length > 200) return null;

  const bajo = s.toLowerCase();
  if (MALOS.some((c) => s.includes(c))) return null;
  if (ESQUEMAS_MALOS.some((e) => bajo.startsWith(e)) || bajo.slice(0, 12).includes('%')) return null;

  // El esquema, si viene, solo puede ser http o https. Todo sale en https.
  if (bajo.startsWith('http://') || bajo.startsWith('https://')) {
    s = s.slice(s.indexOf('://') + 3);
  } else if (s.includes('://')) {
    return null;
  }

  s = s.replace(/^\/+/, '');
  const barra = s.indexOf('/');
  const host = barra < 0 ? s : s.slice(0, barra);
  const resto = barra < 0 ? '' : s.slice(barra + 1);
  if (!HOST.test(host)) return null;
  if (resto && !RUTA.test(resto)) return null;
  // Un host con guion al principio o al final de una etiqueta no existe.
  if (host.split('.').some((e) => e.startsWith('-') || e.endsWith('-'))) return null;

  return 'https://' + host + (resto ? '/' + resto : '');
}

/**
 * Como se escribe el sitio en pantalla: el valor original ya validado, sin el
 * esquema. null si el valor no es de fiar.
 * @param {unknown} valor
 * @returns {string | null}
 */
export function mostrar(valor) {
  const u = normalizar(valor);
  return u ? u.replace('https://', '') : null;
}
