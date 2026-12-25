import re,sys,urllib.request,urllib.error,urllib.robotparser
sys.path.insert(0,'lyon')
UA='CimaiseLyon/1.0 (+https://github.com/thomasg84/cimaise)'
def g(u):
    try:
        with urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':UA,'Accept-Language':'fr'}),timeout=30) as r: return r.status,r.read().decode('utf-8','replace')
    except urllib.error.HTTPError as e: return e.code,''
    except Exception as e: return type(e).__name__,''
for u in ['https://www.visiterlyon.com/robots.txt','https://www.lyon.fr/agenda','https://museedesconfluences.fr/fr/expositions/expositions-temporaires','https://www.mba-lyon.fr/fr/','https://www.mac-lyon.com/fr/expositions','https://lugdunum.grandlyon.com/fr/','https://www.gadagne-lyon.fr/','https://www.chrd.lyon.fr/','https://tabular-api.data.gouv.fr/api/resources/5b3c2cee-44b7-48bd-b4e8-439a03ff6cd2/data/?page_size=1','https://data.geopf.fr/geocodage/search?q=lyon&limit=1']:
    h='/'.join(u.split('/')[:3]);rs,rt=g(h+'/robots.txt');p=urllib.robotparser.RobotFileParser();p.parse(rt.splitlines())
    s,t=g(u);print('SONDE',s,len(t),'robots',rs,p.can_fetch(UA,u) if rt else '-',u)
v={}
for n in range(0,40):
    s,t=g(f'https://www.lyon.fr/agenda?page={n}')
    if s!=200: print('SONDE page',n,s);break
    l=re.findall(r'href="(/evenement/[^"?#]+)"',t)
    if not l: print('SONDE fin',n);break
    for x in l: v[x]=1
e=[x for x in v if '/exposition/' in x];print('SONDE lyon.fr',len(v),'evenements',len(e),'expos')
for x in e: print('SONDE',x)
