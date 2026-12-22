# kmmdjmix, etapa 2: levar para o rekordbox e o pendrive

**Para quê:** preparar no kmmdjmix e tocar em CDJ. O rekordbox grava o pendrive; o app entrega a ele tudo pronto.

## O que entrega

Um arquivo `rekordbox.xml`, que o rekordbox importa, com:

- título, artista, duração, BPM, tom (Am, F#m), energia e tags no comentário;
- grid: BPM e primeiro tempo do compasso;
- até 8 hot cues, com nome e cor, e loops salvos;
- os mesmos pontos como memory cues (opcional), para CDJs com poucos hot cues;
- cada set como playlist, na ordem, com memory cues "Entra" e "Sai" nos pontos do set.

Transições, EQ e mudança de BPM do set não passam: o rekordbox não tem onde guardá-las.

## Decisões

- **O arquivo aponta para as músicas; não as copia.** O navegador esconde o caminho das pastas, então a pessoa cola o caminho de cada uma, uma vez só. O app guarda.
- **Versões** só existem no navegador. O app as salva em uma pasta escolhida antes de exportar.
- **Loops salvos:** com um loop ligado, apertar um cue vazio guarda o loop. Apertar de novo pula para ele e o liga.
- **Cues sugeridos** entram também nas músicas que a pessoa não marcou (opcional).
- **MP3:** programas contam o começo do arquivo de formas diferentes, e cues podem chegar uns 26 ms fora. Há um ajuste em milissegundos, só para MP3, que começa em 0. O valor certo depende de um teste no rekordbox de quem usa.
- **BPM variável:** vai com um grid fixo e um aviso.

## Abordagens

1. **XML (escolhida):** formato documentado, funciona sem instalar nada.
2. Gravar o pendrive direto, sem rekordbox: formato fechado e sem documentação oficial; um erro só aparece no palco.
3. Escrever no banco do rekordbox: pode estragar a biblioteca de quem usa.

## Fora desta etapa

Importar bibliotecas (depende do programa de origem) e gravar no pendrive da Denon. O Engine DJ importa do rekordbox.

## Pronto quando

- Um leitor independente do formato lê o arquivo e devolve os mesmos valores.
- Quem encomendou importa no rekordbox, e grid e cues caem na batida.
