# kmmdjmix, etapa 3: controladoras

**Para quê:** mixar com as mãos, com a controladora que a pessoa já tem.

## O que entrega

- **Modo aprender:** escolha a função, mexa no controle. Serve para qualquer controladora MIDI. O app descobre sozinho se é botão, fader ou giratório, a resolução (7 ou 14 bits) e o sentido.
- **Mapa pronto:** DDJ-FLX4, montado com fontes que citam a lista do fabricante. O DDJ-400 usa o mesmo mapa. Nenhum foi testado com o aparelho.
- **Luzes:** tocar, cues, loop e FX acendem quando a controladora usa a mesma mensagem nos dois sentidos, o mais comum.
- O mapa de cada modelo fica salvo e volta sozinho quando ela é ligada.

## Decisões

- **Sem saltos:** um fader só passa a valer quando cruza o valor da tela. Senão, encostar nele depois de sincronizar mudaria o som de repente.
- **Botão CUE:** tocando, volta ao ponto e para. Parado, marca o ponto. Segurar para ouvir fica para depois.
- **Jog:** tocando, empurra ou segura a música. Parado, anda por ela. Sem scratch, que o motor de áudio não faz.
- **Durante a prévia de um set ou versão**, os botões não fazem nada. Os faders valem sempre.
- **A trava do modo palco** vale também para a controladora. Ela protege só o deck que o público ouve, conforme o volume e o crossfader.
- **Traktor S2 MK3 e S3:** têm um modo MIDI de fábrica (segurar o FLX esquerdo ao ligar o cabo) e usam o modo aprender. **S4 MK3:** não tem modo MIDI. Um leitor HID por modelo exige o aparelho para testar, então fica fora.
- **O link de teste bloqueia controladoras.** É preciso um endereço próprio ou rodar no computador.

## Pronto quando

- Uma controladora simulada toca, mixa, navega na lista e carrega músicas, e volta mapeada depois de recarregar.
- Quem encomendou mixa duas músicas só com a própria controladora.
