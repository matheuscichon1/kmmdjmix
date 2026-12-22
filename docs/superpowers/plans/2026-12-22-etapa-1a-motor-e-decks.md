# Etapa 1A: motor de áudio e dois decks. Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Uma página onde se carregam duas músicas, muda-se o BPM sem alterar o tom, sincronizam-se os decks e se julga de ouvido a qualidade do som.

**Architecture:** O motor é um crate Rust sem nada de navegador. Um segundo crate o expõe por funções C simples em WebAssembly, que um AudioWorklet chama a cada bloco de 128 amostras. A página React só envia comandos e mostra o estado.

**Tech Stack:** Rust 1.97, `timestretch` 0.17, WebAssembly com SIMD, React, TypeScript, Vite, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-22-etapa-1-preparo-design.md`

## Os quatro planos da etapa 1

Cada um entrega algo utilizável. Os três últimos são escritos quando o anterior terminar, porque dependem do que ele ensinar.

| Plano | Entrega |
|---|---|
| **1A (este)** | Motor, dois decks, sync, teste de ouvido |
| 1B | Biblioteca, análise (BPM, grid, tom, volume, onda), correção manual, Camelot, salvamento e backup |
| 1C | Tela Mixar completa (EQ, filtro, cues, loops, limitador, teclado) e ajuste de tracks |
| 1D | Set, transições, prévia, exportação em WAV e tracklist |

## O que já foi medido

Protótipo descartável, neste container, em Node com SIMD:

- `timestretch` compila para `wasm32-unknown-unknown` sem imports e sem mudanças.
- Um deck estéreo a 48 kHz: média de 0,31 ms por bloco e p99,9 abaixo de 1 ms com 4 unidades de trabalho por bloco. O bloco dura 2,67 ms. Com 4 unidades houve falta de áudio a +8%; por isso o plano usa 8.
- `RatioConstraint::PreserveDuration` manteve o andamento pedido (1,080000). O modo padrão, `PreservePitch`, o arredonda e faria os decks se afastarem.
- Para o 1B: a análise do mesmo crate errou no máximo 0,007 BPM em sinais sintéticos, mas leu 70 como 140 e 174 como 87. O 1B precisa de uma faixa de BPM preferida.

Falta provar no navegador real e com música real. É o que este plano faz.

## Global Constraints

- Licenças permissivas ou MPL. Sem GPL/AGPL.
- Chrome ou Edge no computador.
- Textos da interface em português; tema escuro.
- Posições em segundos nas interfaces públicas.
- O motor não conhece navegador nem telas.
- Nenhuma música sai do computador; o arquivo original só é lido.
- Durante `render`: sem alocação, sem trava, sem pânico.
- Tracks de até 20 minutos.

## Review Focus

1. Carregar uma track no deck B enquanto o A toca: o A não pode falhar (Tarefa 4).
2. Arquivo corrompido ou que não é áudio: mensagem em português, e o deck mantém a track anterior (Tarefa 4).
3. Sync sem BPM informado em um dos decks: nada muda no som, e o botão explica o motivo (Tarefas 2 e 4).
4. Arquivo mono: toca igual nos dois lados (Tarefa 3).
5. Seek antes do início ou depois do fim: limitado à track, sem pânico (Tarefa 1).

## Estrutura de arquivos

```
Cargo.toml                      workspace
.cargo/config.toml              simd128 para wasm32
crates/engine/src/lib.rs        exporta a API pública
crates/engine/src/deck.rs       uma track tocando: posição, tempo, tom
crates/engine/src/engine.rs     dois decks, comandos, sync, crossfader
crates/engine/tests/            testes de comportamento do motor
crates/engine-wasm/src/lib.rs   funções C para o worklet
web/src/audio/protocol.ts       tipos das mensagens
web/src/audio/engine.worklet.ts chama o WASM a cada bloco
web/src/audio/client.ts         EngineClient: usado pelas telas
web/src/audio/decode.ts         arquivo para estéreo intercalado
web/src/App.tsx, web/src/DeckPanel.tsx
web/e2e/                        testes no navegador
```

---

### Task 1: Deck que toca com tempo e tom independentes

**Files:**
- Create: `Cargo.toml`, `.gitignore`, `crates/engine/Cargo.toml`, `crates/engine/src/{lib,deck}.rs`
- Test: `crates/engine/tests/deck.rs`, `crates/engine/tests/common/mod.rs`

**Interfaces:**
- Produces:
```rust
pub enum RenderMode { Realtime, Offline }
pub struct Grid { pub bpm: f64, pub first_beat: f64 }        // segundos
impl Deck {
    pub fn new(sample_rate: u32, mode: RenderMode) -> Deck;
    pub fn begin_track(&mut self, frames: usize);            // reserva; para o deck
    pub fn push_samples(&mut self, interleaved: &[f32]);     // estéreo
    pub fn finish_track(&mut self);                          // pronto, posição 0
    pub fn play(&mut self); pub fn pause(&mut self);
    pub fn seek(&mut self, seconds: f64);
    pub fn set_tempo(&mut self, rate: f64);                  // 1.0 = original
    pub fn set_key_lock(&mut self, on: bool);
    pub fn set_semitones(&mut self, semitones: f64);
    pub fn position(&self) -> f64; pub fn duration(&self) -> f64;
    pub fn tempo(&self) -> f64; pub fn is_playing(&self) -> bool;
    pub fn underruns(&self) -> u32;
    pub fn render(&mut self, out: &mut [f32]);               // estéreo intercalado
}
```

Decisões:
- Uma `StreamSession` por deck, criada em `new` e nunca recriada. Usa `source_frames: None`, `Seekable`, `PreserveDuration` e taxa de entrada igual à de saída. Assim, carregar uma track não prepara nada na thread de áudio: é um `seek(0)`.
- O deck fornece silêncio após o fim do áudio e pausa quando `position() >= duration()`.
- `render` avança até ter 1024 quadros prontos. Em `Realtime`, no máximo 8 unidades por bloco de 128; em `Offline`, sem limite. Em falta de áudio, emite silêncio e soma um `underrun`.
- Key lock desligado: pitch = tempo × semitons. Ligado: pitch = semitons.
- Tempo limitado a 0,5 a 1,5; semitons a ±12.
- Seek, play e pause usam rampa de 5 ms para não estalar.
- Após um seek, a sessão pode precisar de vários blocos para voltar a ter áudio. Esses blocos são silêncio e não contam como `underrun`.

- [ ] **Step 1: Escrever os testes** em `tests/deck.rs`. `common` fornece `sine(hz, secs)`, `clicks(bpm, secs)`, `play_for(&mut Deck, secs) -> Vec<f32>` (blocos de 128), `dominant_hz(&[f32])` e `click_times(&[f32]) -> Vec<f64>`, a 48 kHz.

| Teste | Asserção |
|---|---|
| `key_lock_keeps_pitch` | seno de 440 Hz a 0,92 e a 1,08: frequência entre 438 e 442 |
| `without_key_lock_pitch_follows_tempo` | a 1,08: 475,2 ± 2 Hz |
| `semitones_shift_pitch` | +2 semitons, tempo 1: 493,9 ± 2 Hz |
| `tempo_moves_position` | a 1,08, após 60 s: posição entre 64,75 e 64,85 |
| `clicks_follow_tempo` | cliques a 120 BPM tocados a 1,05: intervalo médio de 60/126 s ± 0,5 ms |
| `seek_is_clamped` | `seek(-5.0)` dá 0; `seek(1e9)` dá a duração; `render` depois não falha |
| `stops_at_end` | track de 1 s: após 2 s, `is_playing()` é falso e a saída é silêncio |
| `render_without_track_is_silent` | 100 blocos zerados |
| `realtime_matches_offline` | mesma sequência com mudança de tempo aos 2 s: diferença abaixo de -60 dB |
| `no_clicks_on_pause_or_seek` | seno: salto máximo entre amostras vizinhas até 2× o do próprio seno |
| `new_track_replaces_old` | carregar 440 Hz e depois 880 Hz: só se ouve 880 |

- [ ] **Step 2: Rodar e ver falhar.** `cargo test --release -p kmm-engine --test deck`. Esperado: erro de compilação, `Deck` não existe.
- [ ] **Step 3: Implementar `Deck`** conforme a interface e as decisões.
- [ ] **Step 4: Rodar e ver passar.** Mesmo comando. Esperado: 11 testes ok.
- [ ] **Step 5: Commit** `Add single-deck audio engine with key lock`

### Task 2: Dois decks, sync e crossfader

**Files:**
- Create: `crates/engine/src/engine.rs`
- Modify: `crates/engine/src/lib.rs`
- Test: `crates/engine/tests/engine.rs`

**Interfaces:**
- Consumes: `Deck`, `Grid`, `RenderMode` da Task 1.
- Produces:
```rust
pub enum DeckId { A, B }
pub enum Command {
    Play(DeckId), Pause(DeckId), Seek(DeckId, f64), SetTempo(DeckId, f64),
    SetKeyLock(DeckId, bool), SetSemitones(DeckId, f64),
    SetGrid(DeckId, Option<Grid>), Sync(DeckId),
    SetGain(DeckId, f32), SetCrossfader(f32),                // -1 = A, 1 = B
}
pub enum CommandError { NoGrid, OutOfRange }
impl Engine {
    pub fn new(sample_rate: u32, mode: RenderMode) -> Engine;
    pub fn deck(&self, id: DeckId) -> &Deck;
    pub fn deck_mut(&mut self, id: DeckId) -> &mut Deck;
    pub fn apply(&mut self, command: Command) -> Result<(), CommandError>;
    pub fn render(&mut self, out: &mut [f32]);
}
```

Decisões:
- `Sync(d)` ajusta `d` ao outro deck, uma vez: iguala o BPM efetivo e move `d` para o tempo de compasso mais próximo em fase. Se o outro estiver parado, iguala só o BPM.
- Se a razão de BPM sair de 0,5 a 1,5, devolve `OutOfRange`. Não tenta dobrar nem dividir.
- O alvo da fase compensa os quadros que o deck leva para voltar a soar após o seek.
- Mudar o tempo do deck de referência depois do sync não arrasta o outro. O sync contínuo é do 1C.
- Crossfader de potência constante. Ganhos e crossfader com rampa de 5 ms. Ganho inicial 0,7. A saída é limitada a ±1; o limitador é do 1C.

- [ ] **Step 1: Escrever os testes**

| Teste | Asserção |
|---|---|
| `sync_matches_tempo` | A 124 BPM, B 128 BPM: tempo de B = 0,96875 ± 1e-6 |
| `sync_aligns_phase` | grids com `first_beat` de 0,10 e 0,37: cliques a menos de 5 ms após 2 s |
| `sync_holds_for_five_minutes` | os mesmos decks: menos de 5 ms aos 300 s, medido no áudio |
| `sync_without_grid_changes_nothing` | `Err(NoGrid)`; tempo e posição iguais aos de antes |
| `sync_out_of_range_changes_nothing` | 60 contra 170 BPM: `Err(OutOfRange)`; estado igual |
| `crossfader_ends_silence_other_deck` | em -1 só se ouve A; em 1 só B |
| `crossfader_center_is_minus_3_db` | cada deck a 0,707 ± 0,01 do nível nas pontas |
| `output_never_exceeds_one` | dois sinais em nível máximo e ganho 1: toda amostra em [-1, 1] |

- [ ] **Step 2: Rodar e ver falhar.** `cargo test --release -p kmm-engine --test engine`
- [ ] **Step 3: Implementar `Engine`.**
- [ ] **Step 4: Rodar e ver passar.** Esperado: 8 testes ok, e os 11 da Task 1 seguem ok.
- [ ] **Step 5: Commit** `Add two-deck engine with beat sync`

### Task 3: Motor tocando no navegador

**Files:**
- Create: `.cargo/config.toml`, `crates/engine-wasm/{Cargo.toml,src/lib.rs}`, `web/{package.json,tsconfig.json,vite.config.ts,index.html}`, `web/src/audio/{protocol,client,decode,engine.worklet}.ts`
- Test: `web/src/audio/decode.test.ts`, `web/e2e/engine.spec.ts`, `web/playwright.config.ts`

**Interfaces:**
- Consumes: `Engine` e `Command` da Task 2.
- Produces:
```ts
type DeckId = 'A' | 'B'
type Grid = { bpm: number; firstBeat: number }
type DeckState = { loaded: boolean; playing: boolean; position: number
                   duration: number; tempo: number; underruns: number }
