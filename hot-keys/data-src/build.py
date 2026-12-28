import re, json, glob, hashlib, sys, os
CATS=[("sys","System"),("office","Office & apps"),("web","Browsers & web"),("dev","Developer & coding"),("media","Design, video & audio"),("mobile","Phones & tablets"),("automation","Automation tools"),("cli","Command line"),("net","Networking & security"),("defense","Defense & monitoring"),("itadmin","IT admin & cloud"),("games","Games"),("tricks","Tricks & hidden features")]
secs=[];ents=[];errs=[]
def split(line):
    parts=re.split(r' \|(?= |$)',line)
    return [p.replace('\\|','|').strip() for p in parts]
cur=None
for f in sorted(glob.glob(os.path.join(os.path.dirname(os.path.abspath(__file__)),'*.txt'))):
    for n,raw in enumerate(open(f),1):
        line=raw.rstrip('\n')
        if not line.strip() or line.startswith('//'): continue
        if line.startswith('## '):
            sid,title,cat,plat,ty,blurb=[x.strip() for x in line[3:].split(' | ',5)]
            assert cat in dict(CATS),(f,n,cat)
            cur=dict(id=sid,t=title,c=cat,p=plat.replace('>l','l'),ty=ty,b=blurb,_r=plat); secs.append(cur); continue
        p=split(line); lv=None
        if re.fullmatch(r'[123]',p[-1]) and len(p)>1: lv=int(p[-1]); p=p[:-1]
        ty=cur['ty'];plat=cur['_r']
        e={'s':cur['id']}
        if ty=='k':
            cp=plat.replace('>l','')
            cols=list(cp) if cp!='a' and not cp.startswith('*') else ['a']
            if len(p)!=1+len(cols): errs.append((f,n,line,len(p),cols)); continue
            e['d']=p[0]; e['k']={c:v for c,v in zip(cols,p[1:]) if v!='-'}
            if plat.endswith('>l') and 'w' in e['k']: e['k']['l']=e['k']['w']
            e['lv']=lv or 1
        elif ty=='c':
            if len(p)<2 or len(p)>3: errs.append((f,n,line)); continue
            e['x']=p[0]; e['d']=p[1]
            if len(p)>2 and p[2]: e['ex']=p[2]
            e['lv']=lv or 1
        else:
            if len(p)!=2: errs.append((f,n,line)); continue
            e['d']=p[0]; e['body']=p[1].replace('\\n','\n'); e['lv']=lv or 1
        e['id']=hashlib.md5((cur['id']+'|'+e.get('x','')+'|'+e['d']).encode()).hexdigest()[:8]
        ents.append(e)
# explanations: data-src/explain/*.txt, blocks start with '@@ section | command'
XP={}
for f in sorted(glob.glob(os.path.join(os.path.dirname(os.path.abspath(__file__)),'explain','*.txt'))):
    blk=None;fld=None
    for raw in open(f):
        line=raw.rstrip('\n')
        if line.startswith('@@ ') and ' | ' in line:
            sid,x=line[3:].split(' | ',1); blk=XP.setdefault((sid.strip(),x.strip()),{}); fld=None; continue
        if line.startswith('+@ ') and blk is not None:  # same explanation for another section's entry
            sid,x=line[3:].split(' | ',1); XP[(sid.strip(),x.strip())]=blk; continue
        if blk is None or (fld!='o' and (not line.strip() or line.startswith('//'))): continue
        m=re.match(r'(w|y|ex|o|t): ?(.*)$',line)
        if m and fld!='o':
            fld=m.group(1); blk[fld]=m.group(2); continue
        if fld=='o': blk['o']=(blk['o']+'\n'+line) if blk.get('o') else line
        elif fld=='ex': blk['ex']+='\n'+line.rstrip()  # multi-line examples keep their indentation
        elif fld: blk[fld]+=' '+line.strip()
used=set(); BYX={}
PS=lambda sid: set('wml' if SP.get(sid,'a').lstrip('*') in ('a','') else SP[sid].lstrip('*'))
SP={x['id']:x['p'] for x in secs}
for k,v in XP.items(): BYX.setdefault(k[1],[]).append((PS(k[0]),v))
for e in ents:
    k=(e['s'],e.get('x')); v=XP.get(k)
    if v is not None: used.add(k)
    elif 'x' in e: v=next((xv for xp_,xv in BYX.get(e['x'],[]) if PS(e['s'])<=xp_ and xv),None)  # same command in a section covering these platforms
    elif 'k' in e:                       # keyboard-shortcut entries: explain blocks keyed by section | description
        kk=(e['s'],e['d']); v=XP.get(kk)
        if v is not None: used.add(kk)
    if v: e['xp']={a:b.strip('\n') for a,b in v.items() if b.strip()}
for k in XP:
    if k not in used: errs.append(('explain: no such command',k))
for x in errs: print('ERR',x)
ids=[e['id'] for e in ents]; assert len(ids)==len(set(ids)),'dup ids'
[x.pop('_r') for x in secs]
out={'cats':[{'id':a,'t':b} for a,b in CATS],'secs':secs,'e':ents}
# Spanish: data-src/es/es.txt, lines 'English => Español' ({n} {x} {q} mark patterns). Untranslated text stays in English.
ES={}
for raw in open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'es','es.txt'),encoding='utf-8'):
    line=raw.rstrip('\n')
    if not line.strip() or line.startswith('//'): continue
    a,b=line.split(' => ',1)
    if a in ES: print('ERR es: repeated',a)
    ES[a]=b.strip()
out['es']=ES
json.dump(out,open(sys.argv[1],'w'),separators=(',',':'),ensure_ascii=False)
print(len(secs),'sections',len(ents),'entries,',sum(e['d'] in ES for e in ents),'with Spanish names')
from collections import Counter
print(Counter(e['s'] for e in ents).most_common())
