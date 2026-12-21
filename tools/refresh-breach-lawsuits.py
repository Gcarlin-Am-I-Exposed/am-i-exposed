#!/usr/bin/env python3
"""Cada dia: encuentra las demandas de filtracion NUEVAS en classaction.org y
las anade al catalogo, para que el sitio tenga su pagina el mismo dia.

Por que importa, y por que diario y no semanal: la gente busca "[empresa]
lawsuit" justo cuando le llega la carta de aviso. Quien publica primero la
pagina de ese caso se queda con esa busqueda. El refresco semanal de acuerdos
(refresh-open-settlements.py) cubre lo que ya esta en reclamo; esto cubre el
otro extremo del embudo: la investigacion recien abierta, dias o semanas antes
de que haya un acuerdo.

La fuente es la misma de la que salieron los 1.614 casos del catalogo:
classaction.org/data-breach-lawsuits. Su robots.txt permite /data-breach-lawsuits
y responde 200 a una peticion normal, asi que no hace falta Firecrawl: urllib y
$0. (TopClassActions si da 403; por eso aquel usa Firecrawl y este no.)

El filtro mecanico, no de opinion. No inventamos ni un dato. Un caso nuevo solo
entra si la pagina real lo prueba:

  1. El titulo nombra una empresa que, limpia de coletillas y titulares, da un
     nombre de >=3 letras (el mismo nombre_limpio del constructor de paginas).
  2. La pagina es una investigacion abierta: trae las frases con que
     classaction.org pide afectados ("investigate whether a class action",
     "hear from people affected"). Si no, se descarta: no adivinamos la etapa.
  3. Tiene fecha (del JSON-LD datePublished o del sufijo del slug) y un bloque
     "At A Glance" para la descripcion.

Lo que no pasa del 1 al 3 no se guarda, y el informe dice cuantos cayeron y por
que, para que un cambio de maqueta se note en vez de meter basura en silencio.
Los campos que la pagina no afirma con claridad (afectados, estado de la sede)
quedan en null: el constructor ya los tolera. No se rellenan a ojo.

El estado de los casos que YA estan en el catalogo no se toca: un caso cerrado
o que llego a acuerdo no se re-lee aqui (eso vaciaria el archivo si la fuente
cambia de forma). Esto solo ANADE lo que todavia no existe.

Uso:
  python3 tools/refresh-breach-lawsuits.py            baja, parsea y escribe
  python3 tools/refresh-breach-lawsuits.py --dry-run  no escribe nada, informa
"""
import datetime
import json
import os
import re
import sys
import time
import html as _html
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'data', 'cao-lawsuits.json')
INDICE = 'https://www.classaction.org/data-breach-lawsuits'
BASE = 'https://www.classaction.org/data-breach-lawsuits/'
UA = ('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 '
      '(KHTML, like Gecko) Chrome/120.0 Safari/537.36')
HOY = datetime.date.today()
SECO = '--dry-run' in sys.argv
# Cota por corrida: diaria, los casos nuevos son unos pocos. Un numero alto solo
# aparece la primera vez; lo limitamos para no martillar la fuente ni publicar un
# bloque enorme sin revisar. Lo que no entre hoy entra manana (sigue sin pagina).
MAX_NUEVOS = int(os.environ.get('MAX_NUEVOS') or '40')

MESES = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July',
         'August', 'September', 'October', 'November', 'December']
MES_NUM = {m.lower(): i for i, m in enumerate(MESES) if m}

# --------------------------------------------------------------- slug / nombre
# Espejo de tools/build-settlement-pages.py. Si cambia alli, cambia aqui: el
# slug con que guardamos un caso tiene que ser el mismo con que el constructor
# decide si ya tiene pagina.
STOP = {'inc', 'llc', 'llp', 'co', 'corp', 'corporation', 'company', 'ltd', 'lp',
        'pllc', 'pc', 'the', 'and', 'of'}
NOTICIA = re.compile(r'^(judge|court)-|urge-judge|must-set-aside|-denies-|-denied-', re.I)
COLA_TITULAR = re.compile(
    r'-(agrees?(-to)?|reaches?|gets?|get|settles?|oks?|approves?|revised|'
    r'must|pays?)(-to)?(-\$?[\d.,]+[mkb]?)?$', re.I)


def slugify(s):
    s = re.sub(r'[^a-z0-9]+', '-', (s or '').lower())
    return re.sub(r'-+', '-', s).strip('-')


