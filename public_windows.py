"""Package the open dashboard, with no reference to any local timetable database at build time."""
import json
from pathlib import Path
import subprocess
import sys
import hashlib
import tempfile

ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / 'docs'
ASSETS = ['app.css','app.js','network-config.js','sim.js','live.js','live-manager.js','yesterday.js','board-loss.js','daily-report.js','trend.js','pf-chart.js','station.js','live-monitor.js','ntes-live.js','delay-trail.js','live-day.js', 'allowances.js','nlt.js', 'allowances.json','exit-distances.json','board-distances.json']

def verify():
    data=json.loads((PUBLIC/'snapshot.json').read_text(encoding='utf8'))
    if (data['meta']['mode']!='open' or not data['legs'] or data.get('facilities')
        or any(l[7]!=1 for l in data['legs'])
        or any(t.get('wtt') is not False or t.get('category_source')!='TrainRadar' for t in data['trains'].values())):
        raise ValueError('Expected an open TrainRadar snapshot')
    for f in ASSETS:
        if (ROOT/f).read_bytes()!=(PUBLIC/f).read_bytes():
            raise ValueError('Mismatched public asset '+f)
    print('Public snapshot',data['meta']['upstream'],len(data['legs']),'legs')

def build():
    verify()
    if sys.platform!='win32':
        raise SystemExit('Use a Windows runner to build an .exe')
    output=ROOT.parent/'public-release'
    with tempfile.TemporaryDirectory() as work:
        command=[sys.executable,'-m','PyInstaller','--noconfirm','--clean','--onefile','--noconsole',
                 '--name','BRCRailRadar','--distpath',str(output),'--workpath',work,'--specpath',work]
        for path in [ROOT/'app.html',PUBLIC/'snapshot.json',*[PUBLIC/f for f in ASSETS]]:
            command.extend(['--add-data',str(path)+';.'])
        subprocess.run([*command,str(ROOT/'desktop.py')],check=True)
    exe=output/'BRCRailRadar.exe'
    digest=hashlib.sha256(exe.read_bytes()).hexdigest()
    (output/'SHA256.txt').write_text(digest+'  '+exe.name+'\n',encoding='ascii')

if __name__=='__main__':
    build()
