"""The map on the website's home page: real streets and street libraries, drawn in the site's paper
colours, light and dark.

Run: python marketing/home-map/build_home_map.py  (needs Pillow)
Downloads the streets (OpenStreetMap, through the Overpass API) and the libraries (our own API)
once into data/ next to this script (not in git), then writes
apps/site/public/images/home-map-*.webp.

Drawn here rather than saved from Mapbox, whose terms don't allow its maps as a stored picture on a
website. OpenStreetMap's licence asks for its credit near the map: it's in the home page's footer.

The place is Sydney's Inner West, where libraries are densest. Each library is where it really is;
which ones show open green doors (as visited libraries do in the app) is random.
"""
import json
import math
import random
import urllib.parse
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).parent
ROOT = HERE.parent.parent
DATA = HERE / 'data'
OUT = ROOT / 'apps/site/public/images'
MARKERS = ROOT / 'apps/mobile/assets/markers'

BBOX = (-33.915, 151.12, -33.835, 151.24)  # south, west, north, east: the pictures sit inside it
# Points in each stretch of harbour the pictures show. Its shore is filled out from them, as the
# harbour's outlines are too big to come whole.
HARBOUR = [(-33.8622, 151.1546), (-33.8625, 151.1895), (-33.8705, 151.178)]

LIGHT = dict(land='#f7f3ea', park='#e3e8cd', water='#cbdedd', rail='#d8cfbc',
             minor='#fffdf7', minor_edge='#e3dac4', major='#fff8e6', major_edge='#d6c8a8')
DARK = dict(land='#171a17', park='#1d2a1f', water='#16282b', rail='#2c302c',
            minor='#2b302b', minor_edge='#262b26', major='#3a3f36', major_edge='#3a3f36')

# Road widths in CSS pixels; any other street is a minor one.
MAJOR = {'motorway': 7, 'trunk': 6.5, 'primary': 6, 'secondary': 5, 'tertiary': 4,
         'motorway_link': 3.5, 'trunk_link': 3.5, 'primary_link': 3.5}
MINOR = 2.0


def download(url, body=None):
    request = urllib.request.Request(url, data=body, headers={'User-Agent': 'map-picture-build/1.0'})
    with urllib.request.urlopen(request, timeout=180) as response:
        return json.load(response)


def load():
    """The streets and the libraries, downloaded the first time."""
    DATA.mkdir(exist_ok=True)
    osm, libraries = DATA / 'osm.json', DATA / 'libraries.json'
    south, west, north, east = BBOX
    if not osm.exists():
        box = f'({south},{west},{north},{east})'
        roads = '|'.join([*MAJOR, 'residential', 'unclassified', 'living_street'])
        query = f'''[out:json][timeout:120];(
          way[highway~"^({roads})$"]{box};
          way[leisure~"^(park|golf_course|nature_reserve|garden)$"]{box};
          relation[leisure~"^(park|nature_reserve)$"]{box};
          way[natural=water]{box}; relation[natural=water]{box};
          way[railway=rail][!service]{box};
        );out geom{box};'''
        body = ('data=' + urllib.parse.quote(query)).encode()
        osm.write_text(json.dumps(download('https://overpass-api.de/api/interpreter', body)['elements']))
    if not libraries.exists():
        rows = download('https://api.novelroute.app/v1/snapshot')['libraries']
        # [id, title, latitude, longitude, excerpt, permalink, removed]
        points = [(float(r[2]), float(r[3])) for r in rows if not r[6] and r[2] and r[3]]
        libraries.write_text(json.dumps([p for p in points if south < p[0] < north and west < p[1] < east]))
    return json.loads(osm.read_text()), json.loads(libraries.read_text())


def points(geometry):
    return [(p['lat'], p['lon']) for p in geometry or [] if p]


def rings(members):
    """Joins a relation's outer lines, which come in pieces, into rings."""
    lines = [line for line in (points(m.get('geometry')) for m in members if m.get('role') != 'inner') if len(line) > 1]
    out = []
    while lines:
        ring = lines.pop()
        joined = True
        while joined and ring[0] != ring[-1]:
            joined = False
            for i, line in enumerate(lines):
                if line[0] == ring[-1]:
                    ring = ring + line[1:]
                elif line[-1] == ring[-1]:
                    ring = ring + line[-2::-1]
                elif line[-1] == ring[0]:
                    ring = line[:-1] + ring
                elif line[0] == ring[0]:
                    ring = line[:0:-1] + ring
                else:
                    continue
                lines.pop(i)
                joined = True
                break
        out.append(ring)
    return out


