#!/usr/bin/env python3
"""Builds the web app's six piece styles from the iOS app's own artwork (PieceArtwork in ChessPiece.swift).

Usage: tools/build_pieces.py <path to square-force-ios/iOS/SquareForce>

The five drawn styles are vector paths in the app's 100-point square; this script reads those paths
and writes one SVG per piece with the same fills, edges and detail lines. Porcelain is an image
atlas in the app; each piece is cut out and fitted the way the app fits it.
"""
import os
import re
import sys

SOURCE = sys.argv[1] if len(sys.argv) > 1 else '../square-force-ios/iOS/SquareForce'
OUT = os.path.join(os.path.dirname(__file__), '..', 'app', 'pieces')
STYLES = {'classic': 'Classic', 'tournament': 'Tournament', 'club': 'Club', 'modern': 'Modern', 'minimal': 'Minimal'}


def num(v):
    v = round(float(v), 2)
    return str(int(v)) if v == int(v) else str(v)


class P:
    def __init__(self): self.d = []
    def m(self, x, y): self.d.append(f'M{num(x)} {num(y)}')
    def l(self, x, y): self.d.append(f'L{num(x)} {num(y)}')
    def c(self, x1, y1, x2, y2, x, y): self.d.append('C' + ' '.join(num(v) for v in (x1, y1, x2, y2, x, y)))
    def z(self): self.d.append('Z')
    def svg(self, attrs): return f'<path d="{"".join(self.d)}" {attrs}/>' if self.d else ''


class E:
    def __init__(self, x, y, w, h): self.v = (x, y, w, h)
    def svg(self, attrs):
        x, y, w, h = self.v
        return f'<ellipse cx="{num(x + w / 2)}" cy="{num(y + h / 2)}" rx="{num(w / 2)}" ry="{num(h / 2)}" {attrs}/>'


class R:
    def __init__(self, x, y, w, h, r): self.v = (x, y, w, h, r)
    def svg(self, attrs):
        x, y, w, h, r = self.v
        return f'<rect x="{num(x)}" y="{num(y)}" width="{num(w)}" height="{num(h)}" rx="{num(r)}" {attrs}/>'


def ternary(expr):
    match = re.match(r'^(.*?)\s*\?\s*([^:]+):(.+)$', expr.strip())
    if not match:
        return expr
    cond, yes, no = match.groups()
    return f'({yes} if ({cond.replace("||", " or ")}) else {no})'


def translate(swift):
    """The Swift subset these sets use, as Python."""
    rect = r'CGRect\(x:([^,]+),y:([^,]+),width:([^,]+),height:([^)]+)\)'
    s = re.sub(r'Path\(ellipseIn:' + rect + r'\)', lambda m: 'E(' + ','.join(ternary(g) for g in m.groups()) + ')', swift)
    s = re.sub(r'Path\(roundedRect:' + rect + r',cornerRadius:([^)]+)\)', lambda m: 'R(' + ','.join(ternary(g) for g in m.groups()) + ')', s)
    s = s.replace('Path()', 'P()').replace('.closeSubpath()', '.z()')
    s = s.replace('var body=P(),details=P(),extras:[Path]=[]', 'body=P();details=P();extras=[]')
    s = re.sub(r'let inset:CGFloat=(.*)', lambda m: 'inset=' + ternary(m.group(1)), s)
    s = s.replace('var base=', 'base=')
    s = re.sub(r'result\[kind\]=(?:Self|PieceArtwork)\(forms:(.*),details:details\)', r'result[kind]=(\1,details)', s)
    out, indent = [], ''
    for raw in s.split('\n'):
        line = raw.strip()
        if not line or line.startswith('switch kind') or line == '}':
            continue
        case = re.match(r'case "(\w)":', line)
        if case:
            out.append(('if' if not indent else 'elif') + f' kind=="{case.group(1)}":'); indent = '    '; continue
        if line == 'default:':
            out.append('else:'); continue
        if len(raw) - len(raw.lstrip(' ')) <= 8:
            indent = ''
        loop = re.match(r'for (.+?) in (\[.*\])\{(.*)\}$', line)
        cond = re.match(r'if (.+?)\{(.*)\}$', line)
        if loop:
            out.append(f'{indent}for {loop.group(1)} in {loop.group(2)}: {loop.group(3)}')
            continue
        if cond:
            out.append(f'{indent}if {cond.group(1)}: {cond.group(2)}'); continue
        for statement in line.split(';'):
            if statement:
                out.append(indent + statement)
    return '\n'.join(out)


