# Compara, región por región, lo que calculó MathPad (<hoja>.json, de browser.js) con lo que calculó
# Mathcad Prime (<hoja>.mc.mcdx, de tools/mcdx_roundtrip.ps1): valor Y unidad (ambos llevados al SI).
#   python -I -X utf8 tools/engine_tests/compare.py [carpeta] [--md informe.md]
# Las regiones se emparejan por orden de aparición (Mathcad conserva el orden y los resultRef al guardar).
import sys, json, zipfile, math, os, glob
import xml.etree.ElementTree as ET

ML = '{http://schemas.mathsoft.com/math50}'
WS = '{http://schemas.mathsoft.com/worksheet50}'
U = '{http://schemas.mathsoft.com/units10}'
R = '{http://schemas.mathsoft.com/result10}'
STR_BASE = -8765432109870000          # cadenas de MathPad (translate.js stringValue)
TOL = 1e-6

# ---------- dimensiones: {m, kg, s, K, A, mol, cd} y factor al SI ----------
def D(**k): return k
BASE = {
    # SI y derivadas
    'm': (1, D(m=1)), 'kg': (1, D(kg=1)), 's': (1, D(s=1)), 'K': (1, D(K=1)), 'A': (1, D(A=1)), 'mol': (1, D(mol=1)), 'cd': (1, D(cd=1)),
    'N': (1, D(kg=1, m=1, s=-2)), 'Pa': (1, D(kg=1, m=-1, s=-2)), 'J': (1, D(kg=1, m=2, s=-2)), 'W': (1, D(kg=1, m=2, s=-3)),
    'Hz': (1, D(s=-1)), 'L': (1e-3, D(m=3)), 'ha': (1e4, D(m=2)), 'rad': (1, D()), 'deg': (math.pi / 180, D()), '°': (math.pi / 180, D()),
    'rev': (2 * math.pi, D()), '%': (0.01, D()), 'g': (1e-3, D(kg=1)), 'gm': (1e-3, D(kg=1)), 't': (1000, D(kg=1)), 'tonne': (1000, D(kg=1)),
    'min': (60, D(s=1)), 'h': (3600, D(s=1)), 'hr': (3600, D(s=1)), 'd': (86400, D(s=1)), 'day': (86400, D(s=1)),
    'kgf': (9.80665, D(kg=1, m=1, s=-2)), 'tf': (9806.65, D(kg=1, m=1, s=-2)), 'tonnef': (9806.65, D(kg=1, m=1, s=-2)),
    'lbf': (4.4482216152605, D(kg=1, m=1, s=-2)), 'lb': (0.45359237, D(kg=1)), 'kip': (4448.2216152605, D(kg=1, m=1, s=-2)),
    'psi': (6894.757293168, D(kg=1, m=-1, s=-2)), 'ksi': (6894757.293168, D(kg=1, m=-1, s=-2)), 'in': (0.0254, D(m=1)), 'ft': (0.3048, D(m=1)),
    'bar': (1e5, D(kg=1, m=-1, s=-2)), 'atm': (101325, D(kg=1, m=-1, s=-2)),
    # nombres largos de Mathcad (result.xml)
    'meter': (1, D(m=1)), 'kilogram': (1, D(kg=1)), 'second': (1, D(s=1)), 'kelvin': (1, D(K=1)), 'ampere': (1, D(A=1)), 'mole': (1, D(mol=1)),
    'candela': (1, D(cd=1)), 'newton': (1, D(kg=1, m=1, s=-2)), 'pascal': (1, D(kg=1, m=-1, s=-2)), 'joule': (1, D(kg=1, m=2, s=-2)),
    'watt': (1, D(kg=1, m=2, s=-3)), 'hertz': (1, D(s=-1)), 'radian': (1, D()), 'degree': (math.pi / 180, D()), 'gram': (1e-3, D(kg=1)),
    'liter': (1e-3, D(m=3)), 'hectare': (1e4, D(m=2)), 'minute': (60, D(s=1)), 'hour': (3600, D(s=1)), 'degC': (1, D(K=1)), 'degF': (5 / 9, D(K=1)),
    'K_delta': (1, D(K=1)), 'coulomb': (1, D(A=1, s=1)), 'volt': (1, D(kg=1, m=2, s=-3, A=-1)), 'revolution': (2 * math.pi, D()),
    'percent': (0.01, D()), '°C': (1, D(K=1)), '°F': (5 / 9, D(K=1)), 'Δ°C': (1, D(K=1)), 'Δ°F': (5 / 9, D(K=1)),
}
PREFIX = {'G': 1e9, 'M': 1e6, 'k': 1e3, 'h': 1e2, 'da': 10, 'd': 0.1, 'c': 1e-2, 'm': 1e-3, 'μ': 1e-6, 'u': 1e-6, 'n': 1e-9, 'p': 1e-12}
PREFIXABLE = {'m', 'g', 's', 'N', 'Pa', 'J', 'W', 'Hz', 'L', 'A', 'mol', 'cd', 'K', 'rad', 'bar'}
# unidades afines (solo cuando el resultado es un escalar en esa unidad sola)
AFFINE = {'°C': (1, 273.15), '°F': (5 / 9, 459.67 * 5 / 9), 'degC': (1, 273.15), 'degF': (5 / 9, 459.67 * 5 / 9)}


