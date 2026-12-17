# Carga de estabelecimentos em março de 2025

**Manter o staging e a carga final ordenada pela chave.** Na máquina com 7,6 GiB de RAM e SSD SATA, inserir diretamente na tabela definitiva em ordem de ZIP levou mais de 14 vezes o tempo da carga completa via staging, mesmo com quatro ZIPs ainda por confirmar.

## Como o teste foi executado

As duas cargas partiram de bancos vazios no mesmo SSD e rodaram em sequência, usando os dez ZIPs de `Estabelecimentos` de março de 2025 como entrada. Ambas usaram o leitor nativo em C, páginas de 16 KiB, cache SQLite de 64 MiB no importador, `synchronous=FULL` e um commit por ZIP. O teste isolou a tabela de estabelecimentos e mediu até o commit da tabela definitiva, antes de gerar o índice de hashes.

O staging usou a reconstrução do projeto, incluindo índice temporário, auditoria de duplicatas e inserção ordenada na tabela `WITHOUT ROWID`. O protótipo direto inseriu na mesma estrutura final em ordem de ZIP, ignorou cópias idênticas e abortaria diante de conteúdo divergente para a mesma chave. Nenhuma duplicata foi encontrada na reconstrução via staging.

## Resultado

| Etapa | Tempo | Linhas confirmadas |
| --- | ---: | ---: |
| Importação para staging | 4min13s | 65.168.570 |
| Auditoria e reconstrução ordenada | 9min55s | 65.168.570 |
| **Staging até o commit final** | **14min07s** | **65.168.570** |
| Primeiro ZIP na carga direta | 22min18s | 22.387.655 |
| **Carga direta até a interrupção no sétimo ZIP** | **cerca de 3h26min** | **46.154.830** |

Os seis ZIPs confirmados pela carga direta levaram, em ordem, 22min18s, 15min24s, 22min29s, 23min41s, 32min56s e 43min34s. A execução foi interrompida pelo usuário. O tempo total da carga direta e a comparação final de contagem e SHA3 ficaram sem medição.

Durante o terceiro ZIP da carga direta, o processo acumulou cerca de 24 GB de gravações físicas após 21min43s de relógio e apenas 50 s de CPU. As inserções em ordem de ZIP atualizam páginas espalhadas pela árvore da chave primária. Isso causa regravações quando as páginas saem do cache e gravações adicionais no journal de rollback. O staging concentra esse trabalho em uma ordenação e permite construir a árvore definitiva em ordem de chave.

## Critério para repetir o teste

Só vale retestar a carga direta se a estratégia mudar de forma a melhorar a localidade das gravações, por exemplo com entrada ordenada pela chave. Use um banco de teste grande o bastante para expor pressão de cache e cronometre as duas estratégias com a mesma entrada e durabilidade. Use o tempo total do staging como limite e interrompa a alternativa assim que o tempo decorrido ultrapassá-lo. Registre o progresso alcançado. Antes de substituir o caminho atual, confira contagem, SHA3, conversões, auditoria, conflitos e retomada.