def load_sets():
    src = open(os.path.join(SOURCE, 'ChessPiece.swift'), encoding='utf-8').read()
    sets = {}
    for key in STYLES:
        match = re.search(r'static let ' + key + r':\[String:PieceArtwork\]=\["p","r","n","b","q","k"\]\.reduce\(into:\[:\]\)\s*\{\s*result,kind in\n(.*?)\n    \}\n', src, re.S)
        code = translate(match.group(1))
        result = {}
        for kind in 'prnbqk':
            scope = {'P': P, 'E': E, 'R': R, 'kind': kind, 'result': result}
            exec(code, scope)
        sets[key] = result
    return sets


def svg(forms, details, design, white):
    edge = '#343A42' if white else ('#ADB6BD' if design == 'Classic' else '#D3D7DA')
    width = '2.8' if design == 'Club' else '2.1'
    defs, fill = '', ('#FFFFFF' if white else '#202731')
    if design in ('Classic', 'Tournament'):
        if design == 'Classic':
            stops, (x1, y1, x2, y2) = (['#FFFDF8', '#F3EEE4', '#DCD4C5'] if white else ['#53616D', '#303B46', '#1D252E']), (25, 15, 75, 90)
        else:
            stops, (x1, y1, x2, y2) = (['#FFF9EB', '#D7C6A5', '#FFFFFF', '#C4B391'] if white else ['#141D22', '#65717B', '#26333B', '#111820']), (30, 15, 65, 90)
        offsets = [i / (len(stops) - 1) for i in range(len(stops))]
        defs = (f'<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}">'
                + ''.join(f'<stop offset="{num(o)}" stop-color="{c}"/>' for o, c in zip(offsets, stops)) + '</linearGradient></defs>')
        fill = 'url(#g)'
    attrs = f'fill="{fill}" stroke="{edge}" stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round"'
    body = ''.join(shape.svg(attrs) for shape in forms)
    lines = details.svg(f'fill="none" stroke="{"#646D77" if white else "#BAC2CB"}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"')
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">{defs}{body}{lines}</svg>'


PORCELAIN = [('K', (153, 17, 173, 336), (70, 82)), ('Q', (516, 39, 171, 314), (70, 80)), ('B', (860, 56, 166, 299), (64, 74)),
             ('N', (1167, 70, 182, 284), (70, 74)), ('R', (1512, 103, 171, 252), (70, 68)), ('P', (1863, 127, 148, 228), (56, 60)),
             ('k', (155, 371, 172, 337), (70, 82)), ('q', (516, 393, 171, 315), (70, 80)), ('b', (860, 412, 167, 297), (64, 74)),
             ('n', (1168, 425, 182, 284), (70, 74)), ('r', (1513, 459, 171, 251), (70, 68)), ('p', (1864, 482, 149, 229), (56, 60))]


def porcelain(size=200):
    from PIL import Image
    atlas = Image.open(os.path.join(SOURCE, 'Assets.xcassets', 'PorcelainPieceAtlas.imageset', 'PorcelainPieceAtlas.png')).convert('RGBA')
    os.makedirs(os.path.join(OUT, 'porcelain'), exist_ok=True)
    for piece, (x, y, w, h), (lw, lh) in PORCELAIN:
        crop = atlas.crop((x, y, x + w, y + h))
        scale = min(lw / w, lh / h) * size / 100
        fitted = crop.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS)
        canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
        canvas.paste(fitted, ((size - fitted.width) // 2, (size - fitted.height) // 2), fitted)
        name = ('w' if piece.isupper() else 'b') + piece.lower()
        canvas.save(os.path.join(OUT, 'porcelain', name + '.png'))


if __name__ == '__main__':
    for key, sets in load_sets().items():
        os.makedirs(os.path.join(OUT, key), exist_ok=True)
        for kind, (forms, details) in sets.items():
            for white in (True, False):
                with open(os.path.join(OUT, key, ('w' if white else 'b') + kind + '.svg'), 'w', encoding='utf-8') as handle:
                    handle.write(svg(forms, details, STYLES[key], white))
    porcelain()
    print('pieces written to', os.path.normpath(OUT))