class UnitError(Exception):
    pass


def unit1(name):
    """(factor, dims) de un nombre de unidad simple, con prefijo si hace falta."""
    if name in BASE:
        return BASE[name]
    for p, f in PREFIX.items():
        if name.startswith(p) and name[len(p):] in PREFIXABLE:
            f0, d = BASE[name[len(p):]]
            return (f * f0, d)
    raise UnitError(name)


def dims_mul(a, b, p=1):
    out = dict(a)
    for k, v in b.items():
        out[k] = out.get(k, 0) + v * p
    return {k: v for k, v in out.items() if abs(v) > 1e-9}


def split_units(text):
    """Separa 'a*b/(c*d)^2' en [('*','a'), ('*','b'), ('/','(c*d)^2')] respetando paréntesis."""
    out, depth, cur, sign = [], 0, '', '*'
    for ch in text:
        if ch in '*/' and depth == 0:
            if cur:
                out.append((sign, cur))
            sign, cur = ch, ''
            continue
        depth += ch == '('
        depth -= ch == ')'
        cur += ch
    if cur:
        out.append((sign, cur))
    return out


def parse_calcpad_units(text):
    """'kN*m/s^2', 'kgf/cm^2', 'kg^0.5/(m^0.5*s)' -> (factor, dims)."""
    import re
    text = (text or '').replace('·', '*').replace('∕', '/').replace('−', '-').replace(' ', '')
    if text in ('', '1'):
        return (1.0, {})
    f, d = 1.0, {}
    for sg, tok in split_units(text):
        sign = -1 if sg == '/' else 1
        m = re.fullmatch(r'\((.*)\)(?:\^\(?(-?[\d.]+)\)?)?', tok)
        if m:
            p = float(m.group(2)) if m.group(2) else 1.0
            f2, d2 = parse_calcpad_units(m.group(1))
            f *= f2 ** (p * sign); d = dims_mul(d, d2, p * sign)
            continue
        m = re.fullmatch(r'([^\^]+)(?:\^\(?(-?[\d.]+)\)?)?', tok)
        if not m:
            raise UnitError(text)
        p = float(m.group(2)) if m.group(2) else 1.0
        name = m.group(1)
        if re.fullmatch(r'1[A-Za-z°].*', name):
            name = name[1:]   # "1g" (gramo forzado)
        f1, d1 = unit1(name)
        f *= f1 ** (p * sign)
        d = dims_mul(d, d1, p * sign)
    return (f, d)


def parse_mono(mono):
    """<u:unitMonomial> de Mathcad -> (factor, dims)."""
    f, d = 1.0, {}
    if mono is None:
        return (f, d)
    for x in mono:
        p = int(x.get('power-numerator') or 1) / int(x.get('power-denominator') or 1)
        f1, d1 = unit1(x.get('unit'))
        f *= f1 ** p
        d = dims_mul(d, d1, p)
    return (f, d)