def nombre_limpio(empresa):
    """Quita la cola de titular del nombre, o None si la ficha es una noticia."""
    s = (empresa or '').strip()
    if not s or NOTICIA.search(slugify(s)):
        return None
    sl = slugify(s)
    antes = None
    while antes != sl:
        antes = sl
        sl = COLA_TITULAR.sub('', sl)
        sl = re.sub(r'-\$?[\d.,]+[mkb]?$', '', sl)
    if len(sl) < 3:
        return None
    return ' '.join(w.capitalize() for w in sl.split('-') if w)


# --------------------------------------------------------------- red
FIRECRAWL_API = 'https://api.firecrawl.dev/v2/scrape'
FIRECRAWL_CLAVE = os.environ.get('FIRECRAWL_API_KEY', '').strip()


def _bajar_directo(url, intentos=3):
    """GET con User-Agent de navegador. Devuelve (texto, motivo_del_fallo)."""
    motivo = None
    for i in range(intentos):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=40) as r:
                return r.read().decode('utf-8', 'replace'), None
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None, '404'
            motivo = f'HTTP {e.code}'
            time.sleep(2 * (i + 1))
        except (urllib.error.URLError, TimeoutError, OSError) as e:
            motivo = f'{type(e).__name__}: {e}'
            time.sleep(2 * (i + 1))
    return None, motivo


def _bajar_firecrawl(url, intentos=2):
    """El HTML crudo via Firecrawl. classaction.org rechaza las IP de los
    runners de GitHub (desde el 11/12/2026 todas las corridas programadas caian
    al bajar el indice); Firecrawl sale desde otra red. Mismo HTML que la
    descarga directa, asi que los parsers no cambian."""
    if not FIRECRAWL_CLAVE:
        return None
    cuerpo = json.dumps({'url': url, 'formats': ['rawHtml'],
                         'onlyMainContent': False, 'maxAge': 0}).encode()
    req = urllib.request.Request(FIRECRAWL_API, data=cuerpo, headers={
        'Content-Type': 'application/json',
        'Authorization': f'Bearer {FIRECRAWL_CLAVE}',
    })
    for i in range(intentos):
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                d = json.loads(r.read())
            dd = d.get('data') or {}
            estado = (dd.get('metadata') or {}).get('statusCode')
            if estado == 404:
                return None
            h = dd.get('rawHtml') or dd.get('html')
            if h:
                return h
            print(f'    firecrawl sin HTML (estado {estado}) en {url}', file=sys.stderr)
        except urllib.error.HTTPError as e:
            print(f'    firecrawl HTTP {e.code} en {url}', file=sys.stderr)
            if e.code in (401, 402, 403):
                return None
        except Exception as e:
            print(f'    firecrawl {e} en {url}', file=sys.stderr)
        time.sleep(10 * (i + 1))
    return None


def bajar(url, intentos=3):
    """Directo primero (gratis); si la fuente lo rechaza, Firecrawl.
    Devuelve el texto o None."""
    h, motivo = _bajar_directo(url, intentos)
    if h is not None or motivo == '404':
        return h
    print(f'    descarga directa fallo ({motivo}) en {url}; pruebo Firecrawl',
          file=sys.stderr)
    return _bajar_firecrawl(url)


# --------------------------------------------------------------- parsers puros
def _texto(fragmento):
    """Quita etiquetas y normaliza espacios de un trozo de HTML."""
    t = re.sub(r'<[^>]+>', ' ', fragmento)
    return re.sub(r'\s+', ' ', _html.unescape(t)).strip()


def slugs_del_indice(h):
    """Los slugs de caso que lista la pagina indice, en orden de aparicion."""
    vistos, orden = set(), []
    for m in re.finditer(r'href="/data-breach-lawsuits/([a-z0-9][a-z0-9-]+)"', h):
        s = m.group(1)
        if s not in vistos:
            vistos.add(s)
            orden.append(s)
    return orden


def empresa_de_titulo(h):
    """El nombre de la empresa, del <title>. 'ABC Supply Data Breach...' -> 'ABC Supply'."""
    m = re.search(r'<title>(.*?)</title>', h, re.S)
    if not m:
        return None
    t = _html.unescape(m.group(1)).strip()
    # Corta en el primer marcador de 'breach' o en el primer signo fuerte.
    t = re.split(r'\s+Data\s+(?:Breach|Security|Leak|Incident|Event|Exposure)\b',
                 t, maxsplit=1, flags=re.I)[0]
    t = re.split(r'[;:|]| - | – | — ', t, maxsplit=1)[0]
    return t.strip() or None


