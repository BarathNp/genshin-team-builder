"""Make a clean zip for friends: the app plus a small Python, and nothing personal.
Only the files named here go in, so save.json can never slip through."""
import io, json, os, re, sys, zipfile
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT, TOP, PY = os.path.join(ROOT, 'Genshin Team Builder.zip'), 'Genshin Team Builder/', sys.base_prefix
APP = ['server.py', 'endgame.py', 'newdata.py', 'app/index.html', 'app/app.js', 'app/data.js', 'app/style.css', 'app/icon.ico']
BAT = '''@echo off
title Genshin Team Builder
cd /d "%~dp0"
if not exist "server.py" goto unzip
if not exist "python\\python.exe" goto unzip
"python\\python.exe" server.py || pause
exit /b
:unzip
echo Please unzip the whole folder first: right-click the zip, then Extract All.
echo Then open the new folder and double-click start.bat.
pause
'''
READ = '''GENSHIN TEAM BUILDER

START
1. Right-click the zip and choose Extract All. Don't run it from inside the zip.
2. Open the new folder and double-click start.bat.
   If Windows shows a blue "Windows protected your PC" box, that is because the file
   came from the internet. Click More info, then Run anyway, if you trust who sent it.
3. The builder opens in your browser. Keep the black window open while you use it.
   Close that window to stop.

MAKE IT YOURS
- Type your UID and press Import showcase. In game, turn on "Show Character Details"
  on your profile first. This only brings in the characters on your profile.
- Press "Add all my characters" and tap everyone you own.
- Pick a main for slot 1, then fill the other slots.

GOOD TO KNOW
- It starts empty. Everything you add stays on your PC in save.json, in this folder.
- Needs Windows 10 or 11 (64-bit) and internet for pictures, UID import and the
  current Abyss and Stygian lineups.
- Got a newer zip? Extract it over this folder and choose Replace. Your save is kept.

Data: Project Yatta, Nanoka, Enka.Network. Fan-made, not affiliated with HoYoverse.
'''
DLLS = ['_socket.pyd', '_ssl.pyd', '_hashlib.pyd', '_queue.pyd', '_bz2.pyd', '_lzma.pyd', '_ctypes.pyd', '_uuid.pyd', 'select.pyd', 'unicodedata.pyd',
        'libcrypto-1_1.dll', 'libssl-1_1.dll', 'libffi-7.dll']
SKIP = {'test', 'tests', 'site-packages', 'idlelib', 'tkinter', 'ensurepip', 'lib2to3', 'turtledemo', 'distutils', 'venv', '__pycache__', 'pydoc_data', 'sqlite3', 'msilib', 'unittest'}
crlf = lambda s: s.replace('\n', '\r\n').encode('ascii')
ver = 'python%d%d' % sys.version_info[:2]

lib = io.BytesIO()
with zipfile.ZipFile(lib, 'w', zipfile.ZIP_DEFLATED) as z:
    base = os.path.join(PY, 'Lib')
    for d, dirs, files in os.walk(base):
        dirs[:] = [x for x in dirs if x not in SKIP]
        for f in files:
            if f.endswith('.py'): z.write(os.path.join(d, f), os.path.relpath(os.path.join(d, f), base))

with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED) as z:
    for f in APP: z.write(os.path.join(ROOT, f), TOP + f)
    z.writestr(TOP + 'start.bat', crlf(BAT))
    z.writestr(TOP + 'READ ME FIRST.txt', crlf(READ))
    for f in ['python.exe', 'python3.dll', ver + '.dll', 'vcruntime140.dll', 'vcruntime140_1.dll', 'LICENSE.txt']: z.write(os.path.join(PY, f), TOP + 'python/' + f)
    for f in DLLS: z.write(os.path.join(PY, 'DLLs', f), TOP + 'python/' + f)
    z.writestr(TOP + 'python/%s.zip' % ver, lib.getvalue(), zipfile.ZIP_STORED)
    z.writestr(TOP + 'python/%s._pth' % ver, crlf('%s.zip\n.\n..\n' % ver))  # use only this Python, never one already on the PC

# Safety check: nothing personal inside.
bad = [os.path.basename(os.path.expanduser('~')).lower()]
try:
    with open(os.path.join(ROOT, 'save.json'), encoding='utf8') as f: bad.append(str(json.load(f).get('uid') or ''))
except OSError: pass
with zipfile.ZipFile(OUT) as z:
    for n in z.namelist():
        if n.startswith(TOP + 'python/'): continue
        b = z.read(n).decode('utf8', 'ignore').lower()
        hit = [x for x in bad if len(x) > 3 and x in b]
        if 'save' in os.path.basename(n) or hit: os.remove(OUT) if not z.close() else None; sys.exit('Stopped: personal data in ' + n)
    print(len(z.namelist()), 'files,', round(os.path.getsize(OUT) / 1e6, 1), 'MB'); print('\n'.join(n for n in z.namelist() if '/python/' not in n))
