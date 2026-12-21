#!/usr/bin/env python3
"""Build the standalone Square Force legal pages from the website's public/ folder.

Usage: python3 -I build_pages.py <website public dir> <output dir>

The website (public/privacy.html etc.) stays the single source of the text.
This script copies privacy, terms, support and account-deletion pages, drops
website analytics, makes every path relative (so the pages work under any
sub-path such as a GitHub Pages project site) and points links that only exist
in the old website's app at the Square Force web app, which this repository serves
from index.html. The page list goes to policies.html.
"""
import pathlib
import re
import shutil
import sys

WEBSITE = "index.html"  # the web app, served from the same site
EMAIL = "squareforcechess@gmail.com"
PAGES = {
    "privacy.html": "Privacy",
    "terms.html": "Terms",
    "support.html": "Help",
    "delete-account.html": "Delete account",
}
COPY = [
    "site.css",
    "style.css",
    "theme.js",
    "assets/icon.png",
    "play/studio.css",
]

HEADER = (
    '<header class="sf-header"><a class="sf-brand" href="policies.html">'
    '<img src="assets/icon.png" width="32" height="32" alt="">Square Force</a>'
    '<nav aria-label="Main navigation"><a href="privacy.html">Privacy</a>'
    '<a href="terms.html">Terms</a><a href="support.html">Help</a></nav>'
    '<button type="button" class="theme-toggle" aria-label="Switch color theme" '
    'title="Switch color theme"></button></header>'
)
FOOTER = (
    '<footer class="sf-footer"><span>© Square Force</span><nav aria-label="Footer">'
    + "".join(f'<a href="{href}">{label}</a>' for href, label in PAGES.items())
    + f'<a href="mailto:{EMAIL}">{EMAIL}</a><a href="{WEBSITE}">Web app</a></nav></footer>'
)


def convert(html: str) -> str:
    # No website analytics on these pages.
    html = re.sub(r'<link rel="stylesheet" href="/?analytics\.css[^"]*">', "", html)
    html = re.sub(r'<script defer src="/?analytics\.js[^"]*"></script>', "", html)
    # Shared header and footer for the standalone pages.
    html = re.sub(r"<header class=\"sf-header\">.*?</header>", HEADER, html, count=1, flags=re.S)
    html = re.sub(r"<footer class=\"sf-footer\">.*?</footer>", FOOTER, html, count=1, flags=re.S)
    # The canonical address is set per host; drop the old one.
    html = re.sub(r'<link rel="canonical"[^>]*>', "", html)
    # Web-app-only pages live on the main website.
    html = re.sub(r'href="/?contact\.html"', f'href="mailto:{EMAIL}"', html)
    html = re.sub(r'href="/play/pro\.html"', 'href="index.html#/pro"', html)
    html = re.sub(r'href="/play/account\.html"', 'href="index.html#/settings"', html)
    # Licence notices: the web app's list.
    html = re.sub(r'href="/?(play/(?!studio\.css)[^"]+)"', 'href="app/LICENSES.txt"', html)
    html = re.sub(r'href="/(home)?"', f'href="{WEBSITE}"', html)
    # Everything else becomes relative.
    html = re.sub(r'(href|src)="/(?!/)', r'\1="', html)
    leftover = re.findall(r'(?:href|src)="/(?!/)[^"]*"', html)
    if leftover:
        raise SystemExit(f"absolute paths left: {leftover}")
    return html


INDEX = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Square Force</title><link rel="icon" type="image/png" sizes="256x256" href="assets/icon.png"><link rel="stylesheet" href="style.css"><script src="theme.js"></script><link rel="stylesheet" href="site.css"></head><body>{HEADER}<main class="legal"><h1>Square Force</h1><p>Policies and help for the Square Force chess apps and website.</p><ul>{''.join(f'<li><a href="{href}">{label}</a></li>' for href, label in PAGES.items())}</ul></main>{FOOTER}</body></html>
"""


def main() -> None:
    src, out = map(pathlib.Path, sys.argv[1:3])
    out.mkdir(parents=True, exist_ok=True)
    for rel in COPY:
        target = out / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src / rel, target)
    for name in PAGES:
        (out / name).write_text(convert((src / name).read_text()))
    (out / "policies.html").write_text(INDEX)
    (out / ".nojekyll").write_text("")
    print(f"built {len(PAGES) + 1} pages and {len(COPY)} files in {out}")


if __name__ == "__main__":
    main()
