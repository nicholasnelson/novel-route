"""A4 poster for library and community noticeboards: the web map and the Android app.

Builds poster.pdf (A4 portrait, no bleed, nothing important within 10 mm of the edge, so it
prints on a home or office printer) and poster.png (a preview) next to this script.

Run: python marketing/poster/build_poster.py  (needs reportlab and Pillow)
Uses Palatino Linotype and Segoe UI on Windows; elsewhere it falls back to Bitstream Charter
(also in the site's font stack) and Carlito.
"""
import io
import shutil
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter
from reportlab.graphics.barcode.qr import QrCodeWidget
from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

HERE = Path(__file__).parent
ROOT = HERE.parent.parent
ASSETS = ROOT / 'apps' / 'mobile' / 'assets'
SHOTS = ROOT / 'apps' / 'site' / 'public' / 'images'

W, H = A4
M = 16 * mm  # page margin

MAP_URL = 'https://novelroute.app/map'
APP_URL = 'https://novelroute.app/app'

# The site's palette (apps/site/public/styles.css).
PAPER = HexColor('#f7f3ea')
PAPER_DEEP = HexColor('#efe8d8')
CARD = HexColor('#fffdf8')
INK = HexColor('#23211c')
INK_SOFT = HexColor('#5d584e')
LINE = HexColor('#e2d9c6')
GREEN = HexColor('#1f8f3a')


def register_fonts() -> None:
    win = Path('C:/Windows/Fonts')
    if (win / 'palab.ttf').exists():
        pdfmetrics.registerFont(TTFont('Serif-Bold', str(win / 'palab.ttf')))
        pdfmetrics.registerFont(TTFont('Serif-Italic', str(win / 'palai.ttf')))
        pdfmetrics.registerFont(TTFont('Sans', str(win / 'segoeui.ttf')))
        pdfmetrics.registerFont(TTFont('Sans-Bold', str(win / 'segoeuib.ttf')))
        return
    t1 = Path('/usr/share/fonts/X11/Type1')
    for name, stem in (('Serif-Bold', 'c0632bt_'), ('Serif-Italic', 'c0649bt_')):
        face = pdfmetrics.EmbeddedType1Face(str(t1 / f'{stem}.afm'), str(t1 / f'{stem}.pfb'))
        pdfmetrics.registerTypeFace(face)
        pdfmetrics.registerFont(pdfmetrics.Font(name, face.name, 'WinAnsiEncoding'))
    crosextra = Path('/usr/share/fonts/truetype/crosextra')
    pdfmetrics.registerFont(TTFont('Sans', str(crosextra / 'Carlito-Regular.ttf')))
    pdfmetrics.registerFont(TTFont('Sans-Bold', str(crosextra / 'Carlito-Bold.ttf')))


def top(y_mm: float) -> float:
    """Distance from the top of the page, in mm, as a reportlab y."""
    return H - y_mm * mm


def shot(path: Path, width_mm: float, height_mm: float, radius_mm: float) -> ImageReader:
    """A screenshot cropped from the top to the given shape, with rounded corners and a soft shadow."""
    scale = 12  # px per mm, about 300 dpi
    w, h, r = round(width_mm * scale), round(height_mm * scale), round(radius_mm * scale)
    pad = 6 * scale
    img = Image.open(path).convert('RGB')
    img = img.resize((w, round(img.height * w / img.width)), Image.LANCZOS).crop((0, 0, w, h))
    mask = Image.new('L', (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, w - 1, h - 1), radius=r, fill=255)
    out = Image.new('RGBA', (w + 2 * pad, h + 2 * pad), (0, 0, 0, 0))
    shadow = Image.new('L', out.size, 0)
    ImageDraw.Draw(shadow).rounded_rectangle((pad, pad + 1.5 * scale, pad + w, pad + h + 1.5 * scale), radius=r, fill=60)
    shadow = shadow.filter(ImageFilter.GaussianBlur(2.5 * scale))
    out.paste(Image.new('RGBA', out.size, (42, 39, 31, 255)), (0, 0), shadow)
    out.paste(img, (pad, pad), mask)
    ImageDraw.Draw(out).rounded_rectangle((pad, pad, pad + w - 1, pad + h - 1), radius=r, outline=(226, 217, 198, 255), width=3)
    buf = io.BytesIO()
    out.save(buf, 'PNG')
    buf.seek(0)
    return ImageReader(buf)


def draw_qr(c: canvas.Canvas, data: str, x: float, y: float, size: float) -> None:
    """QR code as dark modules that slightly overlap, so no hairlines show between them."""
    qr = QrCodeWidget(data, barLevel='M')
    qr.qr.make()
    n = qr.qr.getModuleCount()
    cell = size / n
    c.setFillColor(INK)
    for r in range(n):
        for col in range(n):
            if qr.qr.isDark(r, col):
                c.rect(x + col * cell, y + size - (r + 1) * cell, cell + 0.05, cell + 0.05, stroke=0, fill=1)


def wrap(text: str, font: str, size: float, width: float) -> list[str]:
    lines, line = [], ''
    for word in text.split():
        trial = f'{line} {word}'.strip()
        if pdfmetrics.stringWidth(trial, font, size) <= width:
            line = trial
        else:
            lines.append(line)
            line = word
    return lines + [line] if line else lines


