"""Składa src/ w jeden samodzielny plik index.html. Uruchom: python3 build.py"""
from pathlib import Path
src = Path(__file__).parent / 'src'
read = lambda n: (src / n).read_text(encoding='utf-8')
app = read('app.js').replace('/*BRUSHES*/', read('brushes.js'))
html = read('tpl.html').replace('/*CORE*/', read('core.js')).replace('/*APP*/', app)
(Path(__file__).parent / 'index.html').write_text(html, encoding='utf-8', newline='\n')
