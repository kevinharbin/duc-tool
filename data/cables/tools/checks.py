import json,random,subprocess,re,glob,csv,io,os
random.seed(20261124)
B='/workspace/duc-cable-lib/'
DATA=os.environ.get('CABLE_DATA',B+'data'); OUTMD=os.environ.get('CHECKS_OUT',B+'CHECKS.md')
NEW=set(json.load(open(os.environ['NEW_IDS']))) if os.environ.get('NEW_IDS') else set()   # ids that must always be checked (e.g. a fill pass)
def pagetext(fn,pg,layout=True):
    a=['pdftotext']+(['-layout'] if layout else [])+['-f',str(pg),'-l',str(pg),B+fn,'-']
    return subprocess.run(a,capture_output=True,text=True).stdout
def nums(s): return [float(x) for x in re.findall(r'(?<![\d/])\d*\.?\d+(?![\d/])',s)]
def has(v,ns): return any(abs(v-x)<1e-9 for x in ns)
out=['# CHECKS.md: spot checks against the PDF text','',
'Method: for 3 randomly chosen vendor rows per family (seed 20261124; M5 has 1 vendor row), the cited PDF page was re-extracted with `pdftotext -layout`, the table line was located by catalog/stock number or size, and every numeric field in the JSON row was looked up on that line (thickness fields converted from inches are compared at inches). Rdc, MV insulation thickness and tape shield values were checked against the Table 2 line and the construction text. Southwire rows are also compared to the vendor\'s own Excel export of the same spec (sheets/sw_SPEC*.csv) for information; the PDF stays authoritative.','',
'Run on 2026-11-25 (America/Chicago). Every fill row added on 2026-11-25 is checked in addition to the random sample.','']
def calculated(r): return (r.get('ins_od_source') or {}).get('kind')=='calculated'   # cond OD + 2 x insulation, not printed on the sheet
def metrics(r):
    c,i,j=r.get('cond_od_in'),(r.get('ins_thk_mil') or 0)/1000,(r.get('jacket_thk_mil') or 0)/1000
    if r['cores']!=1 or c is None or not r.get('ins_thk_mil'): return {}
    m={}
    if r.get('ins_od_in') and not calculated(r):
        m['ins OD - (cond + 2 x insulation)']=round(r['ins_od_in']-(c+2*i),3)+0.0
        if not r.get('ins_shield_od_in') and not j: m['OD - ins OD']=round(r['overall_od_in']-r['ins_od_in'],3)+0.0
    else: m['OD - (cond + 2 x insulation + 2 x jacket)']=round(r['overall_od_in']-(c+2*i+2*j),3)+0.0
    return m
PATTERN={}
for fp in glob.glob(DATA+'/*.json'):
    for r in json.load(open(fp))['rows']:
        if r['source_kind']!='vendor' or r.get('cond_od_source') or (r.get('ins_od_source') and not calculated(r)) or r.get('flags'): continue
        for name,val in metrics(r).items():
            val=val+0.0; lo,hi=PATTERN.get((r['spec_number'],name),(val,val)); PATTERN[(r['spec_number'],name)]=(min(lo,val),max(hi,val))
