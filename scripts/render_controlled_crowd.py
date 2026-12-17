"""Offline instanced 3D human renderer for the perspective study.

Ray-traced clothed ellipsoid figures, a fixed oblique camera and coplanar feet.
Uses the saved layout, never the source photograph as an output underlay.
No provider calls. This experimental renderer is not installed in the live app.
"""
import argparse
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from crowd_perspective_study import Camera, target as make_target, formation


def human(yaw, resolution=48):
    """Orthographic ray tracing of a clothed human made of volumetric parts.

    Return uncoloured material IDs and illumination so wardrobe colours can be
    fitted per instance without tinting heads, trousers or ground.
    """
    elevation = np.radians(55)
    s, c = np.sin(elevation), np.cos(elevation)
    scale = resolution / 1.25
    width, height = resolution, resolution * 2
    x, v = np.meshgrid((np.arange(width)+.5-width/2)/scale,
                       (np.arange(height)+.5-height*.72)/scale)
    direction = np.array([0., c, -s])
    origin = np.stack((x, -v*s-10*c, -v*c+10*s), axis=-1)
    rotation = np.array([[np.cos(yaw), -np.sin(yaw), 0],
                         [np.sin(yaw), np.cos(yaw), 0], [0, 0, 1]])
    # Material: 1 shirt, 2 trousers, 3 skin, 4 hair, 5 footwear.
    parts = [((0,0,1.13),(.245,.145,.33),1), ((0,0,.79),(.19,.135,.15),2),
             ((-.11,0,.43),(.095,.105,.37),2), ((.11,0,.43),(.095,.105,.37),2),
             ((-.11,-.045,.065),(.105,.19,.065),5), ((.11,-.045,.065),(.105,.19,.065),5),
             ((-.285,0,1.13),(.075,.085,.28),1), ((.285,0,1.13),(.075,.085,.28),1),
             ((-.29,0,.85),(.062,.065,.09),3), ((.29,0,.85),(.062,.065,.09),3),
             ((0,0,1.48),(.07,.075,.09),3), ((0,0,1.64),(.105,.105,.14),3),
             ((0,.014,1.71),(.108,.102,.08),4)]
    local_origin = origin @ rotation
    ray = direction @ rotation
    nearest = np.full(x.shape, np.inf)
    materials = np.zeros(x.shape, np.uint8)
    illumination = np.zeros(x.shape)
    sun = np.array([-.4,-.6,1.]); sun /= np.linalg.norm(sun)
    for centre, radii, material in parts:
        relative = (local_origin-np.asarray(centre))/radii
        ray_scaled = ray/np.asarray(radii)
        a = np.dot(ray_scaled,ray_scaled)
        b = np.sum(relative*ray_scaled,axis=-1)
        discriminant = b*b-a*(np.sum(relative*relative,axis=-1)-1)
        distance = (-b-np.sqrt(np.maximum(discriminant,0)))/a
        visible = (discriminant>=0)&(distance>0)&(distance<nearest)
        hit = local_origin+distance[...,None]*ray
        normal = (hit-centre)/(np.asarray(radii)**2)
        normal = normal @ rotation.T
        normal /= np.maximum(np.linalg.norm(normal,axis=-1,keepdims=True),1e-10)
        shade = .45+.55*np.maximum(0,normal @ sun)
        nearest[visible]=distance[visible]
        materials[visible]=material
        illumination[visible]=shade[visible]
    return materials, illumination, scale


