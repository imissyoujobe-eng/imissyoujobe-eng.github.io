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
for x in errs: print('ERR',x)
ids=[e['id'] for e in ents]; assert len(ids)==len(set(ids)),'dup ids'
[x.pop('_r') for x in secs]
out={'cats':[{'id':a,'t':b} for a,b in CATS],'secs':secs,'e':ents}
json.dump(out,open(sys.argv[1],'w'),separators=(',',':'),ensure_ascii=False)
print(len(secs),'sections',len(ents),'entries')
from collections import Counter
print(Counter(e['s'] for e in ents).most_common())
