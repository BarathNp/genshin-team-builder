"""Spiral Abyss and Stygian Onslaught rotations for the LIVE game patch.
The source publishes a manifest naming the live patch, so a new patch is picked up by itself."""
import json, os, re, threading, time, datetime
BASE = 'https://static.nanoka.cc/'
AVATARS = 'https://gi.yatta.moe/api/v2/en/avatar'
REFRESH = 6 * 3600
ELS = ('Pyro', 'Hydro', 'Anemo', 'Electro', 'Dendro', 'Cryo', 'Geo')
# Icon codes used in boss tips. Worked out by comparing every past boss's tips with its written mechanics.
ICON = {'11001': 'Cryo', '11002': 'Hydro', '11003': 'Pyro', '11004': 'Electro', '11005': 'Anemo', '11006': 'Geo', '11007': 'Dendro',
        '11024': 'Electro Swirl', '11028': 'Pyro Swirl', '11029': 'Lunar-Bloom', '11034': 'Lunar-Charged'}
lock, memo = threading.Lock(), {}

def plain(s): return re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '', (s or '').replace('\\n', ' '))).strip()

def needs(text):
    """What a line of game text asks for, as something a team can be checked against."""
    rx = [r for r in ('Lunar-Charged', 'Lunar-Bloom', 'Lunar-Crystallize', 'Stellar-Conduct', 'Stellar Swirl', 'Pyro Swirl', 'Electro Swirl') if r in text]
    if 'Stellar Glimmer' in text: rx.append('Stellar')
    if re.search(r'Lunar Reaction|Moonsign', text): rx.append('Lunar')
    if re.search(r'(?<!Pyro )(?<!Electro )(?<!Stellar )Swirl', text): rx.append('Swirl')
    bare = re.sub(r'(Pyro|Electro) Swirl', '', text)
    el = [e for e in ELS if re.search(e, bare)]
    also = [k for k, p in (('heal', r'Healing'), ('shield', r'Shield'), ('bond', r'Bond of Life'), ('ns', r'Nightsoul'), ('plunge', r'Plung')) if re.search(p, text)]
    return dict(rx=rx, el=el, also=also)

def tip(s):
    """Turn one recommendation string into readable text. Returns (text, had_unknown_icon)."""
    unknown, parts = False, []
    for part in re.split(r'\s*<Color=#FFFFFF40>\s*\|\s*</Color>\s*', s or ''):
        icons = re.findall(r'\{SPRITE_PRESET#(\d+)\}', part)
        names = [ICON[i] for i in icons if i in ICON]
        if len(names) < len(icons): unknown = True
        if icons and not names: continue
        words = plain(re.sub(r'\{[^}]*\}', '', part)).replace('have an advantage', '').strip()
        parts.append((' and '.join(names) + ' ' + (words.lower() if names else words)).strip())
    return parts, unknown

def boss(b):
    rec = b.get('recommend_list') or []
    good, u1 = tip(rec[0]) if rec else ([], False)
    bad, u2 = tip(rec[1]) if len(rec) > 1 else ([], False)
    mech = [dict(n=plain(n), d=plain(d)) for n, d in zip(b.get('monster_buff_name_list') or [], b.get('monster_buff_detail_list') or [])]
    n = needs(' | '.join(good))
    # Mechanics that name Stellar Glimmer or Lunar reactions are a hint even when the tip icon is unknown.
    if u1 and any('Stellar Glimmer' in m['d'] for m in mech) and 'Stellar' not in n['rx']: n['rx'].append('Stellar'); good.append('Stellar Glimmer reactions')
    return dict(good=good, bad=bad, need=n, avoid=needs(' | '.join(bad)), unknown=u1 or u2, mech=mech)

class Store:
    def __init__(self, root, fetch):
        self.dir, self.fetch = os.path.join(root, 'cache', 'endgame'), fetch
    def get(self, url, name, fresh=False):
        p = os.path.join(self.dir, name)
        if not fresh and os.path.exists(p):
            with open(p, encoding='utf8') as f: return json.load(f)
        d = json.loads(self.fetch(url))
        os.makedirs(self.dir, exist_ok=True)
        with open(p + '.tmp', 'w', encoding='utf8') as f: json.dump(d, f)
        os.replace(p + '.tmp', p)
        return d

