# Builds the metric families L7, L8, M7 and M8 from four Prysmian catalogs, checks every row
# on a second reading of the page (words by position, not the text layout), and records the
# passed rows in checks/verified.json. The catalogs are not in the repository.
#   CABLE_SHEETS=<folder that has sheets/> python3 metric.py <date>
import json,re,subprocess,os,sys,hashlib,html
HERE=os.path.dirname(os.path.abspath(__file__)); DATA=os.path.join(HERE,'..'); SHEETS=os.environ['CABLE_SHEETS']
BASE='https://asean.prysmian.com/sites/asean.prysmian.com/files/media/documents/'
MV=('sheets/pry_asean_mv_2024.pdf',BASE+'241218%20-%20Prysmian%20MV%20Cable%202024_1.pdf','2024','Prysmian MV cable catalog')
LV=('sheets/pry_asean_lv_cu_2024.pdf',BASE+'241218%20-%20Prysmian%20LV%20CU%20Cables.pdf','2024','Prysmian LV copper cable catalog')
LP=('sheets/pry_asean_lv_power_2024.pdf',BASE+'241218%20-%20Prysmian%20LV%20Power%20Cable.pdf','2024','Prysmian LV power cable catalog')
AR=('sheets/pry_ar_retenax_valio_2026.pdf','https://ar.prysmian.com/sites/ar.prysmian.com/files/media/documents/PRY2026_Retenax%20Valio_v2.pdf','2026','Retenax Valio')
ALPHA={'Cu':0.00393,'Al':0.00403}
TAPE=0.127; LAP='25'   # mm and %, see TAPE_SOURCE
TAPE_SOURCE={'kind':'cross_sheet_vendor','vendor_data':False,'cross_sheet':True,'printed_value':None,
 'basis':'The catalog names copper tapes and prints no thickness or overlap. 0.127 mm (5 mil) lapped 25% is used, as printed on the Southwire tape shield sheets of families M1 and M2. A thicker tape has more shield loss, so it errs toward a lower ampacity.'}
inch=lambda mm: round(mm/25.4,6)
num=lambda s: float(re.sub(r'\s','',s).replace(',','.'))
def layout(f,p): return subprocess.run(['pdftotext','-layout','-f',str(p),'-l',str(p),os.path.join(SHEETS,f),'-'],capture_output=True,text=True,check=True).stdout
def table(f,p,cores):
    """Printed lines that start with cores x size, as columns. The ampacity columns are not kept."""
    for line in layout(f,p).split('\n'):
        m=re.search(rf'(?:^|\s)({cores}x\d[\d. ]*?)\s{{2,}}(.*)$',line)
        if m: yield [m.group(1)]+re.split(r'\s{2,}',m.group(2).strip())
def row(**k):
    base=dict(id=None,family=None,source_kind='vendor',vendor='Prysmian',product_line=None,spec_number=None,catalog_number=None,source_file=None,source_url=None,page=None,revision_date=None,revision_id=None,row_text=None,voltage_rating=None,insulation_level_pct=None,cores=None,cond_material=None,cond_size=None,cond_strands=None,cond_stranding_desc='IEC 60228, class 2',cond_od_in=None,ins_material='XLPE',ins_thk_mil=None,ins_od_in=None,ins_shield_od_in=None,shield_type='none',shield_tape_thk_mil=None,shield_tape_overlap_pct=None,shield_tape_width_in=None,ground_count=None,ground_size=None,jacket_material='PVC',jacket_thk_mil=None,overall_od_in=None,rdc_25C_ohm_kft=None,rdc_printed=None,temp_normal_C=90,temp_emerg_C=None,nulls={},notes=[])
    assert set(k)<=set(base)|{'flags','data_warnings','ins_thk_basis','ins_od_source','jacket_thk_source','shield_tape_source'},set(k)-set(base)
    return {**base,**k}
def rdc(ohm_km,metal,at): a=ALPHA[metal]; return float(f'{ohm_km*0.3048*(1+a*5)/(1+a*(at-20)):.7g}')
def sheet(s,page,code,cable): return dict(source_file=s[0],source_url=s[1],revision_date=s[2],page=page,product_line=f'{s[3]}, {cable}',spec_number=code)
size=lambda text: re.sub(r'\s','',text).split('x')[1]
GAPS={'cond_strands':'Not listed.','ins_shield_od_in':'No shield.','spec_number':'Not used by this catalog.'}
fam={k:[] for k in('L7','L8','M7','M8')}
# --- 0.6/1 kV copper, N2XY
jackets={}
for p in(14,15):
    for line in layout(LP[0],p).split('\n'):
        for m in re.finditer(r'(?<![\d.])3\s+(\d+(?:\.\d+)?)\s+(\d\.\d)\s+(\d\.\d)\s+(\d+\.\d)\s+(\d{2,5})\s+(\d+\.\d+|\d+)(?=\s|$)',line): jackets.setdefault(m.group(1),(float(m.group(3)),p,' '.join(m.group(0).split())))
