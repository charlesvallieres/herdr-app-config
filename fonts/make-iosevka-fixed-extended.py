"""Extract Iosevka Fixed Extended faces from the installed .ttc files and give them
their own family name ("Iosevka Fixed Extended"), so apps that only pick a font by
family name (Herdr/GPUI) can use the Extended width."""
import os
import sys
from fontTools.ttLib import TTCollection

FAMILY = "Iosevka Fixed Extended"
PS_FAMILY = "IosevkaFixedExtended"
FONTS = os.path.expanduser("~/Library/Fonts")
OUT = sys.argv[1]

# source PostScript name -> (ttc file, style, legacy family, legacy subfamily)
FACES = {
    "Iosevka-Fixed-Medium-Extended": ("Iosevka-Medium.ttc", "Medium", f"{FAMILY} Medium", "Regular"),
    "Iosevka-Fixed-Medium-Extended-Italic": ("Iosevka-Medium.ttc", "Medium Italic", f"{FAMILY} Medium", "Italic"),
    "Iosevka-Fixed-Bold-Extended": ("Iosevka-Bold.ttc", "Bold", FAMILY, "Bold"),
    "Iosevka-Fixed-Bold-Extended-Italic": ("Iosevka-Bold.ttc", "Bold Italic", FAMILY, "Bold Italic"),
}

os.makedirs(OUT, exist_ok=True)
by_file = {}
for ps, (ttc, *_rest) in FACES.items():
    by_file.setdefault(ttc, []).append(ps)

for ttc, wanted in by_file.items():
    coll = TTCollection(os.path.join(FONTS, ttc), lazy=False)
    found = {f["name"].getDebugName(6): f for f in coll.fonts}
    for ps in wanted:
        if ps not in found:
            sys.exit(f"missing face {ps} in {ttc}; have e.g. {sorted(n for n in found if 'Fixed' in n and 'Extended' in n)[:8]}")
        font = found[ps]
        _, style, legacy_family, legacy_sub = FACES[ps]
        new_ps = f"{PS_FAMILY}-{style.replace(' ', '')}"
        name = font["name"]
        for nid in (1, 2, 3, 4, 6, 16, 17, 21, 22):
            name.removeNames(nameID=nid)
        values = {
            1: legacy_family,
            2: legacy_sub,
            3: f"{new_ps};herdr-local",
            4: f"{FAMILY} {style}",
            6: new_ps,
            16: FAMILY,
            17: style,
        }
        for nid, text in values.items():
            name.setName(text, nid, 3, 1, 0x409)
            name.setName(text, nid, 1, 0, 0)
        path = os.path.join(OUT, f"{new_ps}.ttf")
        font.save(path)
        print(path, os.path.getsize(path) // 1024, "KB")
