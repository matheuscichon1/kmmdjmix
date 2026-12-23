# kmmdjmix

Ambiente web para mixar, criar sets e ajustar tracks para shows.

**Hoje:** biblioteca com BPM e tom, dois decks com cues, loops e efeitos, mixer,
gravação, montagem e exportação de sets, edição de tracks, envio para o rekordbox,
controladoras MIDI com modo aprender, saída de fone e programa instalado. O que cada etapa entrega está em `docs/superpowers/`.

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

## Página de testes

O fluxo **Pages** monta a página e a guarda na branch `gh-pages`, para o GitHub Pages mostrar em
https://matheuscichon1.github.io/kmmdjmix/. A biblioteca fica no navegador de cada pessoa. Para shows, use o programa.

## Programa instalado

Funciona sem internet e em janela própria. Na primeira vez, `npm install` em `web` e em `desktop`.

```sh
cd desktop
npm start                   # abre o programa
npm run pack:win            # no Windows: instalador e ZIP em desktop/dist
npm run pack:mac            # no Mac: DMG e ZIP
npm run pack:win -- zip     # de outro sistema: só o ZIP para Windows
```

No GitHub, o fluxo **Windows** monta o instalador e testa o programa em um Windows a cada mudança em `desktop`.
Quando o número da versão em `desktop/package.json` muda, o instalador testado vira uma página pública em **Releases**.

O programa instalado procura uma versão nova ao abrir e avisa no alto da tela. Ele só baixa e instala quando você
pede, e não avisa com música tocando nem no modo palco. A versão do ZIP não se atualiza. A biblioteca continua.

O programa não tem assinatura digital, então o Windows e o macOS avisam na primeira abertura.

## Testar

```sh
cargo test --release        # motor de áudio
cd web
npm test                    # funções da página
npx playwright install chromium   # só na primeira vez
npm run e2e                 # página inteira, no navegador
npm run e2e:soak            # dois decks tocando por 10 minutos
npm run e2e:show            # um show de 1 hora, com 14 trocas de música
cd ../desktop && npm test   # programa instalado, sem internet
```

## Organização

- `crates/engine`: motor de áudio em Rust, sem nada de navegador
- `crates/engine-wasm`: liga o motor ao navegador
- `web`: a página
- `desktop`: o programa instalado, que mostra a mesma página