for page,cores in((45,1),(46,3)):
    for c in table(LV[0],page,cores):
        s=size(c[0]); r=dict(cores=cores,cond_material='Cu',cond_size=f'{s} mm²',voltage_rating='0.6/1 kV',cond_od_in=inch(num(c[1])),ins_od_in=inch(num(c[2])))
        od,res=(c[3],c[6]) if cores==1 else (c[4],c[7])
        kept=c[:7] if cores==1 else c[:8]
        r.update(id=f'PRY-N2XY-{cores}x{s}',family='L7' if cores==1 else 'L8',overall_od_in=inch(num(od)),rdc_25C_ohm_kft=rdc(num(res),'Cu',20),rdc_printed=f'{num(res):g} Ω/km at 20 °C',row_text=' '.join(kept),**sheet(LV,page,'N2XY','CU/XLPE/PVC'))
        if cores==3:
            j,jp,jt=jackets[s]
            r.update(jacket_thk_mil=round(j/0.0254,4),jacket_thk_source={'kind':'cross_sheet_vendor','vendor_data':True,'cross_sheet':True,'source_url':LP[1],'page':jp,'row_text':jt,'basis':'The sheet with the diameters does not print the jacket thickness. This is the nominal sheath of the same construction, CU/XLPE/PVC, in the Prysmian LV power cable catalog.'})
        fam[r['family']].append(row(**r))
# --- 0.6/1 kV aluminum, Retenax Valio. Round conductors only.
for page,cores,head in((8,1,'UNIPOLARES'),(9,3,'TRIPOLARES')):
    on=False
    for line in layout(AR[0],page).split('\n'):
        if 'POLARES' in line: on=head in line
        c=line.split()
        if not on or len(c)<8 or not re.fullmatch(r'\d+',c[0]) or c[1]=='-': continue
        s=c[0]; d,i,j,od,_,r90=map(num,c[1:7])
        extra={}
        if (cores,s)==(1,'500'):
            assert r90==0.0755
            extra=dict(flags=['suspected_vendor_typo:rdc_25C_ohm_kft'],data_warnings=['The sheet prints 0.0755 Ω/km at 90 °C for this cable. The 0.0605 Ω/km at 20 °C that Prysmian prints for 500 mm² aluminum in another catalog is 0.0776 at 90 °C.'])
        fam['L7' if cores==1 else 'L8'].append(row(id=f'PRY-RETENAX-AL-{cores}x{s}',family='L7' if cores==1 else 'L8',cores=cores,cond_material='Al',cond_size=f'{s} mm²',voltage_rating='0.6/1 kV',cond_od_in=inch(d),ins_thk_mil=round(i/0.0254,4),ins_od_in=inch(d+2*i),
            ins_od_source={'kind':'calculated','vendor_data':False,'printed_value_in':None,'basis':'conductor diameter + 2 x insulation thickness'},jacket_thk_mil=round(j/0.0254,4),overall_od_in=inch(od),rdc_25C_ohm_kft=rdc(r90,'Al',90),rdc_printed=f'{r90:g} Ω/km at 90 °C and 50 Hz',row_text=' '.join(c[:7]),
            notes=['The sheet prints the resistance at 90 °C and 50 Hz. It is taken as the DC resistance at 90 °C.'],**sheet(AR,page,None,'0,6/1 kV, aluminum'),**extra))
# --- 3.6/6 to 18/30 kV, copper tape screens
for pages,cores,metal,code in(((6,7),1,'Cu','N2XSY'),((8,9),3,'Cu','N2XSEY'),((34,35),1,'Al','NA2XSY'),((36,37),3,'Al','NA2XSEY')):
    for page in pages:
        for c in table(MV[0],page,cores):
            s=size(c[0]); kv=c[1].replace('8.7115','8.7/15'); d,i,scr,od,_,_,res=map(num,c[2:9])
            extra={}
            if (code,s,kv)==('N2XSY','500','18/30'):
                assert res==0.0356
                extra=dict(flags=['suspected_vendor_typo:rdc_25C_ohm_kft'],data_warnings=['The sheet prints a resistance of 0.0356 Ω/km for this cable and 0.0366 Ω/km for the same conductor in its other 500 mm² cables.'])
            f='M7' if cores==1 else 'M8'
            fam[f].append(row(id=f'PRY-{code}-{kv.replace("/","_")}-{cores}x{s}',family=f,cores=cores,cond_material=metal,cond_size=f'{s} mm²',voltage_rating=f'{kv} kV',cond_od_in=inch(d),ins_od_in=inch(i),ins_thk_mil=round((i-d)/2/0.0254,4),
                ins_thk_basis='calculated: half the difference between the diameter over insulation and the conductor diameter, so it counts the conductor screen',
                ins_shield_od_in=inch(scr-2*TAPE),shield_type='copper tape',shield_tape_thk_mil=5,shield_tape_overlap_pct=LAP,shield_tape_source=TAPE_SOURCE,overall_od_in=inch(od),rdc_25C_ohm_kft=rdc(res,metal,20),rdc_printed=f'{res:g} Ω/km at 20 °C',row_text=' '.join(c[:9]),
                nulls={'jacket_thk_mil':'Not listed.'},notes=['Diameter over the insulation shield is the printed diameter over the metallic screen less two tape thicknesses.'],**sheet(MV,page,code,f'{code} {"CU" if metal=="Cu" else "AL"}/XLPE/CTS/PVC'),**extra))
