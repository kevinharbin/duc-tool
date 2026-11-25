import json,glob,re,subprocess,functools
B='/workspace/duc-cable-lib/'
@functools.lru_cache(None)
def page(fn,pg,crop=None):
    a=['pdftotext','-layout','-f',str(pg),'-l',str(pg)]
    if crop: a+=['-x',str(crop[0]),'-y',str(crop[1]),'-W',str(crop[2]),'-H',str(crop[3])]
    return re.sub(r'\s+',' ',subprocess.run(a+[B+fn,'-'],capture_output=True,text=True).stdout)
CROP={'sheets/pry_7500A.pdf':(190,60,422,560),'sheets/pry_7510A.pdf':(0,0,470,792)}
def nums(s): return [float(x) for x in re.findall(r'(?<![\d/])\d*\.?\d+(?![\d/])',s)]
n=0;bad=[]
for fp in sorted(glob.glob(B+'data/*.json')):
    for r in json.load(open(fp))['rows']:
        if r['source_kind']!='vendor': continue
        n+=1
        t=page(r['source_file'],r['page'],CROP.get(r['source_file']))
        if r['row_text'] not in t: bad.append((r['id'],'row_text not found on page')); continue
        ns=nums(r['row_text'])
        for k in ('cond_od_in','ins_od_in','ins_od_min_in','ins_od_max_in','ins_shield_od_in','shield_od_in','overall_od_in','armor_od_in','weight_lb_kft','metal_weight_lb_kft'):
            v=r.get(k)
            if v is not None and not any(abs(v-x)<1e-9 for x in ns): bad.append((r['id'],k))
print(n,len(bad)); print(bad[:20])
