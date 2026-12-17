"""Evaluate the actual backend crowd renderer on fictional QA fixtures, offline."""
from pathlib import Path
import sys,json
from hashlib import sha256
from PIL import Image
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'backend'))
from app.crowd_renderer import render_image


def run(case,ratio):
    source={'solo':ROOT/'frontend/e2e/fixtures/fictional-customer.jpg',
            'couple':ROOT/'docs/testing/assets/crowd-portrait/couple.jpg',
            'group':ROOT/'docs/testing/assets/crowd-portrait/group.jpg'}[case]
    out=ROOT/'.tools/photo-crowd-backend'/f"{case}-{ratio.replace(':','-')}"
    out.mkdir(parents=True,exist_ok=True)
    with Image.open(source) as image:result,metrics=render_image(image,ratio)
    metrics['renderer_sha256']=sha256((ROOT/'backend/app/crowd_renderer.py').read_bytes()).hexdigest()
    metrics['geometry_sha256']=sha256((ROOT/'backend/app/crowd_geometry.py').read_bytes()).hexdigest()
    result.save(out/'master.jpg',quality=96,subsampling=0,dpi=(300,300))
    result.thumbnail((900,1000));result.save(out/'preview.jpg',quality=95)
    (out/'metrics.json').write_text(json.dumps(metrics,indent=2))
    print(json.dumps({'case':case,'ratio':ratio,**metrics}),flush=True)


if __name__=='__main__':run(sys.argv[1],sys.argv[2])
