"""Photographic, perspective-controlled crowd renderer evaluation (no API calls)."""
from pathlib import Path
import sys
import json
import time
from functools import lru_cache

import cv2
import numpy as np
from PIL import Image, ImageOps

ROOT=Path(__file__).resolve().parents[1]
sys.path[:0]=[str(ROOT/'scripts'),str(ROOT/'backend')]
from crowd_perspective_study import Camera, target, formation


def assets():
    image=Image.open(ROOT/'backend/app/assets/crowd-people/atlas.png').convert('RGBA')
    result=[]
    for row in range(4):
        for col in range(6):
            tile=image.crop((col*256,row*256,(col+1)*256,(row+1)*256))
            a=np.array(tile)
            valid=a[:,:,3]>96
            yy,xx=np.where(valid)
            box=(int(xx.min()),int(yy.min()),int(xx.max()+1),int(yy.max()+1))
            a=np.array(tile.crop(box)).astype(float)/255
            a[:,:,3]=np.clip((a[:,:,3]-.03)/.96,0,1)
            h,w=a.shape[:2]
            y,x=np.mgrid[:h,:w]
            hsv=cv2.cvtColor(a[:,:,:3].astype('float32'),cv2.COLOR_RGB2HSV)
            # Protect heads and shoes. Hands are skin-coloured side regions;
            # leave them untouched while retaining central beige/brown garments.
            skin=(hsv[:,:,0]<52)&(hsv[:,:,0]>0)&(hsv[:,:,1]>.13)&(hsv[:,:,1]<.7)
            hands=skin&((x<w*.22)|(x>w*.78))&(y>h*.35)&(y<h*.76)
            mask=(y>h*.24)&(y<h*.91)&~hands
            garment=a[:,:,3]*mask
            luma=a[:,:,:3]@np.array([.2126,.7152,.0722])
            mean=float(np.sum(luma*garment)/max(garment.sum(),1))
            # Neutral cloth retains folds and photographic shading; a small
            # original chroma component keeps wardrobe variation after fitting.
            texture=np.clip(luma/max(mean,.08),.4,1.65)
            fixed=a[:,:,:3]*a[:,:,3,None]*(1-mask[:,:,None])
            weight=garment*texture
            result.append((fixed.astype('float32'),weight.astype('float32'),a[:,:,3].astype('float32')))
    return result


def build(source,size=(1696,2528),seed=1616):
    with Image.open(source) as original:
        reference,alpha,faces=target(original,size)
    points,colours=formation(reference,alpha,faces,seed,spacing=(4.,6.))
    rng=np.random.default_rng(seed)
    scattered=rng.uniform((40,40),(size[0]-40,size[1]-40),(380,2))
    clearance=cv2.dilate((alpha>.05).astype('uint8'),np.ones((41,41),'uint8'))
    scattered=np.asarray([p for p in scattered if not clearance[int(p[1]),int(p[0])]])
    clothing=np.array([[48,58,67],[155,148,129],[92,107,113],[190,179,156],[116,92,82]])
    colours=np.concatenate((colours,clothing[rng.integers(0,len(clothing),len(scattered))]))
    points=np.concatenate((points,scattered))
    camera=Camera(*size,pixels_per_metre=13.)
    centres=camera.unproject(points)
    feet=centres.copy();feet[:,2]=0
    rng=np.random.default_rng(seed)
    choices=rng.integers(0,24,len(points))
    atlas=assets()
    sprites=[]
    scales=[]
    for i in range(len(points)):
        fixed,weight,a=atlas[choices[i]]
        depth=camera.distance+feet[i,1]*np.cos(np.radians(camera.elevation))
        scale=camera.distance*camera.pixels_per_metre/depth
        height=max(8,round(1.05*scale))
        width=max(3,round(a.shape[1]/a.shape[0]*height))
        fixed=cv2.resize(fixed,(width,height),interpolation=cv2.INTER_AREA)
        weight=cv2.resize(weight,(width,height),interpolation=cv2.INTER_AREA)
        a=cv2.resize(a,(width,height),interpolation=cv2.INTER_AREA)
        anchor=camera.project(feet[i])
        left=round(anchor[0]-width/2);top=round(anchor[1]-height)
        if left<0 or top<0 or left+width>size[0] or top+height>size[1]:
            continue
        sprites.append((i,left,top,fixed,weight,a))
        scales.append(scale)
    order=sorted(sprites,key=lambda entry:feet[entry[0],1],reverse=True)
    return reference,alpha,faces,points,colours,camera,feet,order,np.asarray(scales)


@lru_cache(maxsize=2)
def ground(size):
    base=np.array([222,219,208],dtype='float32')/255
    rng=np.random.default_rng(5530)
    noise=cv2.resize(rng.normal(0,.003,(64,64)).astype('float32'),size,interpolation=cv2.INTER_CUBIC)
    image=np.clip(base+noise[:,:,None]+rng.normal(0,.002,(size[1],size[0],1)).astype('float32'),0,1)
    camera=Camera(*size,pixels_per_metre=13*min(size)/1696)
    for coordinate in range(-250,251,13):
        for points in [[(coordinate,-250,0),(coordinate,250,0)],[(-250,coordinate,0),(250,coordinate,0)]]:
            a,b=camera.project(points).astype(int)
            cv2.line(image,tuple(a),tuple(b),(.851,.839,.796),max(1,round(min(size)/1696)),cv2.LINE_AA)
    return image.astype('float32')


