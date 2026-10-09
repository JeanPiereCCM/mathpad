import zipfile, json, sys, re
import xml.etree.ElementTree as ET
ML = '{http://schemas.mathsoft.com/math50}'
U = '{http://schemas.mathsoft.com/units10}'
R = '{http://schemas.mathsoft.com/result10}'
root = sys.argv[1]
L = json.load(open(root + '/app/wwwroot/_list.json', encoding='utf8'))
out = {}
def val(e):
    # returns {re, unit}
    if e.tag == ML + 'real': return {'re': float(e.text), 'u': None}
    if e.tag == ML + 'unitedValue':
        re_ = e.find(ML + 'real')
        if re_ is None:
            mx = e.find(ML + 'matrix')
            if mx is None: return {'other': [c.tag.split('}')[1] for c in e]}
            mono = e.find(U + 'unitMonomial')
            u = [[x.get('unit'), int(x.get('power-numerator') or 1) / int(x.get('power-denominator') or 1)] for x in mono] if mono is not None else None
            cells = [val(c) for c in mx]
            for c in cells: c['u'] = u
            return {'kind': 'matrix', 'rows': int(mx.get('rows')), 'cols': int(mx.get('cols')), 'cells': cells}
        v = float(re_.text)
        mono = e.find(U + 'unitMonomial')
        u = [[x.get('unit'), int(x.get('power-numerator') or 1) / int(x.get('power-denominator') or 1)] for x in mono] if mono is not None else None
        return {'re': v, 'u': u}
    if e.tag == ML + 'str': return {'str': e.text or ''}
    return {'other': e.tag}
for p in L:
    z = zipfile.ZipFile(p)
    txt = z.read('mathcad/result.xml').decode('utf-8-sig')
    d = ET.fromstring(txt)
    m = {}
    for rd in d.iter(R + 'resultData'):
        rid = rd.get('result-id')
        err = rd.find(R + 'engineErrors')
        res = rd.find(ML + 'result')
        if err is not None:
            m[rid] = {'kind': 'error', 'msg': ''.join(err.itertext()).strip()[:120]}
        elif res is not None and len(res):
            e = res[0]
            if e.tag == ML + 'matrix':
                cells = [val(c) for c in e]
                m[rid] = {'kind': 'matrix', 'rows': int(e.get('rows')), 'cols': int(e.get('cols')), 'cells': cells}
            else:
                v = val(e)
                m[rid] = v if 'kind' in v else {'kind': 'str' if 'str' in v else 'real' if 're' in v else 'other', **v}
        else:
            m[rid] = {'kind': 'none'}
    out[p] = m
    print(p[-50:], len(m), sum(1 for v in m.values() if v['kind'] != 'none'))
json.dump(out, open(root + '/app/wwwroot/_results.json', 'w', encoding='utf8'))