# --- second reading: words by their place on the page
def words(f,p):
    x=subprocess.run(['pdftotext','-bbox','-f',str(p),'-l',str(p),os.path.join(SHEETS,f),'-'],capture_output=True,text=True,check=True).stdout
    return [(float(a),float(b),html.unescape(t)) for a,b,t in re.findall(r'<word xMin="([\d.]+)" yMin="([\d.]+)"[^>]*>(.*?)</word>',x)]
bad=[]; WORDS={}
for r in(r for v in fam.values() for r in v):
    key=(r['source_file'],r['page']); w=WORDS.setdefault(key,words(*key)); want=re.sub(r'\s','',r['row_text'])
    lines=[]
    for _,y,_ in w:
        text=''.join(t for x,_,t in sorted(z for z in w if abs(z[1]-y)<2.5))
        lines.append(text)
    if not any(want in re.sub(r'\s','',t) for t in lines): bad.append((r['id'],'line'))
    # layers and neighbors
    mm=lambda k:(r[k] or 0)*25.4
    inner=max(mm('ins_od_in'),mm('ins_shield_od_in')); need=inner*(2.1547 if r['cores']==3 else 1)
    if mm('ins_od_in')<=mm('cond_od_in') or mm('overall_od_in')<need-0.6: bad.append((r['id'],'layers',mm('cond_od_in'),mm('ins_od_in'),inner,mm('overall_od_in')))
    if r['shield_type']!='none' and mm('ins_shield_od_in')<mm('ins_od_in')-0.5: bad.append((r['id'],'screen',mm('ins_od_in'),mm('ins_shield_od_in')))
for v in fam.values():
    groups={}
    for r in v: groups.setdefault((r['product_line'],r['voltage_rating'],r['cores']),[]).append(r)
    for g in groups.values():
        for a,b in zip(g,g[1:]):
            for k,s in(('cond_od_in',1),('ins_od_in',1),('overall_od_in',1),('rdc_25C_ohm_kft',-1)):
                if (b[k]-a[k])*s<0: bad.append((b['id'],'order',k,a[k],b[k]))
by={}
for v in fam.values():
    for r in v:
        if r['rdc_printed'].endswith('20 °C'): by.setdefault((r['cond_material'],r['cond_size']),{}).setdefault(r['rdc_printed'],[]).append(r['id'])
bad+=[(k,v) for k,v in by.items() if len(v)>1]
print({k:len(v) for k,v in fam.items()}); print(*bad,sep='\n')
TITLE={'L7':'LV 0.6/1 kV XLPE single conductors, mm² sizes','L8':'LV 0.6/1 kV XLPE three-conductor cable, mm² sizes','M7':'MV XLPE single conductors with copper tape screen, mm² sizes','M8':'MV XLPE three-conductor cable with copper tape screens, mm² sizes'}
if len(sys.argv)>1:
    V=os.path.join(DATA,'checks/verified.json'); known=json.load(open(V))
    PRINT=re.search(r"PRINT=\[(.*?)\]",open(os.path.join(HERE,'fullcheck.py')).read()).group(1).replace("'",'').split(',')
    def fingerprint(r): return hashlib.sha256('|'.join('' if r.get(k) is None else f'{r[k]:.10g}' if isinstance(r[k],(int,float)) else r[k] for k in PRINT).encode()).hexdigest()[:16]
    wrong={b[0] for b in bad if b[1]=='line'}
    for k,v in fam.items():
        json.dump({'family':k,'title':TITLE[k],'reference_standards':'IEC 60502-1; IEC 60228' if k[0]=='L' else 'IEC 60502-2; IEC 60228','schema':'see SCHEMA.md','generated':sys.argv[1],'rows':v},open(f'{DATA}/{k}.json','w'),indent=1,ensure_ascii=False)
        for r in v:
            known['rows'].pop(r['id'],None)
            if r['id'] not in wrong: known['rows'][r['id']]=fingerprint(r)
    json.dump(known,open(V,'w'),indent=0)
