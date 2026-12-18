"""Generate the application icon (no external assets)."""
import sys
from PIL import Image, ImageDraw, ImageFont

size = 256
img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle([8, 8, 248, 248], radius=48, fill=(15, 33, 48, 255), outline=(95, 224, 200, 255), width=10)
d.line([(40, 180), (110, 120), (150, 140), (216, 70)], fill=(95, 224, 200, 255), width=14, joint="curve")
for x, y in [(40, 180), (110, 120), (150, 140), (216, 70)]:
    d.ellipse([x - 13, y - 13, x + 13, y + 13], fill=(255, 255, 255, 255))
d.rounded_rectangle([120, 150, 236, 214], radius=14, fill=(255, 209, 102, 255))
try:
    font = ImageFont.truetype("segoeuib.ttf", 46)
except OSError:
    font = ImageFont.load_default()
d.text((178, 182), "BRC", fill=(8, 19, 27, 255), font=font, anchor="mm")
img.save(sys.argv[1], sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
