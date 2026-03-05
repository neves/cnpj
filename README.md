# CNPJs

- https://dados.gov.br/dados/conjuntos-dados/cadastro-nacional-da-pessoa-juridica---cnpj
- https://arquivos.receitafederal.gov.br/index.php/s/YggdBLfdninEJX9
- https://arquivos.receitafederal.gov.br/public.php/dav/files/YggdBLfdninEJX9/cnpj.tar.gz

```
curl -X PROPFIND https://arquivos.receitafederal.gov.br/public.php/dav/files/YggdBLfdninEJX9/2026-02/ | xmllint --format - > 2026-02.xml
unzip '*.zip' -d csv
```
