"""Characters, weapons and artifact sets that came out after app/data.js was made.
Facts come from Project Yatta. The role and build are a guess from the skill text, marked as basic advice in the app.
tools/build_data.py uses the same fact readers, so both give the same result."""
import json, os, re, threading, time
API = 'https://gi.yatta.moe/api/v2/en/'
CURVE = 'https://gi.yatta.moe/api/v2/static/weaponCurve'
ENKA = 'https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/gi/avatars.json'
EL = dict(Fire='Pyro', Water='Hydro', Wind='Anemo', Electric='Electro', Grass='Dendro', Ice='Cryo', Rock='Geo')
WT = dict(WEAPON_SWORD_ONE_HAND='Sword', WEAPON_CLAYMORE='Claymore', WEAPON_POLE='Polearm', WEAPON_BOW='Bow', WEAPON_CATALYST='Catalyst')

# ---------- facts ----------
def clean(s):
    s = re.sub(r'<[^>]+>|\{/?LINK[^}]*\}', '', s or '').replace('\\n', ' ').replace('\ufffd', '')
    s = re.sub(r'\{LAYOUT_PC#([^}]*)\}', r'\1', s); s = re.sub(r'\{LAYOUT_\w+#[^}]*\}', '', s).lstrip('#')
    return re.sub(r'\s+', ' ', s).strip()

def set_row(v):
    fx = [clean(x) for x in v['affixList'].values()]
    if len(fx) == 2 and max(v['levelList']) >= 4:
        return dict(name=v['name'], icon=v['icon'], two=fx[0], four=fx[1], r=max(v['levelList']))

def weapon_row(d, curve):
    if d['rank'] < 3 or not d.get('upgrade'): return None
    promo = d['upgrade']['promote'][-1]
    if promo['unlockMaxLevel'] != 90: return None
    pr = d['upgrade']['prop']
    atk = pr[0]['initValue'] * curve[pr[0]['type']] + promo.get('addProps', {}).get('FIGHT_PROP_BASE_ATTACK', 0)
    sub = None
    if len(pr) > 1 and pr[1].get('initValue'):
        sub = [pr[1]['propType'], round(pr[1]['initValue'] * curve[pr[1]['type']], 4)]
    af = list((d.get('affix') or {}).values())
    return dict(name=d['name'], wt=d['type'], r=d['rank'], icon=d['icon'], atk=round(atk), sub=sub,
                pn=af[0]['name'] if af else '', p=[clean(x) for x in af[0]['upgrade'].values()] if af else [])

def talents(d): return [t for t in d['talent'].values() if t.get('name')]

def hits(d):
    na = re.sub(r'<[^>]+>', '', next(iter(d['talent'].values()))['description']).split('Charged Attack')[0]
    hit = re.search(r'(?:up to|maximum of) (\d+|three)', na)
    return 3 if hit and hit[1] == 'three' else int(hit[1]) if hit else 1

def facts(d, name, e):
    tal = talents(d)
    names = ' '.join(t['name'] for t in tal)
    text = clean(' '.join(t['description'] for t in tal))
    flags = []
    if 'Moonsign Benediction' in names: flags.append('moon')
    if "Witch's Eve Rite" in names: flags.append('hex')
    if 'Stellar Jubilee' in names: flags.append('star')
    if "Nightsoul's Blessing" in text: flags.append('ns')
    conv = []
    for t in tal:
        tx = clean(t['description'])
        if 'Moonsign Benediction' in t['name'] and 'converted into' in tx:
            conv += [r for r in ('Lunar-Charged', 'Lunar-Bloom', 'Lunar-Crystallize') if r in tx]
        if 'Moonsign Benediction' in t['name'] and re.search(r'Lunar-\w+', tx) and 'converted' not in tx and 'convert' in tx:
            conv += [r for r in ('Lunar-Charged', 'Lunar-Bloom', 'Lunar-Crystallize') if r in tx]
        if 'Stellar Jubilee' in t['name']:
            if re.search(r'Superconduct', tx): conv.append('Stellar-Conduct')
            if re.search(r'Cryo Swirl', tx): conv.append('Stellar Swirl')
    kit = [dict(n=t['name'], d=clean(t['description'])) for t in tal if t['type'] in (0, 1)][1:] + \
          [dict(n=t['name'], d=clean(t['description'])) for t in tal if t['type'] == 2][:3]
    con = [dict(n=x['name'], d=clean(x['description'])) for _, x in sorted((d.get('constellation') or {}).items(), key=lambda i: int(i[0]))]
    return dict(con=con, name=name, el=EL[d['element']], wt=WT[d['weaponType']], r=d['rank'], icon=d['icon'], flags=flags, conv=sorted(set(conv)),
                region=d['region'], rel=d.get('release') or 0, asc=d['specialProp'], kit=kit,
                skills=e.get('SkillOrder') or [], proud=e.get('ProudMap') or {})

