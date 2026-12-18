set -x

gh workflow run cnpj-publicar-mes.yml --ref main -f mes=2026-10
sleep 300

gh workflow run cnpj-publicar-mes.yml --ref main -f mes=2026-11


