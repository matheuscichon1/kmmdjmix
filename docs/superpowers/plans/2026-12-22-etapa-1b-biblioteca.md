# Etapa 1B: biblioteca e análise

> Executar com superpowers:executing-plans, na mesma sessão. Testes primeiro.

**Objetivo:** abrir pastas ou arquivos, ler BPM, tom e volume de cada música, achar a próxima e guardar tudo entre visitas, sem servidor.

**Spec:** `docs/superpowers/specs/2026-12-22-etapa-1-preparo-design.md` (Biblioteca, Salvamento, funções 1, 8, 13 e 14).

## Regras

- O arquivo original só é lido. Nada sai do computador.
- A lista e os decks continuam utilizáveis durante a análise; ela nunca causa falha de áudio.
- BPM ou tom corrigido pela pessoa nunca é sobrescrito por uma análise.
- Textos em português. Camelot: 1A a 12B.

## Contratos

`crates/analysis`: `analyse(interleaved: &[f32], sample_rate: u32) -> Analysis { bpm, first_beat, steady, key: Option<u8>, key_confidence, lufs, true_peak }`. Tons 0 a 11 maiores a partir de Dó, 12 a 23 menores.

`web/src/library/types.ts`: `Track { id, name, title, artist, seconds, size, format, kbps, lossless, places, status, error?, bpm, firstBeat, steady, key, keySure, bpmChecked, keyChecked, lufs, peak, energy, tags, addedAt }`; `Place { folder, path, size, modified }`.

| Arquivo | Responsabilidade |
|---|---|
| `library/camelot.ts` | nomes, códigos, vizinhança, tom resultante |
| `library/suggest.ts` | nota e motivo de cada próxima música (1) |
| `library/check.ts` | conferência (13) |
| `library/fingerprint.ts` | identidade pelo conteúdo |
| `library/store.ts` | IndexedDB, versão 1 |
| `library/library.ts` | pastas, fila de análise, edições, histórico (14), backup |
| `audio/aiff.ts` | leitura de AIFF |
| `analysis/worker.ts` | análise fora da página e do áudio |

## Tarefas

- [x] **1. Análise em Rust.** Testes: BPM de 70 a 180 com erro até 0,05 (aceitando metade ou dobro) e batida até 10 ms; Lá menor e Dó maior; LUFS de um seno conhecido; silêncio não quebra; andamento que muda dá `steady = false`.
- [x] **2. Regras puras em TypeScript.** Camelot (12 vizinho do 1), faixa de BPM preferida, sugestão com motivo, conferência, AIFF.
- [x] **3. Guardar e abrir.** Pasta e arquivo soltos, mesma música em dois lugares vira uma, pasta ausente deixa a música em cinza, reabrir preserva tudo, backup e restauração.
- [x] **4. Tela.** Colunas BPM, tom, energia, tags; ordenar, filtrar, corrigir; "O que toco agora?"; volume igualado; tom resultante no deck; conferência; histórico.
- [ ] **5. Fechamento.** Todas as suítes, análise com deck tocando sem falhas, telas em 1280 e 1920, link atualizado.

## Foco da revisão

- Pendrive retirado durante a análise.
- Editar o BPM enquanto a análise da mesma música termina.
- Arquivo corrompido no meio de uma pasta grande.
- Biblioteca de milhares de músicas: rolagem e busca.
- Restaurar um backup de outra versão ou de outro programa.

## Decisões tomadas na construção

- **A leitura de BPM e tom espera enquanto um deck toca ou um show está aberto.** Em teste, ler músicas causou falhas de áudio. A exceção é a música que está em um deck, fora de show.
- **Só uma aba abre a biblioteca.** Duas sobrescreveriam as mudanças uma da outra.
- **Tabela própria em vez da do Astryx.** Com botões nas linhas, a do Astryx desenha todas: 5 mil músicas levavam 19 s.
- **A identidade inclui o final e o tamanho do som**, para que duas versões com o mesmo começo não virem uma.
- **Playlists não entraram.** As tags cobrem parte disso; os sets vêm na 1D.
