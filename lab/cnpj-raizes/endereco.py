"""Lê as contagens do extrator. Execute na raiz do projeto."""
import csv
import re
import struct
from collections import Counter

def ler(nome):
    with open(f'tmp/{nome}-contagem.bin','rb') as f:
        while hdr := f.read(8):
            n,t = struct.unpack('<II', hdr)
            yield f.read(t).decode(), n

def classe(s):
    if not s.strip(): return 'vazio'
    if re.fullmatch('[0-9]+',s): return 'numérico'
    if re.sub('[^A-Z0-9]','',s.upper()) in {'SN','SNUM','SNUMERO','SEMNUMERO','SEMNUM','SNR','SNO','SNRO'}: return 'sem número'
    if re.search('[0-9]',s):
        if re.search('[A-Za-z]',s): return 'letras e dígitos'
        return 'dígitos com espaços ou sinais'
    return 'outros sem dígitos'

nums=Counter()
tipos=Counter()
distintos=Counter()
for s,n in ler('numero'):
    cat=classe(s)
    tipos[cat]+=n
    distintos[cat]+=1
    if cat not in ('vazio','numérico'): nums[s]=n
    if s=='0':print('zero',n)
print('numeros',tipos,distintos,nums.most_common(35))
with open('tmp/numeros-nao-numericos.csv','w',encoding='utf-8-sig',newline='') as f:
    w=csv.writer(f,delimiter=';',quoting=csv.QUOTE_ALL)
    w.writerow(['valor','ocorrencias','categoria'])
    for s,n in nums.most_common():w.writerow([s,n,classe(s)])
for c in tipos:
    print(c,[(s,n) for s,n in nums.most_common() if classe(s)==c][:6])

tamanhos=Counter()
prefixos=Counter()
top=Counter()
total=unicos=bytes_utf=singles=vazios=0
pat=re.compile(r'^\s*([A-Za-z]+|[0-9]+|.)')
for s,n in ler('complemento'):
    if not s.strip():
        vazios+=n
        continue
    unicos+=1
    total+=n
    singles+=n==1
    bytes_utf+=n*len(s.encode())
    tamanhos[len(s)]+=n
    p=pat.match(s)[1].upper()
    prefixos['(número)' if p.isdigit() else p]+=n
    if n>=500:top[s]=n
print('complemento',total,vazios,unicos,singles,bytes_utf,bytes_utf/total,max(tamanhos))
print('prefixos',prefixos.most_common(22))
print('top',top.most_common(25))
for p in [.5,.9,.95,.99]:
    print(p,next(i for i in sorted(tamanhos) if sum(n for k,n in tamanhos.items() if k<=i)>=total*p))
with open('tmp/complementos-frequentes.csv','w',encoding='utf-8-sig',newline='') as f:
    w=csv.writer(f,delimiter=';',quoting=csv.QUOTE_ALL)
    w.writerow(['valor','ocorrencias'])
    w.writerows(top.most_common())
