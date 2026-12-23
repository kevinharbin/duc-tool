# Full PDF check: every vendor row's row_text must appear verbatim (whitespace-normalized) on the cited page,
# and every stored diameter/weight must be one of the row_text numbers. row_text may elide standards-derived
# ampacity columns with OMIT; each segment is then checked on the page in order.
import json,glob,re,subprocess,functools,sys,os
B='/workspace/duc-cable-lib/'
DATA=os.environ.get('CABLE_DATA',B+'data')
OMIT=' [ampacity columns omitted] '
@functools.lru_cache(None)
def page(fn,pg,crop=None):
    a=['pdftotext','-layout','-f',str(pg),'-l',str(pg)]
    if crop: a+=['-x',str(crop[0]),'-y',str(crop[1]),'-W',str(crop[2]),'-H',str(crop[3])]
    return re.sub(r'\s+',' ',subprocess.run(a+[B+fn,'-'],capture_output=True,text=True).stdout)
CROP={'sheets/pry_7500A.pdf':(190,60,422,560),'sheets/pry_7510A.pdf':(0,0,470,792)}
def nums(s): return [float(x) for x in re.findall(r'(?<![\d/])\d*\.?\d+(?![\d/])',s)]
def on_page(rt,t):
    segs=rt.split(OMIT); pos=0
    for i,s in enumerate(segs):
        j=t.find(s,pos)
        if j<0: return False
        if i>0 and len(t[pos:j].split())>6: return False   # elision must be short (the ampacity triplet)
        pos=j+len(s)
    return True
n=0;bad=[];ids=set(json.load(open(sys.argv[1]))) if len(sys.argv)>1 else None;nn=0
for fp in sorted(glob.glob(DATA+'/*.json')):
    for r in json.load(open(fp))['rows']:
        if r['source_kind']!='vendor': continue
        n+=1; nn+= bool(ids and r['id'] in ids)
        t=page(r['source_file'],r['page'],CROP.get(r['source_file']))
        if not on_page(r['row_text'],t): bad.append((r['id'],'row_text not found on page')); continue
        ns=nums(r['row_text'].replace(OMIT,' '))
        for k in ('cond_od_in','ins_od_in','ins_od_min_in','ins_od_max_in','ins_shield_od_in','shield_od_in','overall_od_in','armor_od_in','weight_lb_kft','metal_weight_lb_kft'):
            v=r.get(k)
            cs=r.get(k[:-3]+'_source') if k in ('cond_od_in','ins_od_in') else None   # cond_od_source / ins_od_source
            if cs and cs.get('kind')=='calculated':   # not printed: must equal conductor OD + 2 x insulation
                if abs(v-round(r['cond_od_in']+2*r['ins_thk_mil']/1000,4))>1e-9: bad.append((r['id'],k+' (calculated)'))
                continue
            if cs:   # vendor written correction (or one applied by engineer direction): the printed value must be on the line, the stored value must be the corrected one
                if cs.get('kind') not in ('vendor_correction','engineer_direction') or abs(v-cs['corrected_value_in'])>1e-9 or not any(abs(cs['printed_value_in']-x)<1e-9 for x in ns): bad.append((r['id'],k+' (correction)'))
                continue
            if v is not None and not any(abs(v-x)<1e-9 for x in ns): bad.append((r['id'],k))
        if ids and r['id'] in ids:   # new rows: thicknesses too (mil or inches x1000), unless basis is header/construction text
            for k in ('ins_thk_mil','jacket_thk_mil'):
                v=r.get(k)
                if not v: continue
                if k=='ins_thk_mil' and re.search(r'header|construction text|title|size group',r.get('ins_thk_basis') or ''):
                    g=[re.search(r'group line on page: "(.*?)"',x) for x in r.get('notes',[])]; g=[m.group(1) for m in g if m]
                    if g: ok=g[0] in t and any(abs(v-x)<1e-9 for x in nums(g[0]))
                    else: ok=bool(re.search(rf'\b{int(v)}\s*(mils|MILS|Mils)\b',page(r['source_file'],r['page'])))
                    if not ok: bad.append((r['id'],k+' header'))
                    continue
                if not any(abs(v-x)<1e-9 or abs(v-x*1000)<1e-6 for x in ns): bad.append((r['id'],k))
print('rows',n,'new rows checked',nn,'mismatches',len(bad)); print(bad[:40])