type Command =
  | { type: 'play' | 'pause' | 'sync'; deck: DeckId }
  | { type: 'seek'; deck: DeckId; seconds: number }
  | { type: 'tempo'; deck: DeckId; rate: number }
  | { type: 'keyLock'; deck: DeckId; on: boolean }
  | { type: 'semitones'; deck: DeckId; value: number }
  | { type: 'grid'; deck: DeckId; grid: Grid | null }
  | { type: 'gain'; deck: DeckId; value: number }
  | { type: 'crossfader'; value: number }
class EngineClient {
  static create(): Promise<EngineClient>
  readonly context: AudioContext
  load(deck: DeckId, file: File): Promise<void>              // rejeita com DecodeError
  send(command: Command): Promise<'ok' | 'noGrid' | 'outOfRange'>
  onState(cb: (s: Record<DeckId, DeckState>) => void): () => void  // cerca de 30 por segundo
}
function toInterleavedStereo(buffer: AudioBuffer): Float32Array
```

Decisões:
- Exports C puros, sem wasm-bindgen, porque o worklet não tem `TextDecoder`.
- A página compila o módulo e o envia ao worklet em `processorOptions`.
- `decodeAudioData` já converte para a taxa do `AudioContext`. Mais de dois canais: usa os dois primeiros.
- O áudio vai ao worklet em pedaços de 1 segundo, para a cópia não atrasar os blocos. Só depois da decodificação completa o deck antigo é substituído.
- Track acima de 20 minutos é recusada com `DecodeError('tooLong')`; arquivo ilegível, com `DecodeError('unreadable')`.
- Scripts: `npm run build:wasm`, `dev`, `build`, `test`, `e2e`. `dev`, `build` e `e2e` executam `build:wasm` antes.

- [ ] **Step 1: Escrever os testes**

| Teste | Asserção |
|---|---|
| `mono becomes identical left and right` | [1, 2] vira [1, 1, 2, 2] |
| `stereo is interleaved` | E [1, 2] e D [3, 4] viram [1, 3, 2, 4] |
| e2e `plays a 44.1 kHz file` | WAV gerado de 10 s: após play e 2 s, posição entre 1,7 e 2,1; duração 10 ± 0,01; `underruns` 0 |
| e2e `loading B does not interrupt A` | A tocando a 1,08; carrega 5 minutos em B: `underruns` de A fica 0 e o relógio do contexto não atrasa mais de 50 ms em relação ao real |
| e2e `rejects a text file` | `load` rejeita com `unreadable`; a duração da track anterior permanece |

- [ ] **Step 2: Rodar e ver falhar.** `cd web && npm test` e `npm run e2e -- --trace off`
- [ ] **Step 3: Implementar** os exports, o worklet, `decode.ts` e `EngineClient`.
- [ ] **Step 4: Rodar e ver passar.** Mesmos comandos. Esperado: 2 unitários e 3 e2e ok.
- [ ] **Step 5: Commit** `Run the audio engine in an AudioWorklet`

### Task 4: Página de teste com os dois decks

**Files:**
- Create: `web/src/{main,App,DeckPanel}.tsx`, `web/src/styles.css`
- Modify: `README.md` (como rodar)
- Test: `web/e2e/decks.spec.ts`

**Interfaces:**
- Consumes: `EngineClient`, `DeckState`, `Command` da Task 3.

Cada deck tem: soltar ou escolher arquivo, nome, tempo decorrido e total, barra de posição clicável, Tocar/Pausar, velocidade de -8% a +8% em passos de 0,1, "Manter tom" (ligado por padrão), semitons, campo de BPM, "Marcar tempo 1 aqui" (usa a posição atual), Sincronizar e volume. Crossfader entre eles. É uma tela de teste, que o 1C substitui.

Textos fixos:
- Arquivo ilegível: "Não consegui abrir este arquivo. Tente MP3, WAV, FLAC ou M4A."
- Longo demais: "Esta track tem mais de 20 minutos, o limite atual."
- Sync sem grid: "Informe o BPM e marque o tempo 1 nos dois decks."
- Sync fora da faixa: "Os BPMs são distantes demais para sincronizar."
- Outro navegador (sem `showOpenFilePicker`): "Abra no Chrome ou no Edge, no computador."

- [ ] **Step 1: Escrever os testes e2e**

| Teste | Asserção |
|---|---|
| `loads, plays and changes speed` | arquivo, Tocar, velocidade +8,0%: o tempo decorrido avança 1,08 ± 0,05 por segundo |
| `sync explains missing BPM` | mensagem exata visível; a velocidade não muda |
| `sync aligns two decks` | 124 e 128 BPM: B mostra -3,1% |
| `bad file keeps previous track` | mensagem exata visível; o nome anterior permanece |
| `works with keyboard only` | Tab alcança todos os controles; Espaço no botão toca |

- [ ] **Step 2: Rodar e ver falhar.** `npm run e2e -- --trace off decks`
- [ ] **Step 3: Implementar a página.** Tirar uma captura e conferir em 1280 e 1920 de largura.
- [ ] **Step 4: Rodar e ver passar.** Todos os testes, Rust e web.
- [ ] **Step 5: Commit** `Add two-deck test page`

### Task 5: Teste de resistência e aprovação de ouvido

**Files:**
- Create: `web/e2e/soak.spec.ts`, `docs/resultados-1a.md`

- [ ] **Step 1: Escrever o teste** `two key-locked decks run for 10 minutes`: decks a 0,92 e 1,08, com `underruns` 0 nos dois e relógio do contexto a menos de 50 ms do real. Fica fora do `e2e` comum, em `npm run e2e:soak`.
- [ ] **Step 2: Rodar em segundo plano** e registrar os números em `docs/resultados-1a.md`.
- [ ] **Step 3: Commit** `Add ten-minute playback soak test`
- [ ] **Step 4: Teste de ouvido, por quem encomendou.** Com pelo menos três músicas próprias (uma com vocal, uma com bumbo forte, uma melódica), a -8, -4, +4 e +8%: a batida continua seca? O vocal soa natural? Há eco ou chiado?
- [ ] **Step 5: Decidir.** Aprovado: escrever o plano 1B. Reprovado: trocar a biblioteca por Signalsmith Stretch dentro de `deck.rs`, sem mudar a interface, e repetir esta tarefa.