def talent_con(c):
    """C3 and C5 raise a talent by 3 levels."""
    for i in (2, 4):
        if i >= len(c['con']): continue
        d, k = c['con'][i]['d'], [x['n'] for x in c['kit']]
        at = next((j for j, x in enumerate(k[:3]) if x and x in d), None)
        na = at is None or 'Normal Attack' in d
        c['con'][i].update(s=('Normal and Charged Attacks go' if na else 'Skill goes' if at == 0 else 'Burst goes') + ' up 3 levels' + (', and Lunar reactions hit 1.5% harder' if 'Lunar Reaction DMG' in d else ''), t='Always on')

# ---------- basic advice, guessed from the kit ----------
def scaling(d):
    """The stat their numbers grow with most. Healing, shield and buff numbers count too, and so does their level-up stat."""
    n = dict(H=0, D=0, M=0, A=0)
    for t in talents(d):
        if t['type'] not in (0, 1) or not t.get('promote'): continue
        for line in t['promote']['1']['description']:
            if '{param' not in line or 'Plunge' in line: continue
            v = line.split('|', 1)[-1]
            n['H' if 'Max HP' in v else 'D' if 'DEF' in v else 'M' if 'Elemental Mastery' in v else 'A'] += 1
    for t in talents(d)[1:]:
        tx = clean(t['description'])
        if t['type'] == 2:
            for k, r in dict(H=r"Max HP", D=r"\bDEF\b", M=r'Elemental Mastery').items(): n[k] += bool(re.search(r"(?:based on|of|every|each)[^.]{0,60}" + r, tx))
    up = dict(FIGHT_PROP_HP_PERCENT='H', FIGHT_PROP_DEFENSE_PERCENT='D', FIGHT_PROP_ELEMENT_MASTERY='M').get(d['specialProp'])
    if up: n[up] += 2
    skill = {k: v for k, v in n.items() if k != 'A'}
    top = max(skill, key=skill.get)
    return top if skill[top] >= 2 else 'A'