# ---------- lectura de Mathcad ----------
def mc_value(e):
    if e.tag == ML + 'real':
        return {'re': [float(e.text)], 'f': 1.0, 'd': {}}
    if e.tag == ML + 'str':
        return {'str': e.text or ''}
    if e.tag == ML + 'unitedValue':
        mono = e.find(U + 'unitMonomial')
        f, d = parse_mono(mono)
        inner = [c for c in e if c.tag != U + 'unitMonomial']
        v = mc_value(inner[0]) if inner else {'other': 'empty'}
        if 're' in v:
            v['f'] = v['f'] * f; v['d'] = dims_mul(v['d'], d)
        if 'matrix' in v:
            for c in v['matrix']:
                if c and 're' in c:
                    c['f'] = c['f'] * f; c['d'] = dims_mul(c['d'], d)
        return v
    if e.tag == ML + 'matrix':
        nr, nc = int(e.get('rows')), int(e.get('cols'))
        cells = [mc_value(c) for c in e]
        # Mathcad guarda por columnas
        rm = [None] * (nr * nc)
        for k, c in enumerate(cells):
            r0, c0 = k % nr, k // nr
            rm[r0 * nc + c0] = c
        return {'matrix': rm, 'rows': nr, 'cols': nc}
    return {'other': e.tag.split('}')[-1]}


def mathcad_results(path):
    z = zipfile.ZipFile(path)
    res = {}
    if 'mathcad/result.xml' in z.namelist():
        for rd in ET.fromstring(z.read('mathcad/result.xml')).iter(R + 'resultData'):
            rid = rd.get('result-id')
            err = rd.find(R + 'engineErrors')
            r = rd.find(ML + 'result')
            if err is not None:
                res[rid] = {'error': ''.join(err.itertext()).strip()[:150]}
            elif r is not None and len(r):
                res[rid] = mc_value(r[0])
            else:
                res[rid] = {'none': True}
    ws = ET.fromstring(z.read('mathcad/worksheet.xml'))
    order = []

    def walk(regions):
        for reg in regions.findall(WS + 'region'):
            if not len(reg):
                continue
            body = list(reg)[0]
            tag = body.tag.split('}')[-1]
            if tag in ('Area', 'solveblock'):
                inner = body.find(WS + 'regions')
                if inner is not None:
                    walk(inner)
                continue
            if tag == 'math':
                order.append(res.get(body.get('resultRef'), {'none': True}))
    walk(ws.find(WS + 'regions'))
    corrupt = z.read('mathcad/worksheet.xml').decode('utf-8-sig').count('CorruptedRegion')
    return order, corrupt


# ---------- comparación ----------
def close(a, b):
    return abs(a - b) <= TOL * max(1.0, abs(a), abs(b))


def mp_si(e):
    """Valores de MathPad en SI: lista de (valor_si, dims) por celda."""
    re_ = e.get('re') or []
    units = e.get('units') or []
    out = []
    for k, v in enumerate(re_):
        ut = (units[k] if k < len(units) else units[0] if units else None) or ''
        f, d = parse_calcpad_units(ut)
        if ut in AFFINE and len(re_) == 1:
            a, b = AFFINE[ut]
            out.append((v * a + b, d))
        else:
            out.append((v * f, d))
    return out


def mc_si(v, override):
    """Valores de Mathcad en SI. override: (factor, dims, texto) de la unidad pedida en la región (o None)."""
    cells = v['matrix'] if 'matrix' in v else [v]
    out = []
    for c in cells:
        if 'str' in c:
            out.append(('str', c['str'])); continue
        if 're' not in c:
            out.append((None, None)); continue
        f, d = c['f'], c['d']
        val = c['re'][0]
        if override:
            of, od, ot = override
            if ot in AFFINE and not d and f == 1.0 and len(cells) == 1:
                a, b = AFFINE[ot]
                out.append((val * a + b, {'K': 1})); continue
            f *= of; d = dims_mul(d, od)
        out.append((val * f, d))
    return out


def same_dims(a, b):
    return dims_mul(a, b, -1) == {}