tot=0;fails=0
for fp in sorted(glob.glob(DATA+'/*.json')):
    d=json.load(open(fp)); fam=d['family']
    vend=[r for r in d['rows'] if r['source_kind']=='vendor']
    pick=random.sample(vend,min(3,len(vend)))
    pick+=[r for r in vend if r.get('rdc_source') and r not in pick]  # always check rows whose Rdc is not from their own sheet
    pick+=[r for r in vend if (any(r.get(s) and r[s].get('kind')!='calculated' for s in ('cond_od_source','ins_od_source')) or r.get('flags')) and r not in pick]  # always check corrected or flagged rows
    pick+=[r for r in vend if r['id'] in NEW and r not in pick]  # always check every fill row added on 2026-11-25
    out.append(f'## {fam}: {d["title"]}'); out.append('')
    for r in pick:
        tot+=1
        txt=pagetext(r['source_file'],r['page'])
        key=r['catalog_number'] or r['row_text'].split()[0]
        cand=[l for l in txt.split('\n') if key in l and r['row_text'].split()[0] in l]
        # choose line with best numeric overlap
        fields={}
        for k in ('cond_od_in','ins_od_in','ins_od_min_in','ins_od_max_in','ins_shield_od_in','shield_od_in','overall_od_in','armor_od_in','weight_lb_kft','metal_weight_lb_kft'):
            if r.get(k) is not None: fields[k]=r[k]
        if calculated(r): fields.pop('ins_od_in',None)  # not printed on the sheet
        for kk in ('cond_od_in','ins_od_in'):
            if r.get(kk[:-3]+'_source') and kk in fields: fields.pop(kk); fields[kk+'(as printed)']=r[kk[:-3]+'_source']['printed_value_in']
        for k in ('ins_thk_mil','jacket_thk_mil'):
            v=r.get(k)
            if v:
                if 'converted from inches' in (r.get('ins_thk_basis') or '') and k=='ins_thk_mil' or (k=='jacket_thk_mil' and any('converted from inches' in n for n in r['notes'])) or (k=='jacket_thk_mil' and r['vendor'] and r['vendor'].startswith(('Prysmian','Encore')) and r['spec_number']!='SPEC 10400'):
                    fields[k+'(as in)']=round(v/1000,3)
                elif k=='ins_thk_mil' and re.search(r'construction text|sheet title|title / table header|section header|size group',r.get('ins_thk_basis') or ''):
                    pass
                else: fields[k]=v
        best=None
        for l in cand or txt.split('\n'):
            ns=nums(l.replace('◊',' ').replace('*',' '))
            ok=[k for k,v in fields.items() if has(v,ns)]
            if best is None or len(ok)>len(best[1]): best=(l,ok)
        line,ok=best; bad=[k for k in fields if k not in ok]
        res='PASS' if not bad else 'FAIL'
        extra=[]
        # ground / cn tokens
        if r.get('ground_size'):
            g=r['ground_size'].split()[0]
            gm=re.search(r'(\d)\s*[xX-]\s*#?'+re.escape(g)+r'\b',line) or re.search(re.escape(g)+r'\b',line)
            extra.append(f"ground {r.get('ground_count')}x{g}: {'found' if gm else 'NOT FOUND'}")
            if not gm: res='FAIL'
        if r.get('cn_wire_count'):
            ok2=re.search(rf"{r['cn_wire_count']}\s*x\s*{r['cn_wire_awg']}",line); extra.append(f"CN {r['cn_wire_count']}x{r['cn_wire_awg']}: {'found' if ok2 else 'NOT FOUND'}")
            if not ok2: res='FAIL'
        full=' '.join(pagetext(r['source_file'],p) for p in range(1,6)) if r['source_file'].endswith('.pdf') and 'catalog' not in r['source_file'] else txt
        if r.get('ins_thk_mil') and 'size group' in (r.get('ins_thk_basis') or ''):
            g=[m.group(1) for m in (re.search(r'group line on page: "(.*?)"',x) for x in r.get('notes',[])) if m]
            okg=bool(g) and g[0] in re.sub(r'\s+',' ',txt) and has(r['ins_thk_mil'],nums(g[0]))
            extra.append(f"insulation {r['ins_thk_mil']} mil on the size-group line `{g[0] if g else ''}`: {'found' if okg else 'NOT FOUND'}")
            if not okg: res='FAIL'
        elif r.get('ins_thk_mil') and re.search(r'construction text|title|section header',r.get('ins_thk_basis') or ''):
            m=re.search(rf"{int(r['ins_thk_mil'])}\s*[Mm][Ii][Ll]",full); extra.append(f"insulation {r['ins_thk_mil']} mil in text: {'found' if m else 'NOT FOUND'}")
            if not m: res='FAIL'
        if r.get('shield_tape_thk_mil'):
            m=re.search(rf"{r['shield_tape_thk_mil']}[\s-]*mil\s+(bare\s+)?copper\s+tape",full); extra.append(f"tape {r['shield_tape_thk_mil']} mil: {'found' if m else 'NOT FOUND'}")
            if not m: res='FAIL'
        if r.get('rdc_25C_ohm_kft') is not None and (r.get('rdc_source') or {}).get('kind')=='engineer_value':
            rs=r['rdc_source']; exp=round(rs['value_75C_ohm_kft']/((228.1+75)/(228.1+25)),4); ok3=abs(exp-r['rdc_25C_ohm_kft'])<1e-9 and rs.get('vendor_data') is False
            extra.append(f"Rdc25 {r['rdc_25C_ohm_kft']} ohm/kft is an engineer value (not vendor data): {rs['value_75C_ohm_kft']} at 75 C / 1.19755 = {exp}: {'ok' if ok3 else 'MISMATCH'}")
            if not ok3: res='FAIL'
        elif r.get('rdc_25C_ohm_kft') is not None:
            rs=r.get('rdc_source'); fullr=pagetext(rs['source_file'],rs['page']) if rs else full
            t2=fullr[fullr.find('Table 2'):] if 'Table 2' in fullr else fullr
            sz=r['cond_size'].split()[0]
            ls=[l for l in t2.split('\n') if re.search(rf'(^|\s){re.escape(sz)}(\s)',l) and has(r['rdc_25C_ohm_kft'],nums(l))]
            extra.append(f"Rdc25 {r['rdc_25C_ohm_kft']} ohm/kft in Table 2 line for {sz}"+(f" (cross-sheet: {rs['source_file']} p{rs['page']})" if rs else '')+f": {'found' if ls else 'NOT FOUND'}")
            if not ls: res='FAIL'
        srcs=[(kk,r[kk[:-3]+'_source']) for kk in ('cond_od_in','ins_od_in') if r.get(kk[:-3]+'_source') and r[kk[:-3]+'_source'].get('kind')!='calculated']
        if srcs:
            okk=all(abs(cs['corrected_value_in']-r[kk])<1e-9 and cs.get('kind') in ('vendor_correction','engineer_direction') for kk,cs in srcs)
            for kk,cs in srcs:
                what='a vendor written correction' if cs['kind']=='vendor_correction' else 'applied by engineer direction (not vendor data for this sheet)'
                extra.append(f"{kk} {r[kk]} is {what} of printed {cs['printed_value_in']} ({cs['source']})")
            for name,val in metrics(r).items():   # the corrected row must follow the pattern of the other sizes on its sheet
                lo,hi=PATTERN.get((r['spec_number'],name),(None,None))
                ok5=lo is not None and lo-1e-9<=val<=hi+1e-9; okk=okk and ok5
                extra.append(f"{name} = {val:+.3f} in; other sizes on this sheet {lo if lo is None else f'{lo:+.3f}'} to {hi if hi is None else f'{hi:+.3f}'}: {'ok' if ok5 else 'OUT OF PATTERN'}")
            if not okk: res='FAIL'
        if r.get('flags'): extra.append('flags: '+', '.join(r['flags'])+' (value kept as printed)')
        if res=='FAIL': fails+=1
        out.append(f"- **{res}** `{r['id']}` ({r['vendor']} {r['spec_number'] or ''}, {r['source_file']} p{r['page']}, rev {r['revision_date']})")
        nl=re.sub(r'\s+',' ',line.strip()); segs=r['row_text'].split(' [ampacity columns omitted] ')
        shown=r['row_text'] if all(sg in nl for sg in segs) else nl   # print only the stored part of the line (no ampacity columns)
        out.append(f"  - PDF line ({'stored row_text, found on this line' if shown!=nl or shown==r['row_text'] else 'as extracted'}): `{shown}`")
        out.append(f"  - fields checked on line: {', '.join(f'{k}={v}' for k,v in fields.items())}" + (f"; missing: {', '.join(bad)}" if bad else ''))
        if extra: out.append('  - '+'; '.join(extra))
        if r['id'] in NEW: out.append('  - fill row added 2026-11-25 (all fill rows are checked)')
        if r['vendor']=='Southwire' and r['source_file'].endswith('.pdf'):
            sp=r['spec_number'].split()[1]
            HM={'cond_od_in':'Diameter Over Conductor','ins_od_in':'Diameter Over Insulation','ins_shield_od_in':'Diameter Over Insulation Shield','overall_od_in':'Approx. OD','weight_lb_kft':'Approx. Weight','jacket_thk_mil':'Jacket Thickness','ins_thk_mil':'Insul','armor_od_in':'Diameter Over Armor'}
            raw=open(B+f'sheets/sw_SPEC{sp}.csv',encoding='utf-8',errors='replace').read()
            allr=list(csv.reader(io.StringIO(raw))); hdr=next((x for x in allr if x and x[0]=='Stock Number'),None)
            rowsc=[x for x in allr if len(x)>3 and ((r['catalog_number'] and x[0]==r['catalog_number']) or (not r['catalog_number'] and x[1].strip("'")==r['cond_size'].split()[0]))]
            if rowsc and hdr:
                cr=dict(zip(hdr,rowsc[0])); cmp=[];diff=[]
                for k,h in HM.items():
                    if r.get(k) is None: continue
                    col=next((c for c in hdr if c.startswith(h) and (h!='Diameter Over Insulation' or c=='Diameter Over Insulation')),None)
                    if not col or not cr.get(col,'').strip(): continue
                    try: cv=float(cr[col])
                    except: continue
                    cmp.append(k)
                    pv=r[k[:-3]+'_source']['printed_value_in'] if k in ('cond_od_in','ins_od_in') and r.get(k[:-3]+'_source') and not (k=='ins_od_in' and calculated(r)) else r[k]   # compare as printed
                    if abs(cv-pv)>1e-9: diff.append(f'{k}: PDF {pv} vs export {cr[col]}')
                out.append(f"  - vendor Excel export cross-check ({len(cmp)} shared fields, first matching export row): "+('all agree' if not diff else 'DIFFERS: '+'; '.join(diff)+' (PDF value kept)'))
    out.append('')
out.insert(6,f'**Result: {tot-fails}/{tot} rows pass.**'); out.insert(7,'')
open(OUTMD,'w').write('\n'.join(out)+'\n')
print(tot,fails)
