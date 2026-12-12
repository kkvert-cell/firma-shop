#!/usr/bin/env python3
"""Generate a staging-only PostgreSQL catalog fixture from PUBLIC Merchant XML.

No production database connection; no secrets or customer/order data.
Output must be applied manually to a separately confirmed Supabase staging DB.
"""
import collections
import datetime as dt
import hashlib
import json
import os
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from decimal import Decimal, InvalidOperation
from urllib.parse import urlparse

URL = "https://firmashop.com.ua/google-shopping.xml"
NS = "{http://base.google.com/ns/1.0}"
OUT = os.environ.get("STAGING_SEED_OUTPUT", "test-results/staging-catalog/02-import-public-catalog.sql")
MARKER = os.environ.get("STAGING_MARKER_OUTPUT", "test-results/staging-catalog/01-confirm-staging.sql")
TRANS = str.maketrans({
    "а":"a","б":"b","в":"v","г":"h","ґ":"g","д":"d","е":"e","є":"ie","ж":"zh","з":"z",
    "и":"y","і":"i","ї":"i","й":"i","к":"k","л":"l","м":"m","н":"n","о":"o","п":"p",
    "р":"r","с":"s","т":"t","у":"u","ф":"f","х":"kh","ц":"ts","ч":"ch","ш":"sh",
    "щ":"shch","ь":"","ю":"iu","я":"ia","ы":"y","э":"e","ъ":"","ё":"io","и":"y",
})
def slug(prefix, name):
    label = re.sub(r"[^a-z0-9]+", "-", name.lower().translate(TRANS)).strip("-")[:48].strip("-")
    tail = hashlib.sha256(name.encode("utf8")).hexdigest()[:8]
    return prefix + "-" + (label or "category") + "-" + tail

def clean(s, mx=1200):
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", s or "").strip()[:mx]

def tag(it, name):
    n = it.find(NS + name) if name.startswith("g:") else it.find(name)
    return n.text.strip() if n is not None and n.text else ""

def g(it, name):
    n=it.find(NS + name)
    return n.text.strip() if n is not None and n.text else ""

def money(s):
    try:
        value = Decimal(s.split()[0].replace(",", "."))
        return float(value) if value > 0 and value < 10000000 else None
    except (InvalidOperation, ValueError, IndexError):
        return None

def quotejson(rows):
    txt=json.dumps(rows,ensure_ascii=False,separators=(",",":"))
    assert "$firma_data$" not in txt
    return "$firma_data$"+txt+"$firma_data$"

# Network/edge resets may truncate a valid HTTP 200 feed. Retry only read-only
# downloads and XML parsing; never import a partial file into staging.
import time
MAX_FEED_BYTES = 35 * 1024 * 1024
root = None
for attempt in range(3):
    try:
        req=urllib.request.Request(URL,headers={
            "User-Agent":"Mozilla/5.0 (compatible; FirmashopStagingPreview/1.0; read-only)",
            "Cache-Control":"no-cache",
        })
        with urllib.request.urlopen(req,timeout=40) as resp:
            if resp.status != 200:
                raise RuntimeError("Public Merchant XML HTTP status: "+str(resp.status))
            raw=resp.read(MAX_FEED_BYTES + 1)
            if len(raw)>MAX_FEED_BYTES:
                raise RuntimeError("Merchant XML too large, refusing")
            if "xml" not in resp.headers.get("Content-Type","").lower() and not raw.lstrip().startswith(b"<?xml"):
                raise RuntimeError("Feed is not XML (perhaps Cloudflare challenge)")
        root=ET.fromstring(raw)
        break
    except (ET.ParseError, OSError) as exc:
        if attempt==2:
            raise RuntimeError("Public Merchant XML remains truncated/unreachable after 3 attempts") from exc
        print("Feed download/parse retry " + str(attempt+1) + "/3: " + type(exc).__name__, file=sys.stderr)
        time.sleep(2 * (attempt + 1))