def compare_region(e, mc):
    """-> (estado, detalle). Estados: igual, distinto, unidad, solo_mathcad, solo_mathpad, ambos_error, sin_valor, omitido."""
    text = e.get('text', '')
    kind = e.get('kind')
    if e.get('type') == 'solve-line' and ':s:' not in str(e.get('id', '')):
        return ('omitido', 'valor de prueba / restricción (Mathcad no guarda su valor)')
    if '..' in text:
        return ('omitido', 'rango (Mathcad no guarda su valor)')
    if any(w in text for w in ('cspline(', 'lspline(', 'pspline(')) or ('clrunits(' in text and 'lsolve(' in text):
        return ('omitido', 'vector interno del spline (Mathcad guarda otra representación)')
    if kind == 'function':
        return ('omitido', 'función')
    ok = e.get('ok')
    mc_err = mc.get('error')
    if ok is False and mc_err:
        return ('ambos_error', f'MathPad: {e.get("error")} | Mathcad: {mc_err}')
    if ok is False:
        if 'none' in mc or ('re' not in mc and 'matrix' not in mc and 'str' not in mc):
            return ('ambos_error', f'MathPad: {e.get("error")} | Mathcad: sin valor')
        return ('solo_mathcad', f'MathPad: {e.get("error")}')
    if mc_err:
        return ('solo_mathpad', f'Mathcad: {mc_err}')
    if 'none' in mc or ('re' not in mc and 'matrix' not in mc and 'str' not in mc):
        return ('sin_valor', 'Mathcad no guardó resultado')
    # cadenas
    re_ = e.get('re') or []
    if e.get('str') is not None or (len(re_) == 1 and re_[0] <= STR_BASE):
        if 'str' in mc:
            s = e.get('str')
            return ('igual', '') if s is None or s == mc['str'] else ('distinto', f'cadena «{s}» vs «{mc["str"]}»')
        return ('distinto', f'MathPad da cadena, Mathcad {mc}')
    if 'str' in mc:
        return ('distinto', f'Mathcad da cadena «{mc["str"]}», MathPad {re_[:3]}')
    try:
        ours = mp_si(e)
        over = None
        if e.get('unitText'):
            f, d = parse_calcpad_units(e['unitText'].replace(' ', ''))
            over = (f, d, e['unitText'].strip())
        theirs = mc_si(mc, over)
    except UnitError as ex:
        return ('unidad_desconocida', f'unidad «{ex}»')
    if len(ours) != len(theirs):
        return ('distinto', f'tamaño {len(ours)} vs {len(theirs)}')
    unordered = any(w in text for w in ('eigenvals', 'polyroots'))
    if unordered:
        ours = sorted(ours, key=lambda t: t[0]); theirs = sorted(theirs, key=lambda t: t[0])
    for (a, da), (b, db) in zip(ours, theirs):
        if b is None or isinstance(b, str):
            return ('distinto', f'celda rara en Mathcad {b}')
        if not close(a, b):
            if close(abs(a), abs(b)) and 'eigenvecs' in text:
                continue   # signo de un autovector
            return ('distinto', f'MathPad={fmt(a)} Mathcad={fmt(b)} (SI)')
        if not same_dims(da, db):
            return ('unidad', f'MathPad {da} vs Mathcad {db}')
    return ('igual', '')


def fmt(v):
    return f'{v:.6g}'


def run(folder, md=None):
    report = []
    totals = {}
    lines = []
    for jp in sorted(glob.glob(os.path.join(folder, '*.json'))):
        name = os.path.basename(jp)[:-5]
        if name.startswith('_'):
            continue
        mc_path = os.path.join(folder, name + '.mc.mcdx')
        data = json.load(open(jp, encoding='utf-8'))
        regs = [e for e in data['regions'] if e['type'] in ('math', 'solve-line')]
        if not os.path.exists(mc_path):
            lines.append(f'## {name}\n\nMathcad no devolvió archivo (.mc.mcdx).\n')
            continue
        order, corrupt = mathcad_results(mc_path)
        n = {}
        lines.append(f'## {name}\n')
        if corrupt:
            lines.append(f'**{corrupt} regiones dañadas (CorruptedRegion): Mathcad no entendió su XML**\n')
        if len(order) != len(regs):
            lines.append(f'Aviso: {len(regs)} regiones exportadas, {len(order)} matemáticas en Mathcad.\n')
        for e, mc in zip(regs, order):
            st, det = compare_region(e, mc)
            n[st] = n.get(st, 0) + 1
            totals[st] = totals.get(st, 0) + 1
            if st not in ('igual', 'omitido'):
                lines.append(f'- **{st}** `{e.get("text", "")[:90]}`{(" |" + e["unitText"]) if e.get("unitText") else ""} — {det}')
        lines.append('\n' + '  '.join(f'{k}={v}' for k, v in sorted(n.items())) + '\n')
    head = ['# Batería del motor contra Mathcad Prime\n', '  '.join(f'{k}={v}' for k, v in sorted(totals.items())), '']
    out = '\n'.join(head + lines)
    print(out)
    if md:
        open(md, 'w', encoding='utf-8').write(out)
    return totals


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    md = sys.argv[sys.argv.index('--md') + 1] if '--md' in sys.argv else None
    if md in args:
        args.remove(md)
    folder = args[0] if args else os.path.join(os.environ.get('LOCALAPPDATA', ''), 'Temp', 'mathpad_engine_tests')
    run(folder, md)
