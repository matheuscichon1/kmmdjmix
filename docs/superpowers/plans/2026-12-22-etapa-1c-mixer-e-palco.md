# Etapa 1C: mixer, cues, loops, FX, gravação e modo palco

**Spec:** `docs/superpowers/specs/2026-12-22-etapa-1-preparo-design.md` (funções 6, 10, 11 e 12, e a seção Mixar)

**Meta:** mixar um set inteiro só com o app e gravar o resultado.

**Arquitetura:** o motor lê a música por uma *linha do tempo* própria, em que loops, pulos e sync são emendas, sem silêncio. Cada deck passa por EQ, filtro, volume e FX; a soma passa por um limitador. As telas só enviam comandos.

## Regras

- Um pulo com o deck tocando mantém a batida: anda um número inteiro de tempos quando há grid.
- FX entram depois do volume: ao baixar o fader, a cauda do eco continua.
- Sugestões de cue nunca substituem um cue da pessoa.
- A gravação não pode atrasar o som.

## Em que prestar atenção na revisão

- Loop perto do fim da música, ou menor que o trecho já preparado.
- Cue ou loop em música sem BPM.
- Trocar de música com loop ou FX ligado.
- Gravação longa: memória e o limite de 4 GB do WAV.
- Atalhos de teclado enquanto se digita em um campo.

## Tarefas

- [x] 1. Linha do tempo: `Jump`, `SetLoop`, `ClearLoop`, sync sem silêncio. Testes em `crates/engine/tests/timeline.rs`.
- [x] 2. Canal: `SetEq`, `SetFilter`, `SetFx`, `SetFxAmount`, limitador, medidores. Testes em `crates/engine/tests/channel.rs`.
- [x] 3. Protocolo e telas do mixer: EQ, filtro, ganho, medidores, FX.
- [x] 4. Cues (8 por música, salvos na biblioteca), sugestões a partir da onda e do grid, loops de 1/2 a 32 tempos.
- [x] 5. Gravação em WAV com tracklist.
- [x] 6. Teclado, modo palco e trava.
- [x] 7. Suítes, teste de 10 minutos, link atualizado.

## Resultados e decisões

- Teste de 10 minutos com dois decks, a -8% e +8%: passou, com 3 prazos perdidos e nenhum atraso.
- EQ e filtro somam cerca de 10% ao processamento; com um efeito em cada deck, cerca de 30%. O teste de 10 minutos não usa efeitos.
- Sync volta à pausa curta só quando muda o tamanho do passo do motor (tom muito acima do original).
- A gravação fica na aba até ser baixada, com limite de 6 horas. Fechar a aba antes disso a perde.
- Só conta como tocada a música que se ouve: com o fader fechado, ela não entra no histórico nem na tracklist.
- Ainda não há como renomear um cue.
- Som e efeitos não foram ouvidos por ninguém; os testes de som ficaram para o fim, a pedido.