def fecha_de_slug(slug):
    """'abc-supply-august-2026' -> ('August 2026', 2026); si no, (None, None)."""
    m = re.search(r'-([a-z]+)-((?:19|20)\d\d)$', slug)
    if m and m.group(1) in MES_NUM:
        return f'{MESES[MES_NUM[m.group(1)]]} {m.group(2)}', int(m.group(2))
    return None, None


def publicado_de_html(h):
    """La fecha de publicacion del JSON-LD -> 'August 7, 2026'. None si no esta."""
    m = re.search(r'"datePublished"\s*:\s*"(\d{4})-(\d{2})-(\d{2})', h)
    if not m:
        return None
    y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if 1 <= mo <= 12:
        return f'{MESES[mo]} {d}, {y}'
    return None


def es_investigacion(h):
    """True si la pagina es una investigacion abierta (classaction.org pide afectados)."""
    t = h.lower()
    senales = ('investigate whether a class action',
               'investigating whether a class action',
               'hear from people affected',
               'need to hear from people',
               'want to hear from you',
               'attorneys working with classaction.org are looking into')
    return any(s in t for s in senales)


def nacional_de_html(h):
    return bool(re.search(r'\bnationwide\b', h, re.I))


# Vocabulario conservador: frase explicita -> etiqueta canonica del catalogo.
# Solo se busca dentro de la oracion que describe QUE filtro la brecha, no en
# toda la pagina, para no marcar un dato que la pagina solo menciona de pasada.
_DATOS = [
    (r'social security', 'Social Security Number'),
    (r"driver'?s? licen[sc]e", "Driver's License Number"),
    (r'date of birth|birth date', 'Date of Birth'),
    (r'passport', 'Passport Number'),
    (r'financial account', 'Financial Account Information'),
    (r'bank account', 'Bank Account Information'),
    (r'routing number', 'Routing Number'),
    (r'payment card|credit card|debit card', 'Payment Card Information'),
    (r'health insurance', 'Health Insurance Information'),
    (r'medical record', 'Medical Record Number'),
    (r'medical (information|history|treatment)|diagnos|health information',
     'Medical Information'),
    (r'taxpayer|tax id', 'Taxpayer Identification Number'),
    (r'biometric', 'Biometric Data'),
    (r'email address', 'Email Address'),
    (r'phone number|telephone', 'Phone Number'),
    (r'\busername\b.*\bpassword\b|\bpassword\b', 'Username and Password'),
    (r'\baddress(es)?\b', 'Address'),
]


_VERBO = (r'(?:impacted|involved|included|exposed|compromised|contained|'
          r'accessed|may have included|consisted of)')


def _oracion_brecha(h):
    """Union de las oraciones que afirman QUE filtro la brecha, o ''.

    Se exige que el verbo vaya pegado a 'breach'/'incident'/'information', para
    no engancharse con otra oracion que solo mencione 'data breach' de pasada
    (p. ej. 'if your information was exposed in the X data breach, you may...').
    Se unen todas las coincidencias: asi, si la pagina lo dice en dos frases, se
    leen las dos, y nunca se elige una sola equivocada.
    """
    t = _texto(h)
    trozos = []
    for pat in (r'(?:data breach|security incident)[,:;]?\s+' + _VERBO + r'\b([^.]{3,400})\.',
                r'\binformation\b[^.]{0,40}?' + _VERBO + r'\b([^.]{3,400})\.'):
        for m in re.finditer(pat, t, re.I):
            trozos.append(m.group(1))
    return ' '.join(trozos)


def datos_de_html(h):
    """Los tipos de dato filtrados que la oracion de la brecha afirma. [] si ninguna."""
    ora = _oracion_brecha(h).lower()
    if not ora:
        return []
    out = []
    for patron, etiqueta in _DATOS:
        if re.search(patron, ora) and etiqueta not in out:
            out.append(etiqueta)
    return out


