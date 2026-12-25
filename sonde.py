import re,sys,urllib.request,urllib.error,urllib.robotparser
sys.path.insert(0,'lyon')
UA='CimaiseLyon/1.0 (+https://github.com/thomasg84/cimaise)'
def g(u):
    try:
        with urllib.request.urlopen(urllib.request.Request(u,headers={'User-Agent':UA,'Accept-Language':'fr'}),timeout=30) as r: return r.status,r.read().decode('utf-8','replace')
    except urllib.error.HTTPError as e: return e.code,''
    except Exception as e: return type(e).__name__,''

from maj import Page
def d(u,a=0,b=400,f=None):
    st,t=g(u);S=Page(t).suite;print('SONDE ==',u,st,len(S))
    print('SONDE',' ¦ '.join((k[0]+':' if k!='texte' else '')+v[:170] for k,v in S[a:b] if k!='lien' or not f or f in v))
d('https://www.lyon.fr/agenda',0,900,'/evenement/')
for x in ['dans-ma-boite-dents-hillary-benkemoun-korkut','le-parc-de-la-tete-dor-patrimoine-vivant','carte-blanche-la-compagnie','musee-sentimental','le-musee-lumiere','lescadron-bleu-une-epopee-feminine']: d('https://www.lyon.fr/evenement/exposition/'+x,0,700,'http')
d('https://museedesconfluences.fr/fr/expositions/expositions-temporaires',0,600,'temporaires/')
d('https://museedesconfluences.fr/fr/expositions/expositions-temporaires?state=163',0,600,'temporaires/')
d('https://www.mac-lyon.com/fr/expositions',0,500,'/fr/')