def render(folder, output, factor=2):
    metadata = json.loads((folder/'metrics.json').read_text())
    parameters = metadata['camera'].copy()
    parameters['width'] *= factor; parameters['height'] *= factor
    parameters['pixels_per_metre'] *= factor
    camera = Camera(**parameters)
    # The sparse diagnostic guide leaves too much pale ground for a readable
    # final portrait. Re-sample at shoulder-width spacing, keeping body scale.
    with Image.open(metadata['source']) as original:
        target_image, alpha, faces = make_target(original,(metadata['camera']['width'],metadata['camera']['height']))
    points, colours = formation(target_image,alpha,faces,1605,spacing=(5.0,8.0))
    base_camera=Camera(**metadata['camera'])
    feet=base_camera.unproject(points)
    feet[:,2]=0
    if not np.all(feet[:,2]==0):
        raise ValueError('All feet must lie on the same flat ground.')
    target = points*factor
    centres = feet.copy(); centres[:,2]=.95
    error = float(np.max(np.linalg.norm(camera.project(centres)-target,axis=-1)))
    if error>1e-6:
        raise ValueError('Layout and intended camera disagree.')
    atlas=[human(angle) for angle in np.linspace(0,2*np.pi,16,endpoint=False)]
    canvas=Image.new('RGB',(camera.width,camera.height),'#dedbd0')
    draw=ImageDraw.Draw(canvas)
    for x,y,_ in feet:
        ends=camera.project([(x,y,0),(x+.65,y-.42,0)])
        draw.line([tuple(p) for p in ends],fill='#b8b6ac',width=max(1,factor*2))
    rng=np.random.default_rng(1605)
    skins=np.array([[185,137,105],[112,76,55],[222,177,141],[145,100,73]])
    for index in np.argsort(feet[:,1])[::-1]:
        ids, light, atlas_scale=atlas[int(rng.integers(len(atlas))) ]
        # Counteract pale-ground mixing using clothing only. Clipping is an
        # explicit finite-coverage limit, never filled with a portrait underlay.
        cloth=np.clip((colours[index].astype(float)-222*.5)/.5,12,255)
        palette=np.array([[0,0,0],cloth,np.maximum(cloth*.65,12),
                          skins[index%len(skins)],[46,37,31],[35,35,33]])
        rgb=np.clip(palette[ids]*light[...,None],0,255).astype('uint8')
        sprite=Image.fromarray(np.dstack((rgb,(ids>0).astype('uint8')*255)))
        x,y,_=feet[index]
        depth=camera.distance+y*np.cos(np.radians(camera.elevation))
        scale=camera.distance*camera.pixels_per_metre/depth/atlas_scale
        size=(max(1,round(sprite.width*scale)),max(1,round(sprite.height*scale)))
        sprite=sprite.resize(size,Image.Resampling.LANCZOS)
        anchor=camera.project((x,y,0))
        canvas.paste(sprite,(round(anchor[0]-size[0]/2),round(anchor[1]-size[1]*.72)),sprite)
    output.mkdir(parents=True,exist_ok=True)
    canvas.save(output/'controlled.jpg',quality=95,subsampling=0,dpi=(300,300))
    preview=canvas.copy(); preview.thumbnail((900,1000))
    preview.save(output/'preview.jpg',quality=95)
    # Show actual three-dimensional asset detail separately from the tiny figures.
    gallery=Image.new('RGB',(48*8,96*2),'#dedbd0')
    for i,(ids,light,_) in enumerate(atlas):
        palette=np.array([[222,219,208],[60,112,140],[48,51,58],[185,137,105],[46,37,31],[35,35,33]])
        rgb=np.where((ids>0)[...,None],palette[ids]*light[...,None],palette[ids]).astype('uint8')
        gallery.paste(Image.fromarray(rgb),((i%8)*48,(i//8)*96))
    gallery.resize((768,384),Image.Resampling.NEAREST).save(output/'human-atlas.png')
    metrics={'instances':len(feet),'output_size':canvas.size,'camera':parameters,
             'max_projected_centre_error_px':error,'all_feet_coplanar':True,
             'source_pixels_used_as_underlay':False,
             'limitation':'Procedural geometric human assets; visual realism is not yet production quality.'}
    (output/'render.json').write_text(json.dumps(metrics,indent=2))
    print(json.dumps(metrics,indent=2))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('case',choices=['solo-2-3','solo-3-2','couple-2-3','couple-3-2','group-2-3','group-3-2'])
    args=parser.parse_args()
    render(ROOT/'.tools/crowd-perspective-study'/args.case,
           ROOT/'.tools/controlled-crowd'/args.case)