def draw(size,order,palettes,shadow=True,labels=False):
    background=np.array([222,219,208],dtype='float32')/255
    image=ground(size).copy()
    owner=np.full(size[::-1],-1,dtype='int32') if labels else None
    if shadow:
        # Identical short ground shadows; no face-dependent ground shading.
        for i,x,y,_,_,a in order:
            cv2.line(image,(x+a.shape[1]//2,y+a.shape[0]),
                     (x+a.shape[1]//2+4,y+a.shape[0]-2),(.70,.69,.65),1,cv2.LINE_AA)
    for i,x,y,fixed,weight,a in order:
        h,w=a.shape
        image[y:y+h,x:x+w]*=1-a[:,:,None]
        image[y:y+h,x:x+w]+=fixed+weight[:,:,None]*palettes[i]
        if labels:
            owner[y:y+h,x:x+w][a>.45]=i
    return np.clip(image,0,1),owner


def render(case,iterations=10):
    start=time.monotonic()
    folder=ROOT/'.tools/crowd-perspective-study'/case
    meta=json.loads((folder/'metrics.json').read_text())
    size=(meta['camera']['width'],meta['camera']['height'])
    reference,alpha,faces,points,colours,camera,feet,order,scales=build(meta['source'],size)
    background=np.array([222,219,208])/255
    desired=background+(np.asarray(reference)/255-background)*.56
    desired=desired*alpha[:,:,None]+background*(1-alpha[:,:,None])
    # Optimize the rendered colour field, without ever changing positions or
    # covering the pale ground with photographic source pixels.
    palettes=np.clip((colours/255-background*.5)/.5,.015,.95).astype('float32')
    sigma=5.
    blurred_target=cv2.GaussianBlur(desired.astype('float32'),(0,0),sigma)
    history=[]
    best_error=float('inf'); best_palette=palettes.copy()
    for step in range(iterations+1):
        image,_=draw(size,order,palettes)
        blurred=cv2.GaussianBlur(image,(0,0),sigma)
        residual=blurred_target-blurred
        error=float(np.sqrt(np.mean((residual[alpha>.5])**2)))
        history.append(error)
        if error<best_error:
            best_error=error;best_palette=palettes.copy()
        elif step>2:break
        if step==iterations:break
        px=np.clip(points[:,0].astype(int),0,size[0]-1)
        py=np.clip(points[:,1].astype(int),0,size[1]-1)
        palettes=np.clip(palettes+residual[py,px]*1.6*(alpha[py,px]>.5)[:,None],.005,1.)
    palettes=best_palette
    image,owner=draw(size,order,palettes,labels=True)
    visible=np.bincount(owner[owner>=0],minlength=len(points))
    area=np.zeros(len(points))
    for i,_,_,_,_,a in order:area[i]=np.count_nonzero(a>.45)
    visibility=np.divide(visible,area,out=np.zeros_like(area),where=area>0)
    out=ROOT/'.tools/photo-crowd'/case
    out.mkdir(parents=True,exist_ok=True)
    Image.fromarray((image*255).astype('uint8')).save(out/'native.jpg',quality=96,subsampling=0)
    # Render again at 2x using the same world positions and fitted garments.
    large=[]
    atlas=assets()
    choices=np.random.default_rng(1616).integers(0,24,len(points))
    for i,x,y,fixed,weight,a in order:
        # Upsampling the photographic source crop retains true asset detail;
        # do not upscale the tiny working-resolution sprite.
        af,aw,aa=atlas[choices[i]]
        h,w=a.shape
        large.append((i,x*2,y*2,cv2.resize(af,(w*2,h*2),interpolation=cv2.INTER_AREA),
                      cv2.resize(aw,(w*2,h*2),interpolation=cv2.INTER_AREA),
                      cv2.resize(aa,(w*2,h*2),interpolation=cv2.INTER_AREA)))
    full,_=draw((size[0]*2,size[1]*2),large,palettes)
    output=Image.fromarray((full*255).astype('uint8'))
    output.save(out/'master.jpg',quality=96,subsampling=0,dpi=(300,300))
    output.thumbnail((900,1000));output.save(out/'preview.jpg',quality=95)
    diagnostic={'people':len(order),'camera_elevation':55,'all_feet_z':float(abs(feet[:,2]).max()),
                'scale_ratio':float(scales.max()/scales.min()),'fitting_errors':history,
                'visible_people_fraction':float(np.mean(visibility>.6)),
                'median_visible_body_fraction':float(np.median(visibility[area>0])),
                'foreground_coverage':float(np.mean(owner[alpha>.5]>=0)),
                'seconds':time.monotonic()-start,'faces':len(faces)}
    (out/'metrics.json').write_text(json.dumps(diagnostic,indent=2))
    print(json.dumps(diagnostic,indent=2))


if __name__=='__main__':render(sys.argv[1] if len(sys.argv)>1 else 'solo-2-3')