def guess(d, c):
    tal = talents(d); low = lambda ts: ' '.join(clean(t['description']) for t in ts)
    act = [t for t in tal if t['type'] in (0, 1)][1:]
    kit = low(act + [t for t in tal if t['type'] == 2])
    main = low(act)
    lines = ' '.join(x.split('|')[0] for t in act if t.get('promote') for x in t['promote']['1']['description'])
    stat, asc = scaling(d), d['specialProp']
    heal = bool(re.search(r'Regeneration|Healing|Heal\b', lines)) and bool(re.search(r'party member|active character|nearby|allies', main))
    shield = 'Shield' in lines and bool(re.search(r'[Ss]hield', main))
    on = 0
    on += 3 * bool(re.search(r'cannot be overridden|Normal(?:, Charged,)?(?: and Charged| and Plunging)? Attacks?[^.]{0,60}(?:converted|will (?:be|deal))|convert[^.]{0,60}Normal', main))
    on += 2 * bool(re.search(r'(?:Normal|Charged|Plunging) Attack[^.]{0,40}DMG', low([t for t in tal if t['type'] == 2])))
    on += 2 * bool(re.search(r'when(?: \w+)? leaves the field|when \w+ leaves|leaves the field', main))
    on += asc in ('FIGHT_PROP_CRITICAL', 'FIGHT_PROP_CRITICAL_HURT')
    off = 0
    off += 3 * bool(re.search(r'active character|coordinated attack|party members?', main))
    off += 2 * bool(re.search(r'at intervals|intervals|periodic|continuous(?:ly)?|every \d|follow', main))
    off += 2 * (asc in ('FIGHT_PROP_CHARGE_EFFICIENCY', 'FIGHT_PROP_HEAL_ADD'))
    off += 2 * (heal or shield)
    buff = bool(re.search(r'(?:party members?|active character|characters?)[^.]{0,120}(?:ATK|DMG|CRIT|Elemental Mastery|DEF)[^.]{0,60}(?:increase|bonus|gain|\+)|(?:increase|gain|grant)[^.]{0,90}(?:party members?|active character)[^.]{0,60}(?:ATK|DMG|CRIT|Elemental Mastery)|RES[^.]{0,40}(?:decrease|reduce)|(?:decrease|reduce|shred)[^.]{0,60}RES', kit))
    roles = (['H'] if heal else []) + (['P'] if shield else [])
    if on > off: roles = ['D'] + roles
    else: roles = (['B', 'S'] if buff and roles else ['S', 'B'] if buff else ['S'] if not roles else []) + roles
    lead, el, sup = roles[0] == 'D', c['el'], roles[0] != 'D'
    own = dict(Pyro='15006', Hydro='15016', Electro='15005', Cryo='14001', Anemo='15002', Dendro='15026', Geo='15014')[el]
    if lead: sets = (['15038'] if 'ns' in c['flags'] else []) + [own, '15001']
    elif 'ns' in c['flags']: sets = ['15037', '15007']
    elif 'Stellar-Conduct' in c['conv'] or 'Stellar Swirl' in c['conv']: sets = ['15048', '15007']
    elif 'moon' in c['flags']: sets = ['15042', '15032']
    elif el == 'Anemo': sets = ['15002', '15007']
    elif el == 'Dendro': sets = ['15025', '15007']
    elif 'B' in roles or 'H' in roles or 'P' in roles: sets = ['15007', '15017']
    else: sets = ['15032', '15020']
    goblet, circ = [stat, 'X'] if (heal or shield) and sup else ['X', stat], ['+', 'C'] if heal and sup else ['C']
    if stat == 'M' and lead: goblet = ['X', 'M']
    c.update(roles=list(dict.fromkeys(roles)), sets=sets, mains=[[stat, 'E'] if lead else ['E', stat], list(dict.fromkeys(goblet)), circ], er=110 if lead else 160, pals=[])
    c['rot'] = dict(o=90 if lead else 40, s=[] if lead and not off else ['E', 'Q'], m=['E', 'Q', 'A~8'] if 'D' in roles or not (heal or shield) else [], p=[],
                    n='A basic order. Read the Skill text in game, since some characters want a held Skill or a different order.')
    return c

SUBS = dict(A=['FIGHT_PROP_CRITICAL_HURT', 'FIGHT_PROP_CRITICAL', 'FIGHT_PROP_ATTACK_PERCENT'], H=['FIGHT_PROP_HP_PERCENT', 'FIGHT_PROP_CRITICAL_HURT', 'FIGHT_PROP_CRITICAL'],
            D=['FIGHT_PROP_DEFENSE_PERCENT', 'FIGHT_PROP_CRITICAL', 'FIGHT_PROP_CRITICAL_HURT'], M=['FIGHT_PROP_ELEMENT_MASTERY', 'FIGHT_PROP_CRITICAL', 'FIGHT_PROP_CRITICAL_HURT'])