assert root is not None
all_items=root.findall(".//item")
pool=[]
seen=set()
for it in all_items:
    sku=clean(g(it,"id"),120)
    name=clean(tag(it,"title"),180)
    typ=clean(g(it,"product_type"),350)
    link=tag(it,"link")
    image=g(it,"image_link")
    avail=g(it,"availability")=="in_stock"
    normal=money(g(it,"price"))
    sale=money(g(it,"sale_price"))
    parts=[clean(p,100) for p in re.split(r"\s*>\s*",typ) if p.strip()]
    uri=urlparse(link)
    urlparts=uri.path.split("/")
    product_slug=urlparts[-1] if len(urlparts)>2 and urlparts[-2]=="product" else ""
    if uri.hostname not in ("firmashop.com.ua","www.firmashop.com.ua"): continue
    if not sku or not name or not image.startswith("https://") or len(parts)<2 or not product_slug or not normal: continue
    if not re.fullmatch(r"[a-zA-Z0-9_\-]{4,200}",product_slug): continue
    if any(re.search(r"(?:18\+|для\s+взрослых|для\s+дорослих)",part,re.I) for part in parts): continue
    if sku in seen: continue
    seen.add(sku)
    imgs=[image]+[(x.text or "").strip() for x in it.findall(NS+"additional_image_link")]
    imgs=list(dict.fromkeys(u for u in imgs if u.startswith("https://")))[:5]
    effective_date=g(it,"sale_price_effective_date")
    begin=end=None
    if sale and sale<normal and "/" in effective_date:
        begin,end=effective_date.split("/",1)
        try:
            current=dt.datetime.now(dt.timezone.utc)
            lower=dt.datetime.fromisoformat(begin.replace("Z","+00:00"))
            upper=dt.datetime.fromisoformat(end.replace("Z","+00:00"))
            if not (lower<=current<=upper): begin=end=None
        except ValueError: begin=end=None
    discounted = bool(begin and end)
    # Keep complete public product descriptions in staging; 1500 chars cut words mid-sentence.
    p={
       "sku":sku,"name":name,"slug":product_slug,"description":clean(tag(it,"description"),20000),
       "path":" > ".join(parts),"parts":parts,
       "price":sale if discounted else normal,"oldPrice":normal if discounted else None,
       "saleStartsAt":begin if discounted else None,"saleEndsAt":end if discounted else None,
       "inStock":avail,"brand":clean(g(it,"brand"),90),"images":imgs,
       "currency":"UAH"
    }
    pool.append(p)

if len(pool)<12:
    raise RuntimeError("Only "+str(len(pool))+" eligible public items with nested categories; cannot create useful sample")

by_path=collections.defaultdict(list)
for p in pool: by_path[p["path"]].append(p)
roots=collections.defaultdict(lambda:collections.defaultdict(list))
for path,items in by_path.items():
    roots[items[0]["parts"][0]][path]=items
root_order=sorted(roots,key=lambda k:-sum(len(z) for z in roots[k].values()))
selected=[]
for rname in root_order[:7]:
    leafs=sorted(roots[rname],key=lambda k:-len(roots[rname][k]))[:3]
    for leaf in leafs:
        ls=roots[rname][leaf]
        live=[p for p in ls if p["inStock"]]
        soldout=[p for p in ls if not p["inStock"]]
        selected.extend(live[:5]+soldout[:1])
if len(selected)<12: raise RuntimeError("Not enough selected public items")

# Case where different feed IDs share a slug: keep the first, so the Product.slug unique constraint stays valid.
products=[]
slugs=set()
for p in selected:
    if p["slug"] in slugs: continue
    slugs.add(p["slug"]);products.append(p)
selected=products

catdata={}
for p in selected:
    parts=p["parts"]
    for depth in range(len(parts)):
        path=" > ".join(parts[:depth+1])
        catdata.setdefault(path,{
           "name":parts[depth],"slug":slug("stg",path),
           "path":path,"parentPath":" > ".join(parts[:depth]) if depth else None,
           "depth":depth,"imageUrl":p["images"][0]
        })
