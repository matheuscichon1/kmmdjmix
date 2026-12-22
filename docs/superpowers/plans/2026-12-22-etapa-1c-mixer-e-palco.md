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
- [ ] 3. Protocolo e telas do mixer: EQ, filtro, ganho, medidores, FX.
- [ ] 4. Cues (8 por música, salvos na biblioteca), sugestões a partir da onda e do grid, loops de 1/2 a 32 tempos.
- [ ] 5. Gravação em WAV com tracklist.
- [ ] 6. Teclado, modo palco e trava.
- [ ] 7. Suítes, teste de 10 minutos, link atualizado.
