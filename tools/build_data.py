"""Turn raw/ + curated.txt into app/data.js. Fails loudly if a character is missing."""
import json, os, re, glob, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from newdata import EL, clean, facts, hits, set_row, talent_con, weapon_row
def load(p):
    with open(os.path.join(ROOT, 'raw', p), encoding='utf8') as f: return json.load(f)

setsraw = load('reliquary.json')['data']['items']
sets = {}
for k, v in setsraw.items():
    row = set_row(v)
    if row: sets[k] = row

cur = {}
with open(os.path.join(ROOT, 'tools', 'curated.txt'), encoding='utf8') as f:
    for line in f:
        if line.strip() and line[0] != '#':
            n, roles, st, mains, er, pals = line.strip().split('|')
            cur[n] = dict(roles=roles.split(','), sets=st.split(','), mains=[m.split(',') for m in mains.split('/')], er=int(er), pals=pals.split(','))

TOK = re.compile(r'(h?E|Q|P\d+|[AC]~?\d+|=.+ ~~ \S.*)$')
def steps(who, s):
    # Commas split buttons, except inside plain-word steps' brackets.
    out = [x.strip() for x in re.split(r',(?![^()]*\))(?! )', s) if x.strip()]
    for x in out:
        if not TOK.match(x): raise SystemExit('%s: bad rotation step %r' % (who, x))
    return out
rot = {}
with open(os.path.join(ROOT, 'tools', 'rotations.txt'), encoding='utf8') as f:
    for line in f:
        if line.strip() and line[0] != '#':
            n, o, sup, main, pre, note = [x.strip() for x in line.rstrip('\n').split('|')]
            rot[n] = dict(o=int(o), s=steps(n, sup), m=steps(n, main), p=steps(n, pre), n=note)
            if not (sup or main): raise SystemExit(n + ': no rotation')

enka = load('enka_store_gi_avatars.json')
chars, errors = {}, []
for p in glob.glob(os.path.join(ROOT, 'raw', 'avatar', '*.json')):
    base = os.path.basename(p)[:-5]
    d = load('avatar/%s.json' % base)['data']
    if d['name'].startswith('Manekin') or base.startswith('10000005'): continue
    el = EL[d['element']]
    name, ek = d['name'], base
    if name == 'Traveler':
        name = 'Traveler (%s)' % el
        ek = next(k for k, v in enka.items() if k.startswith('10000007-') and v.get('Element') == d['element'])
    if name not in cur: errors.append('no build row: ' + name); continue
    c = dict(cur.pop(name))
    if name not in rot: errors.append('no rotation row: ' + name); continue
    c['rot'] = rot.pop(name)
    c['hits'] = hits(d)
    if 'D' == c['roles'][0] and not c['rot']['m']: errors.append(name + ': carry without main steps')
    c.update(facts(d, name, enka.get(ek) or {})); con = c['con']
    if len(con) != 6: print('note:', name, 'has', len(con), 'constellations')
    chars[base] = c
errors += ['unknown name in table: ' + n for n in list(cur) + list(rot)]
byname = {c['name']: k for k, c in chars.items()}
for c in chars.values():
    for s in c['sets']:
        if s not in sets: errors.append('%s: bad set %s' % (c['name'], s))
    for q in c['pals']:
        if q not in byname: errors.append('%s: bad partner %s' % (c['name'], q))
    c['pals'] = [byname[q] for q in c['pals'] if q in byname]
    if not c['skills']: print('note: no import skill map for', c['name'])

curve = load('weaponCurve.json')['data']['90']['curveInfos']
weapons = {}
for p in glob.glob(os.path.join(ROOT, 'raw', 'weapon', '*.json')):
    d = load('weapon/' + os.path.basename(p))['data']
    w = weapon_row(d, curve)
    if w: weapons[str(d['id'])] = w
