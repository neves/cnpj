# API de CNPJ com Bun, SQLite e Cloudflare

A API lê os dez SQLite publicados pelo projeto e devolve um documento JSON por estabelecimento. O cliente faz um GET. A Cloudflare pode atender consultas repetidas sem acionar a VM. Não há Worker, R2, banco gerenciado ou arquivo por CNPJ.

**Custo incremental previsto de US$ 0/mês**, com domínio já existente, Cloudflare Free, recursos elegíveis da Oracle e consumo dentro das franquias da conta. A capacidade é finita. Para controlar custo, aceite recusas temporárias quando a origem estiver saturada. Não há garantia de disponibilidade ilimitada.

## Resultado local

Usei a [release de dezembro de 2026](https://github.com/neves/cnpj/releases/tag/cnpj-2026-12). Os dez arquivos somam 18.566.107.136 bytes (17,29 GiB). A API abre quatro bases somente para leitura, usa consultas parametrizadas e índices, limita a soma dos caches de páginas do SQLite a uma meta de 144 MiB e carrega seis pequenos catálogos. O JSON contém `cnpj`, `estabelecimento`, `empresa`, `simples`, `socios` e `descricoes`. Os dados são os da competência, inclusive registros inativos. Não há histórico nem lista de outros estabelecimentos. A precisão é a da release, inclusive capital social arredondado. O formato dos documentos de sócios acompanha o SQLite, preservando as máscaras da fonte. Avalie os dados pessoais, telefones e e-mails antes de publicar a resposta completa.

- O verificador comparou 2.080 resultados com os arquivos JSON individuais da experiência anterior. Todos coincidiram, incluindo campos nulos e listas. O teste de integração inclui uma empresa com 2.585 sócios.
- Bun 1.4.5, i3-7100, quatro clientes locais concorrentes, requisições sequenciais por cliente, sem TLS, CDN ou túnel. Cliente fora do cgroup. Limites no servidor de 640 MiB incluindo cache de arquivos contabilizado pelo kernel, sem swap e 12,5% de uma CPU lógica. Essa cota é uma aproximação conservadora, sem equivalência direta com OCPU. A unidade de produção deixa a VM aproveitar os picos de CPU disponíveis.
- Testes curtos de saturação, com uma nova instância Bun por cenário. As consultas usaram chaves numéricas reais dos dois índices de existência. Cada resposta 200 foi lida, decodificada e teve o CNPJ conferido. Tempo em ms inclui espera na fila do servidor. Pico é `memory.peak` do cgroup, sem sistema operacional. Páginas que já estavam no cache do host podem ser cobradas de outro grupo.

| Cenário | Janela | Sucessos | 200/s | p50 ms | p95 ms | p99 ms | Pico MiB |
|---|---:|---:|---:|---:|---:|---:|---:|
| Aleatório, cópia restaurada, cache inicialmente frio¹ | 6 s | 1.788 | 297,6 | 8,39 | 44,41 | 55,07 | 508,5 |
| Aleatório, repetindo a semente após a referência | 8 s | 3.486 | 435,2 | 3,10 | 67,22 | 87,88 | 246,2 |
| Repetição de 100 chaves, ainda sem CDN | 8 s | 6.477 | 809,5 | 0,50 | 3,97 | 88,82 | 32,1 |
| Sobrecarga, limitador de 50/s | 8 s | 450 | 56,1 | 77,90 | 89,04 | 93,96 | 110,9 |

¹ Outra unidade de armazenamento local. Solicitei ao kernel o descarte de páginas desses arquivos com POSIX_FADV_DONTNEED antes da leitura. Não isola o efeito do cache do efeito do disco. A referência de 10,011 s registrou 3.073 sucessos antes de o coletor tentar ler um contador opcional de I/O ausente. Corrigi o coletor e usei janelas menores. As três primeiras linhas medem capacidade sem o limite operacional. Esses testes não medem sustentação ao longo do dia, nem desempenho de disco, latência ou CPU da OCI.

No teste com limite, 50 permissões iniciais mais 50 por segundo explicam os 450 sucessos. O gerador insistiu sem esperar, recebendo 40.652 respostas 429. Clientes reais devem respeitar Retry-After e usar espera progressiva com aleatoriedade. O limite é global para consultas válidas que chegam à origem. Não protege sozinho a rede, não garante divisão justa entre usuários e não cobra as respostas servidas pelo cache.

## Quanto o cache ajuda

Simulei 1 milhão de consultas por cenário. Cada cache começa vazio, comporta 50 mil chaves e descarta a menos usada recentemente. A fração concentrada escolhe uniformemente entre 10 mil chaves, o restante entre 74.791.846. A localização é aleatória. Esses tamanhos são hipóteses do modelo. Não há medição da Cloudflare, cache do navegador, camadas compartilhadas ou expiração no período.

| Concentração | Acertos com 1 cache | Acertos com 10 caches | Consultas à origem com 10 caches |
|---|---:|---:|---:|
| Uniforme | 0,065% | 0,044% | 999.556 |
| 80% nas 10 mil chaves | 78,95% | 69,93% | 300.712 |
| 99% nas 10 mil chaves | 97,99% | 88,99% | 110.054 |

O primeiro simulador, com iteração sobre Set, foi interrompido no limite de 7 s após 200 mil consultas e 105 acertos no primeiro cenário. Uma lista encadeada com mapa completou os seis cenários. A cada troca de competência as URLs são novas e o cache começa frio.

Para dimensionar, multiplique consultas por segundo pela fração sem cache. Com o padrão de 50/s, 500 consultas/s exigem pelo menos 90% de acertos para evitar saturação sustentada. Com distribuição perfeitamente regular e sem hits, o teto aritmético é 129,6 milhões em 30 dias. Picos e falhas reduzem essa capacidade. A [Cloudflare pode remover objetos antes do TTL](https://developers.cloudflare.com/cache/concepts/retention-vs-freshness/).

## Rodar localmente

A partir da raiz do projeto, com os dez arquivos descompactados em uma pasta da mesma competência, execute os comandos abaixo. A configuração aceita apenas conexões locais.

```sh
export DATA="$PWD/data/sqlite/2026-12"
bun lab/cnpj-origin/server.ts "$DATA" 2026-12
# Em outro terminal
curl -i http://127.0.0.1:3137/v1/2026-12/00000000000191.json
```

A URL usa o CNPJ completo sem máscara, com oito dígitos na raiz, quatro caracteres na ordem e dois dígitos verificadores. O servidor aceita a ordem alfanumérica em maiúsculas da base de dezembro. Valida os DVs e consulta a chave completa. Sem query string. Os únicos métodos admitidos são GET e HEAD. Respostas públicas 200 têm CORS aberto. Formato ou DV inválido gera 400, ausência ou rota fora da versão gera 404, saturação gera 429 e falha de consulta gera 503. Erros usam no-store.

### Reproduzir

```sh
CNPJ_TEST_DECEMBER="$DATA" bun test lab/cnpj-origin/server.test.ts
# Opcional, com as saídas de lab/cnpj-json/run.sh
bun lab/cnpj-origin/check.ts "$DATA" "$LAB"
# Usar uma pasta nova para os índices
bun lib/offline/exists-build.ts "$DATA/estabelecimentos.sqlite" tmp/origin-index
INDEX="$PWD/tmp/origin-index" bash lab/cnpj-origin/bench.sh
bun lab/cnpj-origin/cache-model.ts
```

O benchmark usa Linux, systemd de usuário e cgroup v2. O modelo é separado. A referência da experiência anterior com JSON individual durou 28,8326 s. O teste da origem limita cada serviço a 10 s e cada carga a 8 s por padrão. Para repetir a janela curta, use MODES=random e WINDOW_MS=6000. Não execute carga contra serviços públicos.

## Configurar uma VM dedicada

A [Oracle Always Free](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) oferece a E2.1.Micro na região de origem, com 1 GB, ⅛ de OCPU e até 50 Mbps pela Internet. Há 200 GB de volumes incluindo boot, compartilhados na conta. Verifique disponibilidade e a marca Always Free. Instâncias ociosas podem ser retomadas. Reserve cerca de 70 GB no total para sistema, duas competências, arquivos de entrada e folga. Não é preciso importar os ZIPs na VM.

Exemplo para Linux x86-64 com systemd, Bun no caminho /usr/local/bin/bun, curl, jq, sqlite3, sha256sum, Bash e zstd. Gere o artefato na máquina de desenvolvimento e copie server.js e os arquivos de configuração para uma pasta de instalação na VM. A VM não precisa do repositório nem de node_modules.

```sh
mkdir -p tmp/origin-vm
bun build lab/cnpj-origin/server.ts --target=bun --outfile=tmp/origin-vm/server.js
cp lab/cnpj-origin/{snapshot.sh,*.service,cloudflare-rule.json} tmp/origin-vm/
```

Na pasta de instalação da VM, com permissões administrativas, prepare os dados antes de iniciar o serviço.

```sh
install -d -m 755 /opt/cnpj /srv/cnpj
install -m 644 server.js /opt/cnpj/server.js
install -m 755 snapshot.sh /opt/cnpj/snapshot.sh
install -m 644 cnpj-origin.service /etc/systemd/system/
bash /opt/cnpj/snapshot.sh 2026-12
printf 'MONTH=2026-12\nORIGIN_RPS=50\n' > /etc/cnpj-origin.env
systemctl daemon-reload
systemctl enable --now cnpj-origin.service
curl -fsS http://127.0.0.1:3137/v1/2026-12/00000000000191.json | jq .cnpj
```

O script usa o formato da release de dezembro, com estabelecimentos em duas partes. Confere o SHA-256 de cada arquivo contra a API do GitHub, descompacta uma base por vez, exige uma linha em cada tabela e só então renomeia a pasta. Não regrava competências existentes. Em rede restrita, LOCAL_RELEASE pode apontar para os artefatos compactados e release.json já obtidos. Testei esse caminho local com os arquivos reais. Para mudar de mês, baixe para outra pasta, valide em outra porta e troque MONTH seguido de `systemctl restart cnpj-origin`. Atualize a competência do cliente após o teste de saúde. A versão anterior no disco permite voltar com outra troca de MONTH e reinício. A origem atende **um mês por vez**. URLs antigas ainda podem existir na CDN, mas não há garantia de acesso histórico após a troca. Nunca altere os dados de uma URL imutável. Para corrigir uma publicação, use um caminho novo e invalide os URLs afetados.

## Limite de gastos

A [franquia de saída para a Internet](https://www.oracle.com/cloud/networking/virtual-cloud-network/pricing/) é de 10 TB/mês. Sem outras restrições, 50 Mbps contínuos por 31 dias equivalem a 16,74 TB. O limitador de consultas não limita todos os bytes. Uma resposta com 2.585 sócios passou de 750 KB sem compressão.

Incluí um modelo opcional de controle de tráfego para VM **dedicada**. Limitar toda a saída da única interface a 20 Mbps equivale a cerca de 6,70 TB em 31 dias, antes de diferenças de contabilização. Reserve margem para outros recursos da conta, protocolos e períodos sem a regra. Não é um teto de faturamento da Oracle. Em conta paga, tráfego adicional ou outros serviços podem gerar cobrança. Para manter custo zero, evite serviços pagos, confira a franquia da conta e monitore a utilização.

O modelo usa `tc` do iproute2 e afeta **também SSH e o túnel**. Não foi ativado. Antes de usá-lo, confira o nome da interface, o caminho de tc e as filas existentes com `ip route` e `tc qdisc show`. Tenha acesso ao console da VM. O comando add falha se houver uma fila raiz incompatível. Não substitua uma política de rede já em uso. Para o exemplo de interface ens3, instale o modelo e vincule-o à API antes da exposição pública.

```sh
install -m 644 cnpj-egress@.service /etc/systemd/system/
install -d /etc/systemd/system/cnpj-origin.service.d
printf '[Unit]\nBindsTo=cnpj-egress@ens3.service\nAfter=cnpj-egress@ens3.service\n' > /etc/systemd/system/cnpj-origin.service.d/egress.conf
systemctl daemon-reload
systemctl restart cnpj-origin
systemctl is-active cnpj-egress@ens3 cnpj-origin
tc -s qdisc show dev ens3
```

## Cloudflare Free

1. Use uma zona existente e um subdomínio dedicado de um nível. Crie um [Cloudflare Tunnel gerenciado](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/), instale o conector cloudflared como serviço conforme o painel e mantenha a credencial fora do repositório. Configure Published application para o host escolhido com serviço HTTP em `127.0.0.1:3137`. Não abra a porta 3137 na OCI. O túnel estabelece a conexão de saída.
2. [JSON não entra no cache padrão](https://developers.cloudflare.com/cache/concepts/default-cache-behavior/). Em Caching → Cache Rules, configure uma regra usando a expressão de cloudflare-rule.json após substituir cnpj.example.org. Escolha Eligible for cache e Edge TTL que respeite o cabeçalho da origem. O arquivo contém uma regra, não o conjunto inteiro. Preserve outras regras da zona. [Cache Rules está disponível no plano Free](https://developers.cloudflare.com/cache/how-to/cache-rules/).
3. Mantenha a chave padrão por URL com a competência. Não force TTL sobre erros. O [cabeçalho s-maxage](https://developers.cloudflare.com/cache/concepts/cache-control/) permite até 365 dias na CDN e max-age permite um dia no navegador. O caminho precisa ser público, sem autenticação, cookies, conteúdo por usuário ou parâmetros. Para dados privados use outro host sem essa regra.
4. Depois de publicar, confira o mesmo URL duas vezes do mesmo local. O segundo GET deve poder indicar HIT. Investigue DYNAMIC ou BYPASS, TTL, regras conflitantes, parâmetros e cookies. Verifique também que uma resposta 400 não vira HIT. A simulação local não validou a configuração na rede da Cloudflare.

```sh
for attempt in 1 2; do
  curl -sS -D - -o /dev/null https://cnpj.example.org/v1/2026-12/00000000000191.json |
    grep -iE '^HTTP|^cf-cache-status:|^age:|^cache-control:'
done
```