def mercator(lat, lng):
    return math.radians(lng), math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def draw(osm, libraries, colours, centre, size, metres_per_px, marker, scale, keep_clear=None):
    """One picture, `size` in CSS pixels, at `scale` pixels to each (drawn at twice that)."""
    w, h = size
    s = scale * 2
    cx, cy = mercator(*centre)
    per_radian = 6378137 * math.cos(math.radians(centre[0])) / metres_per_px

    def at(point):
        x, y = mercator(*point)
        return ((x - cx) * per_radian + w / 2) * s, (h / 2 - (y - cy) * per_radian) * s

    img = Image.new('RGB', (w * s, h * s), colours['land'])
    d = ImageDraw.Draw(img)

    def fill(shape, colour):
        if len(shape) > 2:
            d.polygon([at(p) for p in shape], fill=colour)

    def tagged(key):
        return [e for e in osm if key in e.get('tags', {})]

    for e in tagged('leisure'):
        fill(points(e.get('geometry')), colours['park'])
        for ring in rings(e.get('members', [])):
            fill(ring, colours['park'])

    # The harbour: its outlines as walls on a mask, flooded from the points above.
    water = [e for e in tagged('natural')]
    f = 2
    mask = Image.new('L', (w * f, h * f), 0)
    walls = ImageDraw.Draw(mask)
    for e in water:
        for member in e.get('members', []):
            line = []
            for p in (member.get('geometry') or []) + [None]:
                if p:
                    x, y = at((p['lat'], p['lon']))
                    line.append((x * f / s, y * f / s))
                else:
                    if len(line) > 1:
                        walls.line(line, fill=128, width=2)
                    line = []
    for point in HARBOUR:
        x, y = (int(v * f / s) for v in at(point))
        if 0 <= x < w * f and 0 <= y < h * f and mask.getpixel((x, y)) == 0:
            ImageDraw.floodfill(mask, (x, y), 255)
    mask = mask.point(lambda v: 255 if v == 255 else 0).filter(ImageFilter.MaxFilter(3))
    mask = mask.resize(img.size, Image.BILINEAR).filter(ImageFilter.GaussianBlur(s * 0.6))
    mask = mask.point(lambda v: max(0, min(255, (v - 96) * 4)))  # smooth shores, sharp edges
    img.paste(Image.new('RGB', img.size, colours['water']), (0, 0), mask)

    for e in water:  # ponds and canals
        fill(points(e.get('geometry')), colours['water'])
        if len(e.get('members', [])) < 9:
            for ring in rings(e.get('members', [])):
                if ring[0] == ring[-1]:
                    fill(ring, colours['water'])

    zoom = max(0.7, min(1.25, 4 / metres_per_px))

    def lines(width_of, colour, extra=0.0):
        for e in osm:
            tags = e.get('tags', {})
            width = width_of(tags)
            line = [at(p) for p in points(e.get('geometry'))]
            if not width or len(line) < 2 or tags.get('tunnel') == 'yes':
                continue
            px = max(1, round((width * zoom + extra) * s))
            d.line(line, fill=colour, width=px, joint='curve')
            for x, y in (line[0], line[-1]):  # round ends, so streets meet cleanly
                d.ellipse((x - px / 2, y - px / 2, x + px / 2, y + px / 2), fill=colour)

    def minor(tags):
        return MINOR if 'highway' in tags and tags['highway'] not in MAJOR else 0

    def major(tags):
        return MAJOR.get(tags.get('highway'), 0) * 0.72

    lines(lambda tags: 1.1 if 'railway' in tags else 0, colours['rail'])
    lines(minor, colours['minor_edge'], 1.1)
    lines(major, colours['major_edge'], 1.2)
    lines(minor, colours['minor'])
    lines(major, colours['major'])
    img = img.resize((w * scale, h * scale), Image.LANCZOS)

    never, fresh = (Image.open(MARKERS / f'marker-large-{kind}@3x.png').convert('RGBA') for kind in ('never', 'fresh'))
    mw, mh = round(marker * scale), round(marker * scale * never.height / never.width)
    never, fresh = never.resize((mw, mh), Image.LANCZOS), fresh.resize((mw, mh), Image.LANCZOS)
    rng = random.Random(7)
    placed = []
    for lat, lng in sorted(libraries, reverse=True):  # north first, so nearer ones stand in front
        x, y = (v / 2 for v in at((lat, lng)))
        if not (-mw < x < img.width + mw and 0 < y < img.height + mh):
            continue
        if any(abs(x - a) < mw * 0.8 and abs(y - b) < mw * 0.8 for a, b in placed):
            continue
        placed.append((x, y))
        icon = fresh if rng.random() < 0.16 else never
        if keep_clear and keep_clear(x / img.width, (y - mh / 2) / img.height):
            continue
        img.paste(icon, (round(x - mw / 2), round(y - mh)), icon)
    return img


def behind_headline(x, y):
    """Where the headline's end lies over the picture on wide screens (fractions of its size)."""
    return x < 0.58 and abs(y - 0.5) < 0.13


if __name__ == '__main__':
    osm, libraries = load()
    for name, colours in (('light', LIGHT), ('dark', DARK)):
        # Computers and tablets, where it runs off the right of the page.
        wide = draw(osm, libraries, colours, (-33.8765, 151.1745), (1600, 1000), 4.2, 28, 2, behind_headline)
        for width in (2400, 1600):
            path = OUT / f'home-map-wide-{name}-{width}.webp'
            wide.resize((width, width * 1000 // 1600), Image.LANCZOS).save(path, quality=72, method=6)
            print('Wrote', path, path.stat().st_size // 1024, 'KB')
        # Phones, where it sits under the buttons.
        path = OUT / f'home-map-tall-{name}.webp'
        draw(osm, libraries, colours, (-33.8738, 151.1828), (430, 640), 5.2, 26, 2).save(path, quality=72, method=6)
        print('Wrote', path, path.stat().st_size // 1024, 'KB')