ids = {w['name']: k for k, w in weapons.items()}
cid = {c['name']: c for c in chars.values()}
with open(os.path.join(ROOT, 'tools', 'weapons.txt'), encoding='utf8') as f:
    for line in f:
        if not line.strip() or line[0] == '#': continue
        n, best, free = [x.strip() for x in line.rstrip('\n').split('|')]
        if n not in cid: errors.append('unknown name in weapons.txt: ' + n); continue
        for key, w in (('best', best), ('free', free)):
            if w not in ids: errors.append('%s: no weapon %r' % (n, w))
            elif weapons[ids[w]]['wt'] != cid[n]['wt']: errors.append('%s cannot use %s' % (n, w))
            else: cid[n][key] = ids[w]
        if 'free' in cid[n] and weapons[cid[n]['free']]['r'] > 4: errors.append(n + ': free weapon is 5 star')
with open(os.path.join(ROOT, 'tools', 'roles.txt'), encoding='utf8') as f:
    for line in f:
        if not line.strip() or line[0] == '#': continue
        n, role, st, mains, best, free = [x.strip() for x in line.rstrip('\n').split('|')]
        if n not in cid: errors.append('unknown name in roles.txt: ' + n); continue
        c, (rid, _, els) = cid[n], role.partition(':')
        if rid not in ('off', 'buff', 'res') or (rid == 'res') != bool(els): errors.append('%s: bad role %s' % (n, role))
        if st not in sets: errors.append('%s: bad role set %s' % (n, st))
        r = dict(id=rid, set=st, mains=c['mains'] if mains == '-' else [m.split(',') for m in mains.split('/')])
        if els: r['els'] = els.split(',')
        for key, w in (('best', best), ('free', free)):
            if w != '-':
                if w not in ids or weapons[ids[w]]['wt'] != c['wt']: errors.append('%s: bad role weapon %s' % (n, w))
                else: r[key] = ids[w]
        c.setdefault('alt', []).append(r)
with open(os.path.join(ROOT, 'tools', 'cons.txt'), encoding='utf8') as f:
    for line in f:
        if not line.strip() or line[0] == '#': continue
        n, at, kind, val, who, note = [x.strip() for x in line.rstrip('\n').split('|')]
        if n not in cid or at not in list('123456') or kind not in ('self', 'team', 'er', 'role', 'want') or (kind == 'team') != bool(who) or (val not in 'HPB' if kind == 'role' else not val.isdigit()):
            errors.append('bad line in cons.txt: ' + line.strip()); continue
        cid[n].setdefault('ce', []).append([int(at), kind, val if kind == 'role' else int(val), who, note])
# Short constellation texts: what it does and how to trigger it. C3 and C5 raise a talent by 3 levels.
cur = None
with open(os.path.join(ROOT, 'tools', 'cons_short.txt'), encoding='utf8') as f:
    for line in f:
        line = line.strip()
        if not line or line[0] == '#': continue
        if line[0] == '@':
            cur = cid.get(line[1:])
            if not cur: errors.append('unknown name in cons_short.txt: ' + line)
            continue
        p = [x.strip() for x in line.split('|')]
        if len(p) != 3 or p[0] not in list('1246') or not all(p): errors.append('bad line in cons_short.txt: ' + line); continue
        if cur: cur['con'][int(p[0]) - 1].update(s=p[1], t=p[2])
for n, c in cid.items():
    if n == 'Aloy': continue
    talent_con(c)
    errors += ['no short text: %s C%d' % (n, i + 1) for i in range(6) if 's' not in c['con'][i]]
errors += [n + ': needs two or more roles' for n, c in cid.items() if len(c.get('alt', '..')) < 2]
errors += ['no weapons row: ' + n for n, c in cid.items() if 'free' not in c or 'best' not in c]
if errors: raise SystemExit('\n'.join(errors))
out = json.dumps(dict(chars=chars, weapons=weapons, sets=sets), ensure_ascii=False, separators=(',', ':'))
with open(os.path.join(ROOT, 'app', 'data.js'), 'w', encoding='utf8') as f: f.write('window.DATA=' + out + ';')
print(len(chars), 'characters', len(weapons), 'weapons', len(sets), 'sets', len(out) // 1024, 'KB')
print({c['name']: c['conv'] for c in chars.values() if c['conv'] or 'moon' in c['flags'] or 'star' in c['flags']})
print([(w['name'], w['wt'], w['atk'], w['sub']) for w in weapons.values()][100:104], {w['wt'] for w in weapons.values()})
