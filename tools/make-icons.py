"""Build PWA SVG icons from an OFL licensed Noto Serif TC font file.

Usage: python tools/make-icons.py C:/path/to/NotoSerifTC-VF.ttf
The font is read for outlines only and is not copied into the application.
"""
import sys
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

ROOT = Path(__file__).resolve().parent.parent
FONT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(r"C:\Windows\Fonts\NotoSerifTC-VF.ttf")
font = instantiateVariableFont(TTFont(FONT), {"wght": 800}, inplace=False)
glyph_name = font.getBestCmap()[ord("聽")]
glyph = font["glyf"][glyph_name]
pen = SVGPathPen(font.getGlyphSet())
glyph.draw(pen, font["glyf"])
glyph_path = pen.getCommands()

for size in (192, 512):
    for maskable in (False, True):
        bubble = "M151 72h210a30 30 0 0 1 30 30v170a30 30 0 0 1-30 30H254l-57 46v-46h-46a30 30 0 0 1-30-30V102a30 30 0 0 1 30-30Z"
        glyph_transform = "translate(133.5 310) scale(.24 -.24)"
        waves = "M103 282q-20 20 0 40M88 268q-31 34 0 68M72 252q-43 49 0 98"
        if maskable:
            bubble = "M167 112h178a26 26 0 0 1 26 26v142a26 26 0 0 1-26 26H255l-43 34v-34h-45a26 26 0 0 1-26-26V138a26 26 0 0 1 26-26Z"
            glyph_transform = "translate(160 295) scale(.19 -.19)"
            waves = "M119 264q-15 16 0 32M107 252q-24 28 0 56M95 240q-34 40 0 80"
        wave_markup = f'<path d="{waves}" fill="none" stroke="#4E9A6F" stroke-width="11" stroke-linecap="round" opacity=".9"/>' if size >= 512 else ""
        name = "icon-maskable" if maskable else "icon"
        svg = f'''<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 512 512">
<rect width="512" height="512" fill="#FCFAF4"/>
<path d="{bubble}" fill="#4E9A6F"/>
<path d="{glyph_path}" transform="{glyph_transform}" fill="#FCFAF4"/>
{wave_markup}
</svg>\n'''
        (ROOT / f"{name}-{size}.svg").write_text(svg, encoding="utf-8")
