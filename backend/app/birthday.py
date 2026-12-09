"""Offline birthday artwork, photo placement and fitted personalized text."""
from contextlib import ExitStack
from pathlib import Path
from PIL import Image, ImageDraw, ImageOps
from app.composition import compose
from app.filmstrip import print_jpeg
from app.i18n import artwork_font
from app.new_year_multi import PhotoWindow, _upright, window_mask

TEMPLATES = ("vibrant", "colorful-booth", "colorful-collage", "photo-strip", "neon", "cheerful")
ASSETS = Path(__file__).parent / "assets"
# Coordinates in the supplied source canvases, in capture order.
WINDOWS = {
"vibrant": [((94,428),(463,370),(523,708),(140,767)),((571,377),(944,465),(866,799),(503,745)),((76,833),(449,770),(510,1214),(148,1278)),((539,824),(916,808),(886,1253),(473,1233))],
"colorful-booth": [((134,218),(400,191),(454,590),(175,618)),((538,313),(855,352),(802,735),(492,693)),((115,685),(434,651),(478,1033),(153,1077)),((558,761),(887,806),(834,1201),(493,1163))],
"colorful-collage": [((92,406),(470,362),(514,731),(147,774)),((570,378),(958,434),(895,798),(511,746)),((80,840),(441,802),(489,1190),(117,1231)),((532,820),(932,877),(877,1307),(455,1258))],
"photo-strip": [((120,296),(495,296),(495,718),(120,718)),((530,296),(902,296),(902,718),(530,718)),((120,752),(495,752),(495,1202),(120,1202)),((530,752),(902,752),(902,1202),(530,1202))],
"neon": [((496,122),(960,83),(984,435),(516,463)),((1024,78),(1501,111),(1479,457),(1001,436)),((518,517),(974,486),(986,826),(517,842)),((1038,493),(1501,508),(1478,865),(1008,833))],
"cheerful": [((229,203),(749,203),(749,486),(229,486)),((786,203),(1308,203),(1308,486),(786,486)),((229,520),(749,520),(749,802),(229,802)),((786,520),(1308,520),(1308,802),(786,802))]
}
NAME_BOX = {"vibrant":(340,1290,730,1370), "colorful-booth":(350,1300,680,1390), "colorful-collage":(340,1340,650,1420), "photo-strip":(405,1280,615,1340), "neon":(163,510,370,580), "cheerful":(540,860,1000,940)}

def size(template):
    return (1800,1200) if template in ("neon","cheerful") else (1200,1800)

def render(sources, plan, preview=False):
    if len(sources) != 4:
        raise ValueError("Four photographs required")
    with Image.open(ASSETS / f"birthday-{plan.template}.png") as artwork, ExitStack() as stack:
        canvas = stack.enter_context(Image.new("RGB", artwork.size, "white"))
        for i, corners in enumerate(WINDOWS[plan.template]):
            window = PhotoWindow(i, corners)
            tile_size, to_canvas, to_tile = _upright(corners)
            source = sources[i]
            photo = stack.enter_context(Image.open(source) if isinstance(source,Path) else source.copy())
            upright = stack.enter_context(ImageOps.exif_transpose(photo))
            mask = stack.enter_context(window_mask(window, artwork.size))
            tile = stack.enter_context(compose(upright, tile_size))
            fitted = stack.enter_context(tile.transform(artwork.size, Image.Transform.AFFINE, to_tile, Image.Resampling.BICUBIC))
            canvas.paste(fitted,(0,0),mask)
        # Generated alpha contains slight residual opacity in otherwise clear windows.
        # Threshold at composition time to avoid tinting the photographs.
        with artwork.getchannel("A") as alpha, alpha.point(lambda v: 255 if v >= 200 else 0) as clean_alpha:
            canvas.paste(artwork,(0,0),clean_alpha)
        if plan.template in ("vibrant", "colorful-collage"):
            x,y,r,b = NAME_BOX[plan.template]
            ImageDraw.Draw(canvas).rounded_rectangle((x-12,y-8,r+12,b+8),radius=22,fill="#fff0d9",outline="#eeb84b",width=3)
        if plan.name:
            x,y,r,b = NAME_BOX[plan.template]
            draw = ImageDraw.Draw(canvas)
            font_size = b-y
            while font_size > 8:
                font = artwork_font("tr",font_size)
                box = draw.textbbox((0,0),plan.name,font=font)
                if box[2]-box[0] <= r-x and box[3]-box[1] <= b-y: break
                font_size -= 1
            draw.text(((x+r)/2,(y+b)/2),plan.name,font=font,fill="#fff7e9" if plan.template == "cheerful" else "#163c60",anchor="mm")
        target = size(plan.template)
        if preview: target = tuple(v*2//5 for v in target)
        with canvas.resize(target,Image.Resampling.LANCZOS) as output:
            return print_jpeg(output)

def sample(plan):
    with Image.open(ASSETS / "motion-study-sample.jpg") as photo, ExitStack() as stack:
        w,h=photo.width//3,photo.height//2
        sources=[stack.enter_context(photo.crop(((i%3)*w,(i//3)*h,(i%3+1)*w,(i//3+1)*h))) for i in range(4)]
        return render(sources,plan,True)
