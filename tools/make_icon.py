# Genera app/wwwroot/icon.ico (cuadro azul con "x≔"). Se corre una vez: python tools/make_icon.py
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "app" / "wwwroot" / "icon.ico"


def font(size, italic=False):
    names = ["cambriai.ttf" if italic else "cambria.ttc", "georgiai.ttf" if italic else "georgia.ttf", "arial.ttf"]
    for n in names:
        try:
            return ImageFont.truetype(n, size)
        except OSError:
            pass
    return ImageFont.load_default()


def draw(size):
    s = 256
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([8, 8, s - 8, s - 8], radius=46, fill=(31, 95, 174, 255))
    d.rounded_rectangle([8, 8, s - 8, s - 8], radius=46, outline=(20, 70, 135, 255), width=6)
    d.text((44, 52), "x", font=font(150, italic=True), fill=(255, 255, 255, 255))
    d.text((128, 70), "≔", font=font(118), fill=(255, 214, 102, 255))
    d.line([52, 206, 204, 206], fill=(255, 255, 255, 200), width=8)
    return img.resize((size, size), Image.LANCZOS)


big = draw(256)
big.save(OUT, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
big.resize((64, 64), Image.LANCZOS).save(OUT.with_name("icon.png"))
print("ok", OUT)
