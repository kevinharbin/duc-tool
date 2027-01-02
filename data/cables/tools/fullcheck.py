# Full PDF check of every vendor row. Needs pdftotext and the vendor PDFs, which are not in the repository.
#   CABLE_SHEETS=<folder that holds sheets/*.pdf> python3 -I data/cables/tools/fullcheck.py [--write YYYY-MM-DD]
# For each row: row_text is on the cited page; every stored diameter, weight, thickness, resistance and temperature
# is printed on that line or sheet. --write records the rows that pass in checks/verified.json, each with a
# fingerprint of its values, so that a row changed later is no longer taken as checked.
# row_text may leave out standards-derived ampacity columns with OMIT; each part is then checked in order.
import json,glob,re,subprocess,functools,sys,os,hashlib
# The mm2 families have a check of their own, metric.py, and keep the marks it gave them.
METRIC=('L7','L8','M7','M8')
DATA=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..')
SHEETS=os.environ['CABLE_SHEETS']
OMIT=' [ampacity columns omitted] '
# Keep this list the same as in tests/cable-verified.test.ts.
PRINT=['source_file','page','revision_date','revision_id','row_text','cores','cond_material','cond_size','cond_od_in','ins_thk_mil','ins_od_in','ins_od_min_in','ins_od_max_in','ins_shield_od_in','shield_type','shield_tape_thk_mil','shield_od_in','armor_od_in','jacket_thk_mil','overall_od_in','rdc_25C_ohm_kft','temp_normal_C','temp_emerg_C']
def fingerprint(r):
    s='|'.join('' if r.get(k) is None else f'{r[k]:.10g}' if isinstance(r[k],(int,float)) else r[k] for k in PRINT)
    return hashlib.sha256(s.encode()).hexdigest()[:16]
@functools.lru_cache(None)
def pdf(fn,pg=None,crop=None):
    a=['pdftotext','-layout']+(['-f',str(pg),'-l',str(pg)] if pg else [])
    if crop: a+=['-x',str(crop[0]),'-y',str(crop[1]),'-W',str(crop[2]),'-H',str(crop[3])]
    out=subprocess.run(a+[os.path.join(SHEETS,fn),'-'],capture_output=True,text=True,check=True).stdout
    return out
flat=lambda t: re.sub(r'\s+',' ',t)
CROP={'sheets/pry_7500A.pdf':(190,60,422,560)}
def nums(s): return [float(x) for x in re.findall(r'(?<![\d/])\d*\.?\d+(?![\d/])',s)]
def has(v,ns): return any(abs(v-x)<1e-9 for x in ns)
def on_page(rt,t):
    pos=0
    for i,s in enumerate(rt.split(OMIT)):
        j=t.find(s,pos)
        if j<0: return False
        if i>0 and len(t[pos:j].split())>6: return False   # the part left out must be short (the ampacity triplet)
        pos=j+len(s)
    return True
def problems(r):
    bad=[]
    fn=r['source_file']; page=flat(pdf(fn,r['page'],CROP.get(fn))); sheet=pdf(fn); whole=flat(sheet)
    if not on_page(r['row_text'],page): return ['row_text not found on page']
    for k in ('revision_date','revision_id'):
        if r.get(k) and r[k].split(' (')[0].lower() not in whole.lower(): bad.append(k)
    ns=nums(r['row_text'].replace(OMIT,' '))
    for k in ('cond_od_in','ins_od_in','ins_od_min_in','ins_od_max_in','ins_shield_od_in','shield_od_in','overall_od_in','armor_od_in','weight_lb_kft','metal_weight_lb_kft'):
        v=r.get(k)
        cs=r.get(k[:-3]+'_source') if k in ('cond_od_in','ins_od_in') else None
        cs=cs or r.get({'overall_od_in':'overall_od_source','shield_od_in':'shield_od_source','metal_weight_lb_kft':'metal_weight_source'}.get(k,''))
        if cs and cs.get('kind')=='calculated' and k not in ('cond_od_in','ins_od_in'):   # replaces a printed value
            u='lb_kft' if k.endswith('lb_kft') else 'in'
            if v!=cs['calculated_value_'+u] or not has(cs['printed_value_'+u],ns): bad.append(k+' (calculated)')
        elif cs and cs.get('kind')=='calculated':   # not printed: must equal conductor OD + 2 x insulation
            if abs(v-round(r['cond_od_in']+2*r['ins_thk_mil']/1000,4))>1e-9: bad.append(k+' (calculated)')
        elif cs:   # corrected: the printed value is on the line and the stored one is the corrected one
            if cs.get('kind') not in ('vendor_correction','engineer_direction') or abs(v-cs['corrected_value_in'])>1e-9 or not has(cs['printed_value_in'],ns): bad.append(k+' (correction)')
        elif v is not None and not has(v,ns): bad.append(k)
    for k in ('ins_thk_mil','jacket_thk_mil','shield_tape_thk_mil'):
        v=r.get(k)
        if not v or has(v,ns) or has(v/1000,[round(x,6) for x in ns]): continue
        text=flat(pdf(fn,r['page'])) if 'catalog' in fn else whole
        near=pdf(fn,r['page']).split('\n') if 'printed once' in (r.get('ins_thk_basis') or '') and k=='ins_thk_mil' else []
        at=next((i for i,l in enumerate(near) if r['catalog_number'] and r['catalog_number'] in l),None)
        # A thickness printed once for a size group stands within two lines of the row.
        if at is not None and any(has(v,nums(l)) for l in near[max(at-2,0):at+3]): continue
        if not (re.search(rf'\b{v:g}\s*(mils?\b|\()',text,re.I) or re.search(rf'(?<!\d)0?\.{int(v):03d}\b',text)): bad.append(k)
    v=r.get('rdc_25C_ohm_kft'); q=r.get('rdc_source') or {}
    if v is not None and q.get('kind')!='engineer_value':
        table=pdf(q['source_file']) if q else sheet
        i=table.lower().find('table 2'); size=re.sub(r' (AWG|kcmil)$','',r['cond_size'])
        lines=[l for l in table[max(i,0):].split('\n') if re.match(r'\s*(?:\d{5,6}\S*\s+|TBA\s+|\S+-\S+\s+)?'+re.escape(size)+r'(?:\s|\(|$)',l)]
        if not any(has(v,nums(l)) for l in lines): bad.append('rdc_25C_ohm_kft')
    for k in ('temp_normal_C','temp_emerg_C'):
        if r.get(k) is not None and not re.search(rf'\b{r[k]}\s*(º|°|˚|o)?\s*C\b',whole): bad.append(k)
    return bad
done={};wrong=[]
for fp in sorted(f for f in glob.glob(DATA+'/[LM]*.json') if os.path.basename(f)[:2] not in METRIC):
    for r in json.load(open(fp))['rows']:
        bad=problems(r)
        if bad: wrong.append((r['id'],bad))
        else: done[r['id']]=fingerprint(r)
print('rows',len(done)+len(wrong),'pass',len(done),'mismatches',len(wrong)); print(*wrong[:40],sep='\n')
if '--write' in sys.argv:
    os.makedirs(DATA+'/checks',exist_ok=True)
    kept=json.load(open(DATA+'/checks/verified.json'))['rows']
    for f in METRIC: done.update({r['id']:kept[r['id']] for r in json.load(open(f'{DATA}/{f}.json'))['rows'] if r['id'] in kept})
    json.dump({'checked':sys.argv[sys.argv.index('--write')+1],'method':'data/cables/tools/fullcheck.py','rows':done},open(DATA+'/checks/verified.json','w'),indent=0)
sys.exit(1 if wrong else 0)