def way_card(c: canvas.Canvas, x: float, y_top_mm: float, w: float, h_mm: float,
             title: str, body: str, note: list[str], address: str, url: str) -> None:
    """One of the two ways in, as on the home page: title, a line or two, a QR code and the address."""
    y = top(y_top_mm + h_mm)
    h = h_mm * mm
    c.setFillColor(CARD)
    c.setStrokeColor(LINE)
    c.setLineWidth(1)
    c.roundRect(x, y, w, h, 5 * mm, stroke=1, fill=1)

    pad = 8 * mm
    tx = x + pad
    inner = w - 2 * pad
    c.setFillColor(INK)
    c.setFont('Serif-Bold', 28)
    c.drawString(tx, y + h - pad - 8 * mm, title)
    c.setFont('Sans', 13)
    c.setFillColor(INK_SOFT)
    for i, line in enumerate(wrap(body, 'Sans', 13, inner)):
        c.drawString(tx, y + h - pad - 16 * mm - i * 5.8 * mm, line)

    qr_size = 32 * mm
    qr_y = y + pad + 10 * mm
    draw_qr(c, url, tx, qr_y, qr_size)
    note_x = tx + qr_size + 5 * mm
    lines = note
    c.setFillColor(GREEN)
    c.setFont('Sans-Bold', 13)
    first = qr_y + qr_size / 2 + (len(lines) - 1) * 2.9 * mm - 1.6 * mm
    for i, line in enumerate(lines):
        c.drawString(note_x, first - i * 5.8 * mm, line)

    c.setFillColor(INK)
    c.setFont('Serif-Bold', 17)
    c.drawString(tx, y + pad, address)


def poster(c: canvas.Canvas) -> None:
    # Paper-coloured top part, inset from the edges so home printers don't clip it.
    band_bottom = 146  # mm from the top
    inset = 8 * mm
    c.setFillColor(PAPER)
    c.roundRect(inset, top(band_bottom), W - 2 * inset, (band_bottom - 8) * mm, 6 * mm, stroke=0, fill=1)

    # Brand: icon and name.
    icon = 17 * mm
    c.drawImage(str(ASSETS / 'adaptive-icon.png'), M - 3.4 * mm, top(16) - icon + 4.5 * mm, icon, icon, mask='auto')
    c.setFillColor(INK)
    c.setFont('Serif-Bold', 20)
    c.drawString(M + 11.5 * mm, top(16) - 9 * mm, 'Novel Route')

    # Headline, as on the website.
    size, lead = 40, 15.5
    c.setFont('Serif-Bold', size)
    c.drawString(M, top(50), 'Street libraries')
    c.drawString(M, top(50 + lead), 'near you.')
    c.setFillColor(GREEN)
    c.drawString(M, top(50 + 2 * lead), 'Find your')
    c.drawString(M, top(50 + 3 * lead), 'next read.')

    c.setFillColor(INK_SOFT)
    c.setFont('Sans', 15)
    c.drawString(M, top(112), 'Little book-swap boxes,')
    c.drawString(M, top(119), 'mapped across Australia.')

    # The four door markers, standing on the band's bottom edge.
    mw, mh = 9 * mm, 12 * mm
    for i, state in enumerate(('never', 'fresh', 'recent', 'old')):
        c.drawImage(str(ASSETS / 'markers' / f'marker-large-{state}@3x.png'),
                    M + i * (mw + 2.5 * mm), top(band_bottom) + 4 * mm, mw, mh, mask='auto')

    # Screenshots: the map in front, a library behind it, off to the right.
    sw, sh, pad = 46, 99, 6  # pad: the shadow's margin baked into each image
    right = W - M
    c.drawImage(shot(SHOTS / 'library.webp', sw, sh, 4), right - (sw + pad) * mm,
                top(22 + sh + pad), (sw + 2 * pad) * mm, (sh + 2 * pad) * mm, mask='auto')
    c.drawImage(shot(SHOTS / 'map.webp', sw, sh, 4), right - (2 * sw - 15 + pad) * mm,
                top(36 + sh + pad), (sw + 2 * pad) * mm, (sh + 2 * pad) * mm, mask='auto')

    # Two ways in, as on the home page.
    c.setFillColor(INK)
    c.setFont('Serif-Bold', 19)
    c.drawString(M, top(166), 'Two ways to use it. Both free.')
    card_w = (W - 2 * M - 6 * mm) / 2
    way_card(c, M, 173, card_w, 90, 'Any phone', 'The nearest libraries, with directions.',
             ['Scan to open', 'the map'], 'novelroute.app/map', MAP_URL)
    way_card(c, M + card_w + 6 * mm, 173, card_w, 90, 'Android app', 'Remembers your visits and plans walks between libraries.',
             ['Testers wanted.', 'Scan to join.'], 'novelroute.app/app', APP_URL)

    # Credit, as on the website.
    c.setFillColor(INK_SOFT)
    c.setFont('Sans', 10.5)
    c.drawCentredString(W / 2, top(276),
                        'Made in Adelaide as a hobby. Library details from Street Library Australia (not affiliated).')


def main() -> None:
    register_fonts()
    pdf = HERE / 'poster.pdf'
    c = canvas.Canvas(str(pdf), pagesize=A4)
    c.setTitle('Novel Route poster (A4)')
    c.setAuthor('Novel Route')
    poster(c)
    c.showPage()
    c.save()
    print('Wrote', pdf)
    if shutil.which('pdftoppm'):  # Poppler, optional: for the preview image
        subprocess.run(['pdftoppm', '-png', '-r', '150', '-singlefile', str(pdf), str(HERE / 'poster')], check=True)
        print('Wrote', HERE / 'poster.png')
    else:
        print('Install Poppler (pdftoppm) for a PNG preview', file=sys.stderr)


if __name__ == '__main__':
    main()
