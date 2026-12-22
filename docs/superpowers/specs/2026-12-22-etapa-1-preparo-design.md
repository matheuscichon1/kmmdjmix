# kmmdjmix, etapa 1: preparo do set

Status: aprovado em 2026-12-22. Ampliado no mesmo dia com as 14 funções da seção
"Funções acrescentadas" **[pedido]**.

Marcação: **[pedido]** foi dito por quem encomendou; **[aprovado]** foi proposto e
aceito em conversa; **[decisão minha]** foi escolhido no desenho e pode ser vetado.

## Intenção

Um ambiente para mixar, criar sets e ajustar tracks para shows, usado tanto no
preparo quanto ao vivo **[pedido]**. Equipamentos esperados: Pioneer, Denon,
Traktor e controladoras mais baratas **[pedido]**.

O projeto tem quatro etapas **[aprovado]**, cada uma com seu próprio desenho:

1. **Preparo** (este documento)
2. Pendrive: exportação para o rekordbox
3. Controladoras: MIDI com modo "aprender", depois as da Traktor
4. Palco: programa instalado, saída de fone, uso sem internet, gravação

### Objetivo da etapa 1

Sair de uma pasta de músicas e chegar a um set montado, ouvido e exportado em
WAV, com as transições soando no arquivo como soaram no app.

### Fora da etapa 1

Rekordbox, MIDI/HID, saída de fone separada, contas e sincronização, streamings,
celular e tablet.

### Seria um fracasso se

- um arquivo original fosse alterado;
- o trabalho se perdesse ao fechar a aba;
- a exportação soasse diferente da prévia;
- BPM ou grid errados não pudessem ser corrigidos em segundos;
- as etapas 2 a 4 exigissem refazer o motor de áudio ou o modelo de dados.

## Abordagens

| | Troca |
|---|---|
| Só navegador | Rápido, mas frágil no palco |
| **Web primeiro, programa instalado depois** (escolhida) | Reaproveita telas e motor; o motor custa mais no início |
| Instalado desde o início | Melhor no palco, demora mais, não é web |

## O que a pessoa vê e faz

Duas telas, **Mixar** e **Set**. Na Mixar, decks no alto, mixer no centro e
biblioteca embaixo, como nos programas de DJ já consolidados **[pedido]**; isso
substitui a posição da biblioteca no esboço abaixo. Interface em português, tema
escuro **[decisão minha]**.

```
MIXAR                                   SET
┌ BIBLIOTECA ┬ DECK A ──┬ DECK B ──┐    ┌ BIBLIOTECA ┬ "Show sábado" 58:20 [Exportar]
│ busca      │ onda     │ onda     │    │ busca      │ ▶ ─────────|──────────────
│ BPM tom    │ cues loop│ cues loop│    │            │ [Track 1 ══╲      [Track 3
│ energia    ├ MIXER ───┴──────────┤    │            │        ╲══ Track 2 ══╲
│ tags       │ EQ filtro fader xf  │    │            │ ⚠ 1→2: 124→131 BPM
└────────────┴─────────────────────┘    └────────────┴ TRANSIÇÃO: tipo, compassos, BPM
```

O comportamento descrito nas seções abaixo é proposta minha, salvo as funções já
aprovadas em conversa (biblioteca, decks, mixer, ajuste, set e exportação).

### Biblioteca

- Escolher uma pasta ou arrastar arquivos. Formatos: MP3, WAV, FLAC, M4A/AAC, AIFF.
- Cada track é analisada em segundo plano: BPM, grid, tom (notação musical e
  Camelot), volume (LUFS) e forma de onda. A lista é utilizável durante a análise.
- Busca, ordenação e filtros por BPM, tom, energia e tags.
- Filtro "combinam com esta": mostra as tracks compatíveis no Camelot com a
  escolhida, com o efeito ao lado: mesmo tom "mantém", +1 "sobe", -1 "relaxa",
  troca de letra "muda o clima". O 12 e o 1 são vizinhos.