def window(items, now):
    """Entries still running somewhere in the world, plus the next one."""
    edge = (now - datetime.timedelta(hours=14)).strftime('%Y-%m-%d %H:%M:%S')
    rows = sorted((v['begin'], k, v) for k, v in items.items() if v.get('begin') and v.get('end', '') > edge)
    return [(k, v) for _, k, v in rows][:3]

def build(store):
    man = store.get(BASE + 'manifest.json', 'manifest.json', True)
    ver = man['gi']['live']
    if not re.fullmatch(r'[\w.]{1,12}', ver): raise ValueError('odd version')
    root = '%sgi/%s/' % (BASE, ver)
    now = datetime.datetime.utcnow()
    tower = store.get(root + 'tower.json', ver + '_tower.json', True)
    ley = store.get(root + 'leyline.json', ver + '_leyline.json', True)
    detail = lambda kind, i: store.get('%sen/%s/%d.json' % (root, kind, int(i)), '%s_%s_%d.json' % (ver, kind, int(i)))
    # Every boss Stygian has ever used, by portrait: the same tips apply when it shows up in the Abyss.
    known, styg = {}, []
    live = {k for k, _ in window(ley, now)}
    for k in sorted(ley):
        try: d = detail('leyline', k)
        except Exception:
            if k in live: raise
            continue
        foes = []
        for b in list(d['level'].values())[-1]['level_config'].values():
            x = boss(b); x.update(name=plain(b['name']).split(':')[0], icon=b['icon']); known[b['icon']] = x; foes.append(x)
        sides = lambda fs: [dict(title=f['name'], buff='', need=f['need'], avoid=f['avoid'], foes=[f]) for f in fs]
        if k not in live: continue
        # Hard and Menacing have their own enemy level, boss text and rule about using a character twice.
        modes = {}
        for l in d['level'].values():
            c = l.get('difficulty_config') or {}; key = {'Hard': 'hard', 'Menacing': 'menace'}.get(c.get('name'))
            if key: modes[key] = dict(level=l['monster_level'], once=any('multiple times' in x for x in c.get('desc_list') or []),
                                      sides=sides([dict(boss(b), name=plain(b['name']).split(':')[0], icon=b['icon'], low=True) for b in l['level_config'].values()]))
        styg.append(dict(id=k, name=ley[k]['en'], begin=ley[k]['begin'], end=ley[k]['end'], sides=sides(foes), modes=modes))
    abyss = []
    for k, v in window(tower, now):
        fl = detail('tower', k)['floor']['12']; sides = []
        for key, title in (('first', 'First half'), ('second', 'Second half')):
            foes = []
            for r, room in sorted(fl['room'].items()):
                for m in room[key]:
                    h = known.get(m['icon']) or {}
                    foes.append(dict(h, name=plain(m['name']), icon=m['icon'], chamber=int(r), tips=bool(h)))
            buff = plain(fl.get(key + '_half_buff')) or ' '.join(plain(b if isinstance(b, str) else b.get('desc') or b.get('description')) for b in fl.get('buff') or [])
            sides.append(dict(title=title, buff=buff, need=needs(buff), avoid=needs(''), foes=foes))
        abyss.append(dict(id=k, name=v['en'], bless=plain(v['desc']), begin=v['begin'], end=v['end'], sides=sides))
    names = []
    try:
        for a in json.loads(store.fetch(AVATARS))['data']['items'].values():
            if (a.get('release') or 9e12) < time.time() and not a['name'].startswith('Manekin'): names.append(a['name'])
    except Exception: pass
    return dict(version=ver, checked=time.time(), abyss=abyss, stygian=styg, released=sorted(set(names)))

def load(root, fetch):
    with lock:
        if memo.get('at', 0) > time.time() - (REFRESH if memo.get('ok') else 300): return memo['data']
        s, last = Store(root, fetch), os.path.join(root, 'cache', 'endgame', 'last.json')
        try:
            data = build(s)
            with open(last, 'w', encoding='utf8') as f: json.dump(data, f)
            memo.update(at=time.time(), ok=True, data=data)
        except Exception as e:
            data = dict(error=True, abyss=[], stygian=[], released=[])
            if os.path.exists(last):
                with open(last, encoding='utf8') as f: data = json.load(f)
            data['stale'] = True; print('endgame refresh failed:', repr(e), flush=True)
            memo.update(at=time.time(), ok=False, data=data)
        return data