def afectados_de_html(h):
    """El numero de afectados SOLO si la pagina lo afirma de forma inequivoca. None si no."""
    t = _texto(h)
    m = re.search(
        r'(?:approximately|about|some|totaling|notif\w+|impact\w+|affect\w+)\s+'
        r'([\d]{1,3}(?:,\d{3})+)\s+'
        r'(?:individuals|people|patients|customers|residents|members|consumers|'
        r'current and former)', t, re.I)
    if m:
        try:
            return int(m.group(1).replace(',', ''))
        except ValueError:
            return None
    return None


def parsear_caso(slug, h):
    """(registro, None) si el caso pasa el filtro; (None, motivo) si cae."""
    if not es_investigacion(h):
        return None, 'no es una investigacion abierta'
    cruda = empresa_de_titulo(h)
    emp = nombre_limpio(cruda)
    if not emp:
        return None, f'titulo sin empresa limpia ({cruda!r})'
    fecha, anio = fecha_de_slug(slug)
    publicado = publicado_de_html(h)
    if not fecha and publicado:
        # Deriva la fecha corta del publicado si el slug no la trae.
        mm = re.match(r'([A-Za-z]+) \d+, (\d{4})', publicado)
        if mm:
            fecha, anio = f'{mm.group(1)} {mm.group(2)}', int(mm.group(2))
    if not fecha:
        return None, 'sin fecha (ni en el slug ni en datePublished)'
    at = h.find('At A Glance')
    desc = _texto(h[at:at + 1400])[:900] if at >= 0 else ''
    if len(desc) < 40:
        return None, 'sin bloque "At A Glance" utilizable'
    registro = {
        'slug': slug,
        'empresa': cruda.strip(),
        'url': BASE + slug,
        'fecha': fecha,
        'anio': anio,
        'publicado': publicado or '',
        'estado_sede': '',
        'fuente_estado': '',
        'estados_notificados': [],
        'nacional': nacional_de_html(h),
        'afectados': afectados_de_html(h),
        'datos': datos_de_html(h),
        'estado_caso': 'investigacion abierta',
        'actualizacion': '',
        'titular': '',
        'fondo_acuerdo': None,
        'pago_por_persona': None,
        'desc': desc,
    }
    return registro, None


# --------------------------------------------------------------- orquestacion
def main():
    cao = json.load(open(DATA, encoding='utf-8'))
    ya = {c.get('slug') for c in cao}

    print(f'catalogo: {len(cao)} casos')
    indice = bajar(INDICE)
    if not indice:
        sys.exit('no se pudo bajar el indice de classaction.org '
                 '(ni directo ni con Firecrawl; revisa FIRECRAWL_API_KEY)')
    listados = slugs_del_indice(indice)
    print(f'indice: {len(listados)} casos listados')

    nuevos_slugs = [s for s in listados if s not in ya][:MAX_NUEVOS]
    print(f'sin pagina todavia: {len(nuevos_slugs)} '
          f'(se procesan hasta {MAX_NUEVOS} por corrida)')
    if not nuevos_slugs:
        print('nada nuevo hoy')
        return

    aceptados, caidos = [], []
    for slug in nuevos_slugs:
        h = bajar(BASE + slug)
        if not h:
            caidos.append((slug, 'no se pudo bajar la pagina'))
            continue
        reg, motivo = parsear_caso(slug, h)
        if reg:
            aceptados.append(reg)
            print(f'  + {slug}  ({reg["empresa"]}; datos={len(reg["datos"])})')
        else:
            caidos.append((slug, motivo))
            print(f'  - {slug}  descartado: {motivo}')
        time.sleep(1.2)  # cortesia con la fuente

    print(f'\naceptados: {len(aceptados)}   descartados: {len(caidos)}')

    if SECO:
        print('\n[--dry-run] no se escribe nada.')
        import json as _j
        print(_j.dumps(aceptados, ensure_ascii=False, indent=2))
        return

    if not aceptados:
        print('sin casos validos: no se escribe.')
        return

    cao.extend(aceptados)
    with open(DATA, 'w', encoding='utf-8') as f:
        # indent=1 / ensure_ascii=False / sin salto final: el mismo formato del
        # archivo, para que el diff sea solo los casos nuevos y no una
        # reescritura de los 1.614.
        json.dump(cao, f, ensure_ascii=False, indent=1)
    print(f'\nescritos {len(aceptados)} casos nuevos en data/cao-lawsuits.json '
          f'(ahora {len(cao)}).')


if __name__ == '__main__':
    main()