- Tom de leitura duvidosa aparece com "?" até ser corrigido ou confirmado.
- Energia: nota de 1 a 5, dada pela pessoa. Tags: livres.
- BPM e tom editáveis. No grid: marcar o primeiro tempo, deslocar, dobrar ou
  dividir o BPM, e bater o tempo (tap).
- O grid tem BPM constante. Tracks com andamento variável recebem um aviso.
- Arquivo com erro aparece na lista com o motivo e não interrompe os demais.
- Arquivo movido ou apagado aparece como "não encontrado" e pode ser religado,
  sem perder cues e ajustes.

### Mixar

- Dois decks: play/pause, cue, onda geral e ampliada, pitch (±8, ±16, ±50%),
  key lock, sync (tempo e fase), 8 hot cues, loops de 1/2 a 32 tempos.
- O deck mostra o tom resultante: muda com o pitch sem key lock e com a mudança
  de semitons, arredondado ao semitom mais próximo.
- Mixer: ganho, EQ de 3 bandas com corte total, filtro (passa-baixa/passa-alta),
  faders, crossfader, medidores de nível e limitador na saída geral.
- Atalhos de teclado para as ações principais.

### Ajustar uma track

Aberto a partir da biblioteca: início e fim, fade de entrada e saída, ganho com
botão "igualar volume" (padrão -14 LUFS, configurável; nunca passa de -1 dBTP),
BPM alvo sem alterar o tom e mudança de tom em semitons.

- O resultado é uma versão: uma nova linha na lista, usada nos decks e nos sets como
  qualquer música. Dá para ter várias versões da mesma música, e a original não muda.
- As instruções ficam guardadas com a versão e vão no backup. O som pode ser refeito a
  partir delas e do arquivo original, que só é lido.
- Num set, cada item pode ter início, fim e BPM próprios, sem afetar os outros sets.
- "Exportar WAV" salva a versão em um arquivo.

### Montar o set

- Vários sets salvos. Arrastar tracks para a linha do tempo e reordenar.
- No máximo duas tracks soam juntas.
- Transição entre vizinhas: ponto de saída, ponto de entrada, duração em
  compassos (0 a 64) e tipo: **corte**, **fade**, **troca de graves** ou **filtro**.
  Os pontos se prendem ao grid.
- Padrão ao soltar uma track: fade de 16 compassos nos trechos finais e iniciais,
  encurtado quando não couber.
- Tempo: na transição a track que entra segue o BPM da que sai. Depois, desliza
  até o próprio BPM no set em 16 compassos; a rampa pode ser desligada, e então a
  track segue no BPM da anterior.
- Avisos, nunca bloqueios: diferença de BPM acima de 6% e tons distantes no
  círculo Camelot (compatíveis: mesmo tom, relativo ou vizinho).
- Prévia de qualquer ponto e botão "ouvir a transição" (começa 8 compassos antes).
- Duração total sempre visível. Desfazer e refazer.

### Exportar o set

- WAV estéreo de 16 ou 24 bits, 44,1 ou 48 kHz, gravado direto no disco, com
  progresso e cancelamento.
- Tracklist em texto, com o horário de entrada, título e artista de cada track.
- Arquivos ausentes são listados antes de começar. Um cancelamento ou falta de
  espaço não deixa um arquivo parcial com aparência de pronto.

### Salvamento

- Salvamento automático no navegador a cada mudança.
- Backup manual em um arquivo (biblioteca, cues, ajustes e sets, sem o áudio) e
  restauração. O app lembra de fazê-lo após 7 dias com mudanças sem backup.

## Funções acrescentadas

Todas **[pedido]**; o comportamento descrito é **[decisão minha]**. Nenhuma usa
servidor.

