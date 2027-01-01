"""Składa src/ w jeden samodzielny plik index.html. Uruchom: python3 build.py"""
from pathlib import Path
import base64, json
src = Path(__file__).parent / 'src'
read = lambda n: (src / n).read_text(encoding='utf-8')
app = read('app.js').replace('/*LANG*/', read('lang.js')).replace('/*BRUSHES*/', read('brushes.js')).replace('/*LOOK*/', read('look.js')).replace('/*VIEWS*/', read('views.js')).replace('/*PNG*/', read('png.js')).replace('/*START*/', read('start.js')).replace('/*TOUCH*/', read('touch.js'))
uri = lambda n, t: f'data:image/{t};base64,' + base64.b64encode((Path(__file__).parent / 'assets' / n).read_bytes()).decode()
assets = json.dumps({'uvw': uri('UVW_map.jpg', 'jpeg'), 'grid': uri('grid_lines_1.png', 'png')})
html = read('tpl.html').replace('/*CORE*/', read('core.js') + '\n' + read('formats.js')).replace('/*APP*/', app).replace('/*ASSETS*/', assets)
(Path(__file__).parent / 'index.html').write_text(html, encoding='utf-8', newline='\n')
