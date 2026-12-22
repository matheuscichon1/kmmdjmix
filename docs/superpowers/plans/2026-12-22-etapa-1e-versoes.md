# Etapa 1E: versões de uma música

**Spec:** `docs/superpowers/specs/2026-12-22-etapa-1-preparo-design.md`, "Ajustar uma track"

**Objetivo:** cortar, repetir e ajustar uma música, usar o resultado nos decks e nos sets e exportá-lo, sem mexer no original.

## Decisões

- Edit rápido e ajuste de track são a mesma tela. O resultado é uma **versão**: uma nova linha na lista, com o som já pronto. A música original continua como estava. A spec previa ajustes que valem para a própria track em todo lugar; com a versão pronta, decks, sets e exportação não precisam saber de ajustes, e dá para ter várias versões da mesma música.
- `Track.version` guarda as instruções (trechos do original, fades, ganho, BPM, semitons). Elas vão no backup; o som não. O som fica no IndexedDB (`versions`) e pode ser refeito a partir do original.
- Cortes e repetições andam em compassos inteiros, para a batida nunca pular. Cada emenda tem 5 ms de crossfade.
- O som é feito num Worker, com o mesmo motor dos decks. WAV de 24 bits, 48 kHz. Aumentar o volume para em -1 dB de pico.
- Uma versão tem até 20 minutos, o limite dos decks.

## Tarefas

- [x] `web/src/version/pieces.ts`, `version.ts`: trechos, emendas, fades, onda, BPM, tom e cues da versão
- [x] `render.ts`, `version.worker.ts`, `make.ts`: fazer o som
- [x] Biblioteca: `saveVersion`, guardar o som, backup
- [x] `VersionDialog.tsx`, `VersionWave.tsx`, `preview.ts`: a tela
- [x] Testes no navegador, telas em 1280, 1920 e 800
- [x] Teste de resistência do som, comparado com a 1C
- [x] Medir se separar vocal cabe no navegador

## Separar vocal

Resultado: **não entra na etapa 1.** Medido em 22/12/2026, no Chromium, em 4 processadores virtuais e sem placa de vídeo, com o HTDemucs (ONNX, 174 MB):

| | 4 threads | 1 thread |
|---|---|---|
| Um pedaço de 7,8 s | 13,4 s | 36,4 s |
| Música de 5 minutos (estimativa, pedaços a cada 5,85 s) | 11 min | 31 min |
| Memória do navegador | 2,7 GB | 2,7 GB |

Uma página dentro de outra, como o link de teste, costuma ter só 1 thread. Os pesos do HTDemucs são só para pesquisa, então ele não poderia ir no app de qualquer forma. Dos modelos com licença livre, o SCNet é ainda mais lento no navegador e o Open-Unmix é mais rápido, com qualidade menor (números publicados pelo pacote `@audio/neural-separate`, não medidos aqui). Vale tentar de novo no programa instalado (etapa 4), que pode usar a placa de vídeo.

## Cortes no som, 1C contra 1D

Rodadas de 3 minutos na mesma máquina, dois decks a -8% e +8%. Cortes: 1C: 0, 14 e 0; 1D: 4 e 3; 1D com o ajuste em `core.ts` (não criar uma vista da memória a cada bloco): 0 e 1. A variação da máquina é maior que a diferença entre as versões, então o ganho do ajuste é provável, não provado.