| # | Função | Comportamento | Entrega |
|---|---|---|---|
| 1 | O que toco agora? | Ordena a biblioteca pelo que combina com um deck (tom, BPM, energia) e diz o motivo | 1B |
| 8 | Volume igualado | Ganho por track até -14 LUFS, sem passar de -1 dBTP; pode ser desligado | 1B |
| 13 | Conferência | Lista arquivo ausente, repetido, com erro ou de baixa qualidade, e BPM ou tom por conferir | 1B |
| 14 | Histórico | Grava o que tocou só enquanto um show está aberto, com nome da casa e horário | 1B |
| 6 | Cues automáticos | Sugere intro, quebra, drop e final; a pessoa corrige | 1C |
| 10 | Gravar a mixagem | WAV da saída geral, com tracklist e horários | 1C |
| 11 | FX | Eco, reverb e filtro no tempo da música | 1C |
| 12 | Modo palco | Letras grandes, e trava contra cliques acidentais | 1C |
| 2 | Curva do set | Energia e BPM do começo ao fim | 1D |
| 3 | Set por duração | Propõe uma ordem para uma duração e faixa de BPM | 1D |
| 4 | Ensaio de transições | Toca só as passagens | 1D |
| 5 | Plano B | Até três alternativas por posição do set | 1D |
| 7 | Edit rápido | Estender, cortar ou repetir compassos e exportar | 1E |
| 9 | Vocal e instrumental | Só entra se um teste mostrar que cabe no navegador | 1E |

## Limites

- Chrome ou Edge no computador. É onde o acesso a pastas funciona sem copiar as
  músicas; outros navegadores recebem uma mensagem clara.
- Ao reabrir, o navegador pode pedir um clique para liberar a pasta de novo.
- Tracks de até 20 minutos: o áudio é aberto inteiro na memória.
- Nenhuma música sai do computador. Sem login e sem servidor.

## Como é feito [decisão minha]

- **Telas:** React, TypeScript e Vite. Site estático.
- **Motor de áudio:** Rust, compilado para WebAssembly e executado em um
  AudioWorklet. Na etapa 4 o mesmo código roda nativamente. Não conhece navegador
  nem telas: recebe comandos e áudio decodificado, devolve amostras e estado.
- **Um só motor para prévia e exportação.** A exportação o executa fora do tempo
  real, em um Worker.
- **Análise:** também em Rust, em Workers.
- **Dados:** IndexedDB, com versão de esquema e migrações. Posições em segundos,
  nunca em pixels ou amostras. Cues, loops e grid guardam o necessário para o
  rekordbox (etapa 2): posição, cor, nome, BPM e primeiro tempo do compasso.
- **Comandos:** botões e teclado disparam as mesmas ações nomeadas, para o MIDI
  (etapa 3) se ligar a elas.
- **Dependências:** licenças permissivas ou de copyleft por arquivo (MPL). Sem
  GPL/AGPL, para não limitar o futuro do projeto.

### Riscos, na ordem em que devem ser testados

1. **Mudança de tempo sem alterar o tom.** Comparar bibliotecas MIT dentro do
   AudioWorklet antes de construir o resto. Candidatas: Signalsmith Stretch (C++)
   e o crate `timestretch`. Passa se dois decks com key lock tocarem 10 minutos
   sem falhas e o resultado soar aceitável, em ±8%, para quem encomendou.
2. **Precisão de BPM e tom.** Correção manual rápida é a rede de segurança.
3. **Decodificação.** O atraso inicial de MP3 varia por decodificador e pode
   deslocar cues na etapa 2. Registrar o decodificador usado em cada análise.
   AIFF precisa de leitor próprio, porque o Chrome não o abre.

## Pronto quando

- Com sinais de teste de BPM conhecido (70 a 180), o erro de BPM fica em até 0,05
  e o do grid em até 10 ms.
- Dois decks em sync ficam a menos de 5 ms um do outro após 5 minutos.
- A mesma passagem, na prévia e na exportação com a mesma taxa de amostragem,
  difere em no máximo -60 dB.
- Fechar e reabrir a aba preserva biblioteca, cues, ajustes e sets.
- Um set de 1 hora exporta sem erro, com a duração prevista.
- Os arquivos originais têm o mesmo hash antes e depois de todo o fluxo.
- Um teste automatizado no navegador percorre: importar, analisar, montar,
  ajustar a transição e exportar.
- Quem encomendou monta um set com as próprias músicas e aprova o som.

## A cargo de quem constrói

Algoritmos de análise, curvas de EQ e fade, organização do código, atalhos
específicos e detalhes visuais. A hospedagem é decidida ao fim da etapa; até lá
o app roda localmente.
