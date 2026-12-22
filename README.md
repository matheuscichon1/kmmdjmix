# kmmdjmix

Ambiente web para mixar, criar sets e ajustar tracks para shows.

**Hoje:** biblioteca com BPM e tom, dois decks com cues, loops e efeitos, mixer,
gravação, montagem e exportação de sets, edição de tracks, envio para o rekordbox
e controladoras MIDI com modo aprender. O que cada etapa entrega está em `docs/superpowers/`.

As músicas são abertas no seu navegador e não saem do computador.

## Rodar

Você precisa de [Node.js](https://nodejs.org) 22 ou mais novo e do
[Rust](https://rustup.rs). No Chrome ou no Edge:

```sh
cd web
npm install
npm run dev
```

Abra o endereço que aparecer no terminal, normalmente http://localhost:5173.

## Testar

```sh
cargo test --release        # motor de áudio
cd web
npm test                    # funções da página
npx playwright install chromium   # só na primeira vez
npm run e2e                 # página inteira, no navegador
npm run e2e:soak            # dois decks tocando por 10 minutos
```

## Organização

- `crates/engine`: motor de áudio em Rust, sem nada de navegador
- `crates/engine-wasm`: liga o motor ao navegador
- `web`: a página
