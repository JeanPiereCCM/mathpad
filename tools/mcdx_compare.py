# Compara lo que calculó MathPad con lo que calculó Mathcad Prime para una hoja exportada a .mcdx.
#   python -I -X utf8 tools/mcdx_compare.py prueba.json prueba.mc.mcdx
# prueba.json lo deja tools/mcdx_export_test.js (valores de MathPad en SI, o en la unidad pedida);
# prueba.mc.mcdx lo deja tools/mcdx_roundtrip.ps1 (Mathcad abrió prueba.mcdx, calculó y guardó copia).
# Las regiones se emparejan por el texto de la expresión (Mathcad renumera region-id al guardar).
# Mathcad solo guarda valores de las regiones con "=": exportar con {evalAll: true} para ver todos.
import sys, json, zipfile, math
import xml.etree.ElementTree as ET

ML = '{http://schemas.mathsoft.com/math50}'
WS = '{http://schemas.mathsoft.com/worksheet50}'
STR_BASE = -8765432109870000          # cadenas de MathPad (translate.js stringValue)


def mathcad_regions(path):
    z = zipfile.ZipFile(path)
    ws = ET.fromstring(z.read('mathcad/worksheet.xml'))
    res = {}
    if 'mathcad/result.xml' in z.namelist():
        for d in ET.fromstring(z.read('mathcad/result.xml')):
            r = d.find(ML + 'result')
            vals = None
            if r is not None:
                m = r.find('.//' + ML + 'matrix')
                if m is not None:   # Mathcad guarda las matrices por columnas
                    nr, nc = int(m.get('rows')), int(m.get('cols'))
                    flat = [float(next(c.iter(ML + 'real')).text) if list(c.iter(ML + 'real')) else math.nan for c in m]
                    vals = [flat[c * nr + i] for i in range(nr) for c in range(nc)]
                elif r.find('.//' + ML + 'str') is not None:
                    vals = 'str'
                else:
                    vals = [float(x.text) for x in r.iter(ML + 'real')]
            errs = [e.text for e in d.iter() if e.tag.endswith('errorCode')]
            res[d.get('result-id')] = (vals, errs)
    regs, seen = {}, {}

    def sig(body):
        parts = []
        for c in body:
            if c.tag.split('}')[-1] in ('resultFormat', 'formattingOverride'):
                continue
            for a in list(c.iter(ML + 'algorithm')):
                a.text = ''
            # Mathcad normaliza (neg 5) -> -5: se ignoran los signos
            parts.append(''.join(t.strip() for t in c.itertext()).replace('-', ''))
        k = '|'.join(parts)
        seen[k] = seen.get(k, 0) + 1
        return f'{k}#{seen[k]}'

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
            g = sig(body) if tag == 'math' else None
            if g:
                regs[g] = res.get(body.get('resultRef'))
            regs['id:' + reg.get('region-id')] = g
    walk(ws.find(WS + 'regions'))
    corrupt = z.read('mathcad/worksheet.xml').decode('utf-8-sig').count('CorruptedRegion')
    return regs, corrupt


def same(a, b):
    return all(not math.isnan(x) and not math.isnan(y) and abs(x - y) <= 1e-6 * max(1.0, abs(x), abs(y)) for x, y in zip(a, b)) and len(a) == len(b)


def main(json_path, mc_path):
    expected = json.load(open(json_path, encoding='utf-8'))
    mine, _ = mathcad_regions(mc_path.replace('.mc.mcdx', '.mcdx'))
    theirs, corrupt = mathcad_regions(mc_path)
    n = {'iguales': 0, 'distintos': 0, 'solo Mathcad calcula': 0, 'sin valor': 0}
    for e in expected:
        if e['type'] != 'math' or not e.get('evaluated', True):
            continue
        text = e.get('text', '')[:70]
        g = mine.get('id:' + str(e['region']))
        if g is None or g not in theirs:
            print('FALTA en Mathcad:', text); n['distintos'] += 1
            continue
        r = theirs[g]
        mc = r[0] if r else None
        mp = e.get('re')
        if '..' in text or e.get('kind') == 'function':
            continue
        if mp and any(u == '%' for u in (e.get('units') or []) if u):
            mp = [v / 100 for v in mp]
        if mp and any(u == '°' for u in (e.get('units') or []) if u):
            mp = [v * math.pi / 180 for v in mp]
        if not e.get('ok'):
            if mc:
                print(f'solo Mathcad calcula: {text}  (MathPad: {e.get("error")})'); n['solo Mathcad calcula'] += 1
            continue
        if mp and len(mp) == 1 and mp[0] <= STR_BASE and mc == 'str':
            n['iguales'] += 1
            continue
        if not mc or mc == 'str':
            print(f'SIN VALOR en Mathcad: {text}  MathPad={mp[:4] if mp else mp}  errores={r[1] if r else None}'); n['sin valor'] += 1
        elif same(mp, mc):
            n['iguales'] += 1
        else:
            print(f'DISTINTO: {text}  MathPad={[round(v, 6) for v in mp[:6]]}  Mathcad={[round(v, 6) for v in mc[:6]]}'); n['distintos'] += 1
    if corrupt:
        print(f'*** {corrupt} regiones dañadas (CorruptedRegion): Mathcad no entendió su XML')
    print('  '.join(f'{k}={v}' for k, v in n.items()))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
