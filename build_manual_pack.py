#!/usr/bin/env python3
"""Builds content/manual/pack.json from the English manual PDF (source) and the Uzbek PDF (machine translation).
Usage: python3 scripts/build_manual_pack.py EN.pdf UZ.pdf
One lesson per source page that has text; modules follow the manual's own section headings. Text is plain text only."""
import json, re, subprocess, sys

EN, UZ = sys.argv[1], sys.argv[2]
COURSES = [  # slug, area, first page, last page, title en, title uz
 ("vision-roles", "GENERAL", 7, 14, "Vision, Mission, Roles and Responsibilities", "Vizyon, missiya, rollar va mas'uliyatlar"),
 ("store-operation-standards", "GENERAL", 15, 32, "Store Operation Standards", "Restoran faoliyati standartlari"),
 ("quality-kitchen", "QUALITY", 34, 46, "Quality: Kitchen Operations", "Sifat: oshxona faoliyati"),
 ("quality-recipes", "QUALITY", 47, 57, "Quality: Recipes and Preparation", "Sifat: retseptlar va tayyorlash"),
 ("service", "SERVICE", 59, 84, "Service Management", "Xizmat ko'rsatishni boshqarish"),
 ("food-safety", "CLEANLINESS", 87, 118, "Food Safety Management", "Oziq-ovqat xavfsizligini boshqarish"),
 ("cleanliness-equipment", "CLEANLINESS", 119, 149, "Equipment and Facility Hygiene", "Jihoz va xonalar gigiyenasi"),
 ("profit", "PROFIT", 152, 163, "Profit and Loss Management", "Foyda va zararni boshqarish"),
 ("people", "PEOPLE", 166, 175, "Workforce Management", "Xodimlarni boshqarish"),
 ("promotion", "PROMOTION", 178, 192, "Marketing Management", "Marketingni boshqarish"),
 ("management-tools", "GENERAL", 194, 200, "Store Operations Management Tools", "Boshqaruv vositalari"),
]
BULLET = re.compile(r"^\s*([•\-–·▪■✓※★①②③④⑤⑥⑦⑧⑨⑩]|\d{1,2}[\).])\s+")

def page_lines(pdf, p):
    t = subprocess.run(["pdftotext", "-f", str(p), "-l", str(p), pdf, "-"], capture_output=True, text=True).stdout
    return [re.sub(r"\s+", " ", l).strip() for l in t.splitlines()]

def blocks_of(lines):
    """Group lines to blocks: blank line = paragraph break; consecutive bullet lines = one list."""
    out, para, items = [], [], []
    def flush_para():
        nonlocal para
        if para:
            txt = " ".join(para).strip()
            if txt: out.append({"type": "text", "text": txt[:7900]})
            para = []
    def flush_items():
        nonlocal items
        if items: out.append({"type": "list", "ordered": False, "items": [i[:990] for i in items][:100]}); items = []
    for l in lines:
        if not l or re.fullmatch(r"\d{1,3}", l): flush_para(); flush_items(); continue
        if BULLET.match(l): flush_para(); items.append(BULLET.sub("", l))
        else: flush_items(); para.append(l)
    flush_para(); flush_items()
    return out[:400]

def title_of(lines, blocks, fallback):
    for l in lines[1:6]:
        if 3 <= len(l) <= 90 and not re.fullmatch(r"[\d\W]+", l): return l
    return fallback

pack = {"source": "Store Operation Manual (Mom's Touch, Global Standardization Manual Vol.3)", "courses": []}
for slug, area, a, b, ten, tuz in COURSES:
    modules, cur_key = [], None
    for p in range(a, b + 1):
        en = page_lines(EN, p); uz = page_lines(UZ, p)
        eb, ub = blocks_of(en[1:]), blocks_of(uz[1:])
        words = sum(len((x.get("text") or " ".join(x.get("items", []))).split()) for x in eb)
        if words < 8: continue
        sec = en[0] if en else slug
        if sec != cur_key:
            cur_key = sec; modules.append({"slug": f"m{len(modules)+1}", "title": {"en": sec[:150], "uz": (uz[0] if uz else sec)[:150]}, "lessons": []})
        modules[-1]["lessons"].append({
            "slug": f"p{p}", "page": p,
            "title": {"en": title_of(en, eb, f"Page {p}")[:150], "uz": title_of(uz, ub, f"{p}-bet")[:150]},
            "blocks": {"en": eb, "uz": ub}})
    pack["courses"].append({"slug": slug, "area": area, "sourceRef": f"Store Operation Manual p.{a}-{b}", "title": {"en": ten, "uz": tuz}, "modules": modules})
json.dump(pack, open("content/manual/pack.json", "w"), ensure_ascii=False)
n = sum(len(m["lessons"]) for c in pack["courses"] for m in c["modules"])
print("courses", len(pack["courses"]), "lessons", n)
