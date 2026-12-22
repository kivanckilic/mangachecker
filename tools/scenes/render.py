"""render.py "0 1 2" "w=420&h=840&name=p" [page]  -> one headless browser per scene, in parallel."""
import os, subprocess, sys, tempfile, time
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, 'out')
B = next(p for p in (r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe', r'C:\Program Files\Google\Chrome\Application\chrome.exe') if os.path.exists(p))
scenes = sys.argv[1].split(); q = sys.argv[2]; page = sys.argv[3] if len(sys.argv) > 3 else 'index.html'
t0 = time.time(); run = {}
for s in scenes:
    prof = os.path.join(tempfile.gettempdir(), 'mt-render', s)
    run[s] = subprocess.Popen([B, '--headless=new', '--no-first-run', '--disable-extensions', f'--user-data-dir={prof}', '--use-angle='+os.environ.get('ANGLE','d3d11'), '--ignore-gpu-blocklist', '--disable-gpu-watchdog',
        '--remote-debugging-port=0', f'http://127.0.0.1:5174/{page}?s={s}&{q}'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
left = set(scenes); limit = float(os.environ.get('LIMIT', 75))
while left and time.time() - t0 < limit:
    for s in list(left):
        f = os.path.join(OUT, f'done{s}.txt')
        if os.path.exists(f) and os.path.getmtime(f) > t0:
            print(f'scene {s} at {time.time()-t0:.0f}s:', open(f, encoding='utf8').read()); left.discard(s); run[s].terminate()
    time.sleep(.3)
for s in left: print('scene', s, 'timed out'); run[s].terminate()