def pick_weapons(c, weapons, chars, fresh):
    """Best: a 5 star released with them, else what similar characters use. Free: what similar characters use."""
    lead, stat = c['roles'][0] == 'D', c['mains'][0][0 if c['roles'][0] == 'D' else 1]
    same = [x for x in chars.values() if x['wt'] == c['wt'] and 'best' in x]
    def common(key):
        n = {}
        for x in same:
            w = weapons.get(x[key]); s = 1 + 2 * ((x['roles'][0] == 'D') == lead) + 2 * (stat in x['mains'][0]) + (x['el'] == c['el'])
            if w and w['sub'] and w['sub'][0] in SUBS[stat] + ([] if lead else ['FIGHT_PROP_CHARGE_EFFICIENCY']): s += 2
            n[x[key]] = n.get(x[key], 0) + s * s
        return max(n, key=n.get)
    new5 = [k for k in fresh if weapons[k]['r'] == 5 and weapons[k]['wt'] == c['wt']]
    c['best'], c['free'] = new5[-1] if new5 else common('best'), common('free')

# ---------- keeping it fresh ----------
class New:
    def __init__(self, root, fetch):
        self.data, self.file, self.fetch = os.path.join(root, 'app', 'data.js'), os.path.join(root, 'cache', 'new.json'), fetch
        self.lock, self.seen, self.have, self.at = threading.Lock(), None, None, 0
    def known(self):
        m = os.path.getmtime(self.data)
        if m != self.seen:
            with open(self.data, encoding='utf8') as f: self.have, self.seen = json.loads(f.read()[len('window.DATA='):-1]), m
        return self.have
    def read(self):
        """What was found so far, minus everything data.js has learned since."""
        have = self.known()
        try:
            with open(self.file, encoding='utf8') as f: d = json.load(f)
        except (OSError, ValueError): d = {}
        names = {c['name'] for c in have['chars'].values()}
        return dict(chars={k: v for k, v in d.get('chars', {}).items() if k not in have['chars'] and v['name'] not in names},
                    weapons={k: v for k, v in d.get('weapons', {}).items() if k not in have['weapons']},
                    sets={k: v for k, v in d.get('sets', {}).items() if k not in have['sets']})
    def get(self, path): return json.loads(self.fetch(path if path.startswith('http') else API + path, 40))
    def look(self):
        have, now = self.known(), self.read()
        size = lambda: sum(len(v) for v in now.values())
        before = size()
        for k, v in self.get('reliquary')['data']['items'].items():
            k = str(k)
            if k not in have['sets'] and k not in now['sets']:
                s = set_row(v)
                if s and s['r'] >= 5: now['sets'][k] = s
        todo = [k for k, v in self.get('avatar')['data']['items'].items() if k not in have['chars'] and k not in now['chars'] and re.fullmatch(r'\d{8}', k)
                and not v['name'].startswith('Manekin') and (v.get('release') or 9e12) < time.time()]
        # Weapons carry no release date, so take new ones only once a new character is out.
        if todo:
            curve = self.get(CURVE)['data']['90']['curveInfos']
            for k, v in self.get('weapon')['data']['items'].items():
                if k in have['weapons'] or k in now['weapons'] or v.get('isWeaponSkin') or v['rank'] < 4: continue
                w = weapon_row(self.get('weapon/' + k)['data'], curve)
                if w: now['weapons'][k] = w
            try: enka = self.get(ENKA)
            except Exception: enka = {}
            weapons = {**have['weapons'], **now['weapons']}
            for k in todo:
                try:
                    d = self.get('avatar/' + k)['data']
                    c = facts(d, d['name'], enka.get(k) or {}); c['hits'] = hits(d); guess(d, c); talent_con(c)
                    pick_weapons(c, weapons, have['chars'], list(now['weapons'])); c['new'] = 1
                    now['chars'][k] = c
                except Exception as e: print('could not add', k, repr(e), flush=True)
        if size() != before:
            os.makedirs(os.path.dirname(self.file), exist_ok=True)
            with open(self.file + '.tmp', 'w', encoding='utf8') as f: json.dump(now, f, ensure_ascii=False)
            os.replace(self.file + '.tmp', self.file)
    def check(self):
        """Look online at most every 6 hours; after a failure, again in 10 minutes."""
        with self.lock:
            if time.time() < self.at: return
            self.at = time.time() + 6 * 3600
            try: self.look()
            except Exception as e: self.at = time.time() + 600; print('new character check failed:', repr(e), flush=True)
