"""Download public game data into raw/ (cached; delete raw/ to refresh)."""
import json, os, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'raw')
API = 'https://gi.yatta.moe/api/v2/en/'
UA = {'User-Agent': 'genshin-team-builder/0.1'}

def get(path, dest):
    if os.path.exists(dest) and os.path.getsize(dest) > 50:
        return
    for attempt in range(4):
        try:
            with urllib.request.urlopen(urllib.request.Request(path if path.startswith('http') else API + path, headers=UA), timeout=40) as r:
                body = r.read()
            json.loads(body)
            with open(dest, 'wb') as f:
                f.write(body)
            time.sleep(0.25)
            return
        except Exception as e:
            err = e
            time.sleep(2 * (attempt + 1))
    print('FAILED', path, err)

def main():
    for d in ('avatar', 'weapon'):
        os.makedirs(os.path.join(RAW, d), exist_ok=True)
    for n in ('avatar', 'weapon', 'reliquary'):
        get(n, os.path.join(RAW, n + '.json'))
    get('https://gi.yatta.moe/api/v2/static/weaponCurve', os.path.join(RAW, 'weaponCurve.json'))
    get('https://raw.githubusercontent.com/EnkaNetwork/API-docs/master/store/gi/avatars.json', os.path.join(RAW, 'enka_store_gi_avatars.json'))
    jobs = []
    for kind in ('avatar', 'weapon'):
        with open(os.path.join(RAW, kind + '.json'), encoding='utf8') as f:
            items = json.load(f)['data']['items']
        for k, v in items.items():
            if v.get('isWeaponSkin') or (kind == 'weapon' and v['rank'] < 3):
                continue
            jobs.append(('%s/%s' % (kind, k), os.path.join(RAW, kind, k + '.json')))
    with ThreadPoolExecutor(3) as ex:
        list(ex.map(lambda j: get(*j), jobs))
    print('done', len(jobs))

if __name__ == '__main__':
    main()
