#!/usr/bin/env python3
"""Builds Mongrel Finance's page for the Terra Apps site (GitHub Pages, contract Link 10).

  python3 build_pages.py <folder with Styles.html and App.html> <output folder>

Writes (into the output folder, laid out like the terra-apps repository):
  mongrel-finance/index.html   Mongrel Finance, talking to config.mongrelFinance (the main web app's /exec address)
  icons/mongrel-180.png        its Home Screen icon

It never writes config.js or the launcher (index.html): Ge keeps config.js on GitHub, and the launcher is built
by Terra Tracker's build_pages.py. Copied from Terra Finance v1.22.0's build_pages.py.
"""
import os, sys, re

src, out = sys.argv[1], sys.argv[2]
styles = open(os.path.join(src, 'Styles.html'), encoding='utf-8').read()
styles = re.sub(r'^\s*<!--.*?-->\s*', '', styles, flags=re.S)          # the version comment line
app = open(os.path.join(src, 'App.html'), encoding='utf-8').read()
m = re.search(r'<script>(.*)</script>\s*$', app, re.S)
assert m, 'App.html must end with one <script> block'
app_js = m.group(1)
assert '</script' not in app_js.lower()
code = open(os.path.join(src, 'Code.gs'), encoding='utf-8').read()
ver = re.search(r"var APP_VERSION = '([^']+)'", code).group(1)


def write(rel, data, mode='w'):
    p = os.path.join(out, rel)
    os.makedirs(os.path.dirname(p) or out, exist_ok=True)
    with open(p, mode, encoding=None if 'b' in mode else 'utf-8') as f:
        f.write(data)


PAGE = r'''<!DOCTYPE html>
<!-- Mongrel Finance v__VER__ on the Terra Apps site. Built from Styles.html + App.html by build_pages.py; don't edit by hand. -->
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Mongrel Finance</title>
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-title" content="Mongrel">
  <meta name="apple-mobile-web-app-status-bar-style" content="black">
  <meta name="theme-color" content="#1b1d1f">
  <meta name="referrer" content="no-referrer">
  <link rel="apple-touch-icon" href="../icons/mongrel-180.png">
__STYLES__
</head>
<body data-version="__VER__">
  <div id="busybar"></div>
  <div id="busynote" class="hidden">Still working…</div>
  <div id="app"><div class="center muted">Loading Mongrel Finance…</div></div>
  <div id="modal-root"></div>
  <div id="toast" class="toast hidden"></div>
  <script src="../config.js"></script>
  <script>
    // The web app's /exec address, from config.js (edit it on GitHub). The page talks to it through doPost (Code.gs).
    window.MF_API_URL = String(((window.TERRA_APPS || {}).mongrelFinance) || '').trim();
    window.MF_LAUNCHER_URL = '../';
  </script>
  <script type="text/plain" id="mf-app">__APP__</script>
  <script>
    (function () {
      if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(window.MF_API_URL)) {
        document.getElementById('app').innerHTML = '<div class="card auth"><a class="apps-back" href="../">\u2039 Apps</a><h1>Mongrel Finance</h1>' +
          '<h3>Not set up yet</h3><p class="muted">Paste Mongrel Finance\u2019s web app address (it ends in /exec) into <b>config.js</b> on GitHub, as <code>mongrelFinance</code>. ' +
          'It can take a few minutes to show here after you save.</p></div>';
        return;
      }
      var s = document.createElement('script');
      s.text = document.getElementById('mf-app').textContent;
      document.body.appendChild(s);
    })();
  </script>
</body>
</html>
'''

page = PAGE.replace('__VER__', ver).replace('__STYLES__', styles)
write('mongrel-finance/index.html', page.replace('__APP__', app_js))   # last, so nothing inside the app is replaced

# ---------- icon (same look as the Tracker's) ----------
from PIL import Image, ImageDraw, ImageFont
size = 180
im = Image.new('RGB', (size, size), (27, 29, 31))
d = ImageDraw.Draw(im)
f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', int(size * 0.5))
letter = 'M'
b = d.textbbox((0, 0), letter, font=f)
d.text(((size - (b[2] - b[0])) / 2 - b[0], (size - (b[3] - b[1])) / 2 - b[1]), letter, fill=(236, 234, 228), font=f)
d.rectangle([0, size - 10, size, size], fill=(42, 75, 168))
os.makedirs(os.path.join(out, 'icons'), exist_ok=True)
im.save(os.path.join(out, 'icons/mongrel-180.png'))
print('built Mongrel Finance', ver, 'into', out)
