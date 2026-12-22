# kmmdjmix: acertar o andamento

**Para quê:** músicas com andamento que oscila (feitas por IA, gravadas ao vivo, de vinil) saem do grid. Sincronizar, loops e cues falham. Pedido e aprovado depois do teste com uma música real que vai de 127 a 128 BPM.

**O que faz:** cria uma versão com BPM constante. O original não muda, como em toda versão.

**Caminhos vistos**
1. *Grid que acompanha a música.* Não mexe no som, mas CDJ, rekordbox por XML, loops e sets do app contam com um BPM só.
2. *Esticar com tom fixo.* Aceita qualquer variação, mas passa o som todo por um processo que altera ataques.
3. **Variar de leve a rotação (escolhido).** Os ataques ficam intactos. O tom oscila junto, no máximo o que a música já oscilava: 1% são 17 centésimos de semitom. Por isso só aceita variação de até 3% em torno do BPM lido.

**Como**
- Seguir as batidas com continuidade (o caminho mais provável, sem saltos de meia batida). Depois escolher entre bumbo e contratempo pelo ataque abaixo de 2 kHz, e o tempo 1 pela mudança de som entre compassos.
- Sem batida clara, avisar e não mudar nada.
- O BPM novo é a média, arredondada para o meio BPM mais perto. Pode ser mudado na mesma tela.
- A versão guarda as batidas seguidas, então pode ser refeita a partir do original e entra no backup.
- Ao aplicar, a edição recomeça: os cortes feitos antes valiam para outro grid. Desfazer volta.

**Fora:** corrigir swing ou batidas soltas; músicas que mudam de andamento de propósito.
