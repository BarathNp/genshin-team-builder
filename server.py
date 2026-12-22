"""Local server for the team builder. Python standard library only.
Serves app/, fetches a public showcase by UID from Enka.Network, and caches character art."""
import http.server, json, os, re, socket, sys, threading, time, urllib.error, urllib.request, webbrowser
import endgame, newdata
ROOT = os.path.dirname(os.path.abspath(__file__))
APP, CACHE = os.path.join(ROOT, 'app'), os.path.join(ROOT, 'cache')
PORT = int(os.environ.get('PORT') or 8137)
SAVE = os.environ.get('SAVE_FILE') or os.path.join(ROOT, 'save.json')
UA = {'User-Agent': 'genshin-team-builder/0.1'}
FILES = {'/': ('index.html', 'text/html'), '/style.css': ('style.css', 'text/css'),
         '/app.js': ('app.js', 'text/javascript'), '/data.js': ('data.js', 'text/javascript')}
MSG = {400: 'That UID is not in the right format.', 404: 'No player found with that UID.',
       424: 'Import is down while the game is in maintenance or just updated. Try again later.',
       429: 'Too many imports in a short time. Wait a minute and try again.'}
showcase, lock = {}, threading.Lock()

def fetch(url, timeout=20):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return r.read()

fresh = newdata.New(ROOT, fetch)

class H(http.server.BaseHTTPRequestHandler):
    def send(self, code, body, ctype, cache='no-cache'):
        if isinstance(body, (dict, list)): body = json.dumps(body).encode()
        self.send_response(code)
        self.send_header('Content-Type', ctype + ('' if ctype.startswith('image') else '; charset=utf-8'))
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', cache)
        self.end_headers()
        self.wfile.write(body)

    def local(self):
        # Only answer to local names, so other sites can't reach this through DNS tricks.
        return (self.headers.get('Host') or '').rsplit(':', 1)[0] in ('localhost', '127.0.0.1')

    def do_POST(self):
        # The page's own saves only: same origin, JSON, and a sane size.
        n = int(self.headers.get('Content-Length') or 0)
        if not self.local() or self.path != '/api/save' or self.headers.get('Origin') != 'http://' + self.headers.get('Host') or not 0 < n < 4000000:
            self.close_connection = True
            return self.send(403, {'error': 'Not allowed'}, 'application/json')
        try:
            d = json.loads(self.rfile.read(n))
            if not isinstance(d, dict) or not isinstance(d.get('ts'), (int, float)) or 'sq' not in d: raise ValueError
        except ValueError: return self.send(400, {'error': 'Bad save'}, 'application/json')
        with lock:
            old = self.saved()
            if old.get('ts', 0) > d['ts']: return self.send(409, {'error': 'A newer save exists'}, 'application/json')
            tmp = SAVE + '.tmp'
            with open(tmp, 'w', encoding='utf8') as f: json.dump(d, f)
            os.replace(tmp, SAVE)
        self.send(200, {'ok': True}, 'application/json')

    def saved(self):
        try:
            with open(SAVE, encoding='utf8') as f: return json.load(f)
        except (OSError, ValueError): return {}

    def do_GET(self):
        if not self.local():
            return self.send(403, b'forbidden', 'text/plain')
        path = self.path.split('?')[0]
        if path in FILES:
            name, ctype = FILES[path]
            with open(os.path.join(APP, name), 'rb') as f: return self.send(200, f.read(), ctype)
        m = re.fullmatch(r'/api/uid/(\d{9,10})', path)
        if m: return self.uid(m.group(1))
        m = re.fullmatch(r'/img/(UI_[A-Za-z0-9_]{1,80})\.png', path)
        if m: return self.img(m.group(1))
        if path == '/api/save': return self.send(200, self.saved(), 'application/json')
        if path == '/new.js':
            threading.Thread(target=fresh.check, daemon=True).start()
            return self.send(200, ('for (const [k, v] of Object.entries(%s)) Object.assign(window.DATA[k], v);' % json.dumps(fresh.read())).encode(), 'text/javascript')
        if path == '/api/new':
            fresh.check()
            return self.send(200, {k: v['name'] for k, v in fresh.read()['chars'].items()}, 'application/json')
        if path == '/favicon.ico' and os.path.exists(os.path.join(APP, 'icon.ico')):
            with open(os.path.join(APP, 'icon.ico'), 'rb') as f: return self.send(200, f.read(), 'image/x-icon')
        if path == '/api/endgame': return self.send(200, endgame.load(ROOT, fetch), 'application/json')
        self.send(404, {'error': 'Not found'}, 'application/json')

    def uid(self, uid):
        with lock:
            hit = showcase.get(uid)
            if hit and hit[0] > time.time(): return self.send(200, hit[1], 'application/json')
            try:
                data = json.loads(fetch('https://enka.network/api/uid/%s/' % uid))
            except urllib.error.HTTPError as e:
                return self.send(e.code, {'error': MSG.get(e.code, 'The import service had a problem (%d). Try again later.' % e.code)}, 'application/json')
            except Exception:
                return self.send(502, {'error': "Couldn't reach the import service. Check your connection."}, 'application/json')
            showcase[uid] = (time.time() + max(60, int(data.get('ttl') or 60)), data)
        self.send(200, data, 'application/json')

    def img(self, name):
        p = os.path.join(CACHE, name + '.png')
        if not os.path.exists(p):
            body = None
            for base in (('https://gi.yatta.moe/assets/UI/monster/',) if name.startswith('UI_MonsterIcon') else ('https://enka.network/ui/', 'https://gi.yatta.moe/assets/UI/')):
                try:
                    b = fetch(base + name + '.png')
                    if b[:4] in (b'\x89PNG', b'RIFF'): body = b; break
                except Exception: pass
            if body is None: return self.send(404, b'', 'image/png')
            os.makedirs(CACHE, exist_ok=True)
            tmp = p + '.%d' % threading.get_ident()
            with open(tmp, 'wb') as f: f.write(body)
            os.replace(tmp, p)
        with open(p, 'rb') as f: self.send(200, f.read(), 'image/png', 'max-age=604800')

    def log_message(self, *a): pass

if __name__ == '__main__':
    # Already running? Just open it. (Windows would otherwise let two servers share the port.)
    with socket.socket() as s:
        s.settimeout(1)
        if s.connect_ex(('127.0.0.1', PORT)) == 0:
            if '--no-open' not in sys.argv: webbrowser.open('http://localhost:%d/' % PORT)
            sys.exit(0)
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), H)
    url = 'http://localhost:%d/' % PORT
    print('Team builder running at', url, '- close this window to stop it.', flush=True)
    if '--no-open' not in sys.argv: webbrowser.open(url)
    try: srv.serve_forever()
    except KeyboardInterrupt: pass