cats=sorted(catdata.values(),key=lambda c:(c["depth"],c["path"]))
brands=sorted(set(p["brand"] for p in selected if p["brand"]))
brands=[{"name":b,"slug":slug("stg-brand",b)} for b in brands]
prods=[{k:v for k,v in p.items() if k not in ("parts","brand","images")} | {"brand":p["brand"] or None} for p in selected]
images=[{"sku":p["sku"],"url":url,"sortOrder":i} for p in selected for i,url in enumerate(p["images"])]
filterpairs=[{"sku":p["sku"],"value":p["parts"][1]} for p in selected if len(p["parts"])>=2]
values=[{"value":x} for x in sorted(set(x["value"] for x in filterpairs))]

os.makedirs(os.path.dirname(OUT),exist_ok=True)
with open(MARKER,"w",encoding="utf8") as out:
    out.write("""-- STEP 1: ONLY in Supabase project "firmashop-staging" (NOT FIRMASHOP).
-- Open the project from Supabase dashboard and verify the PROJECT NAME in the top bar.
-- This marker is intentionally not included in the data-import file.
INSERT INTO "SyncState"("key","value")
VALUES ('staging_seed_confirmed','firmashop-staging')
ON CONFLICT ("key") DO UPDATE SET "value"=EXCLUDED."value";
SELECT "key","value" FROM "SyncState" WHERE "key"='staging_seed_confirmed';
""")
with open(OUT,"w",encoding="utf8") as out:
    out.write("-- GENERATED STAGING-ONLY SEED from public "+URL+"\n")
    out.write("-- No customers, accounts, orders, credentials, API keys or private database access.\n")
    out.write("-- SNAPSHOT UTC "+dt.datetime.now(dt.timezone.utc).isoformat()+"; Items "+str(len(selected))+"\n")
    out.write("-- Run ONLY in Supabase 'firmashop-staging', AFTER separate 01-confirm-staging.sql.\n")
    out.write("BEGIN;\n")
    out.write("""DO $guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM "SyncState" WHERE "key"='staging_seed_confirmed' AND "value"='firmashop-staging') THEN
  RAISE EXCEPTION 'Staging marker missing. Refusing to import: run 01-confirm-staging.sql in firmashop-staging ONLY.';
 END IF;
END $guard$;
""")
    for depth in range(max(c["depth"] for c in cats)+1):
        rows=[c for c in cats if c["depth"]==depth]
        out.write("""INSERT INTO "Category" ("name","slug","path","parentId","isActive","source","imageUrl")
SELECT d.name,d.slug,d.path, parent.id, true, 'group', d."imageUrl"
FROM jsonb_to_recordset("""+quotejson(rows)+"""::jsonb)
 AS d(name text,slug text,path text,"parentPath" text,depth int,"imageUrl" text)
LEFT JOIN "Category" parent ON parent.path=d."parentPath"
ON CONFLICT ("path") DO UPDATE SET
 "name"=EXCLUDED."name", "isActive"=true,"imageUrl"=EXCLUDED."imageUrl", "parentId"=EXCLUDED."parentId";
""")
    if brands:
        out.write("""INSERT INTO "Brand" ("name","slug")
SELECT name,slug FROM jsonb_to_recordset("""+quotejson(brands)+"""::jsonb) AS d(name text,slug text)
ON CONFLICT ("name") DO NOTHING;
""")
    out.write("""INSERT INTO "Product" ("sku","name","slug","description","categoryId","brandId","price","oldPrice","currency","isAvailable","stockQty","isHidden","saleStartsAt","saleEndsAt")
SELECT d.sku,d.name,d.slug,d.description,c.id,b.id,d.price,d."oldPrice",d.currency,d."inStock",
 CASE WHEN d."inStock" THEN 9 ELSE 0 END, false,d."saleStartsAt",d."saleEndsAt"
FROM jsonb_to_recordset("""+quotejson(prods)+"""::jsonb)
 AS d(sku text,name text,slug text,description text,path text,brand text,price numeric,"oldPrice" numeric,currency text,"inStock" boolean,"saleStartsAt" timestamptz,"saleEndsAt" timestamptz)
JOIN "Category" c ON c.path=d.path
LEFT JOIN "Brand" b ON b.name=d.brand
ON CONFLICT ("sku") DO UPDATE SET
 "name"=EXCLUDED."name", "slug"=EXCLUDED."slug", "description"=EXCLUDED."description",
 "categoryId"=EXCLUDED."categoryId","brandId"=EXCLUDED."brandId",
 "price"=EXCLUDED."price", "oldPrice"=EXCLUDED."oldPrice","isAvailable"=EXCLUDED."isAvailable",
 "stockQty"=EXCLUDED."stockQty","isHidden"=false, "saleStartsAt"=EXCLUDED."saleStartsAt", "saleEndsAt"=EXCLUDED."saleEndsAt";
""")
    out.write("""DELETE FROM "ProductImage" WHERE "productId" IN
 (SELECT id FROM "Product" WHERE sku IN (SELECT x.sku FROM jsonb_to_recordset("""+quotejson([{"sku":p["sku"]} for p in selected])+"""::jsonb) AS x(sku text)));
""")
    out.write("""INSERT INTO "ProductImage" ("productId","url","sortOrder")
SELECT p.id,d.url,d."sortOrder" FROM jsonb_to_recordset("""+quotejson(images)+"""::jsonb)
 AS d(sku text,url text,"sortOrder" int)
JOIN "Product" p ON p.sku=d.sku;
""")
    # A derived test-only filter based on the real subgroup. It doesn't invent specs.
    out.write("""INSERT INTO "Attribute" ("name","slug","type")
VALUES ('Підгрупа (тестовий фільтр)','stg-subcategory-demo','SELECT')
ON CONFLICT ("slug") DO NOTHING;
""")
    out.write("""INSERT INTO "AttributeValue" ("attributeId","value","sortOrder")
SELECT a.id,d.value,0
FROM jsonb_to_recordset("""+quotejson(values)+"""::jsonb) AS d(value text)
JOIN "Attribute" a ON a.slug='stg-subcategory-demo'
ON CONFLICT ("attributeId","value") DO NOTHING;
""")
    out.write("""INSERT INTO "ProductAttributeValue" ("productId","attributeId","valueId")
SELECT p.id,a.id,v.id FROM jsonb_to_recordset("""+quotejson(filterpairs)+"""::jsonb)
 AS d(sku text,value text)
JOIN "Product" p ON p.sku=d.sku
JOIN "Attribute" a ON a.slug='stg-subcategory-demo'
JOIN "AttributeValue" v ON v."attributeId"=a.id AND v.value=d.value
ON CONFLICT ("productId","attributeId") DO UPDATE SET "valueId"=EXCLUDED."valueId";
""")
    out.write("COMMIT;\n")
    out.write("""-- Verify after import:
SELECT 'categories' AS object, count(*) AS n FROM "Category" WHERE slug LIKE 'stg-%'
UNION ALL SELECT 'products', count(*) FROM "Product" WHERE sku LIKE 'prom-%'
UNION ALL SELECT 'images', count(*) FROM "ProductImage";
""")

stat={
  "feed_items":len(all_items),"eligible_public_items":len(pool),
  "seed_products":len(selected),"seed_categories":len(cats),
  "seed_brands":len(brands),"seed_images":len(images),
  "root_names":[x for x in root_order[:7] if x in {p["parts"][0] for p in selected}],
  "subcategories":len(set(p["path"] for p in selected)),
  "in_stock":sum(1 for p in selected if p["inStock"]),
  "discounts":sum(1 for p in selected if p["oldPrice"] is not None),
  "first_products":[p["name"][:75] for p in selected[:6]],
  "output":OUT,
}
with open(os.path.join(os.path.dirname(OUT),"summary.json"),"w",encoding="utf8") as f:
    json.dump(stat,f,ensure_ascii=False,indent=2)
print("STAGING_PUBLIC_FEED_SEED",json.dumps(stat,ensure_ascii=False))
