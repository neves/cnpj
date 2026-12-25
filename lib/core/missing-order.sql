-- ORDER BY allows SQLite to merge the two primary-key scans.
SELECT cnpj_basico FROM empresas.empresas WHERE cnpj_basico NOT GLOB '*[^0-9]*'
EXCEPT
SELECT cnpj_basico FROM estabelecimentos.estabelecimentos WHERE cnpj_ordem = 1
ORDER BY cnpj_basico LIMIT 1;
