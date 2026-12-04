"""Run the internal routing check on the disposable API 36 AVD. No invite URI enters adb."""
import runpy
from pathlib import Path

driver = runpy.run_path(str(Path(__file__).resolve().parents[2] / 'open-chat' / 'ui-android.py'))
find, tap = driver['find'], driver['tap']
nodes, labels = driver['nodes'], driver['labels']

find('Multivínculo desligado')
tap('Encaminhar convite sintético')
find('Você já atende por outra empresa. Nesta versão, só é possível ter um vínculo ativo de funcionário.')
find('Aceites enviados: 0')
assert 'Aceitar como funcionário' not in labels(nodes())
tap('Trocar modo de QA')
find('Multivínculo ligado')
tap('Encaminhar convite sintético')
find('Oficina Sul')
find('Vínculos de QA: Norte')
find('Aceites enviados: 0')
tap('Aceitar como funcionário')
find('Vínculo confirmado.')
find('Vínculos de QA: Norte e Sul')
find('Aceites enviados: 1')
tap('Ver minhas empresas')
find('Encaminhar convite sintético')
print('API36 internal routing: OFF refused; ON reviewed South with 0 accepts; explicit accept count 1')
