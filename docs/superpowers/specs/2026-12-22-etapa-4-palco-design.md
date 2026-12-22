# kmmdjmix, etapa 4: palco

**Para quê:** tocar um show com o app: preparar a próxima música no fone, sem internet e sem depender de uma aba do navegador.

## O que entrega

- **Fone:** botão **Fone** em cada deck, que vale mesmo com o volume em zero. Botões giratórios para o volume do fone e para dosar entre o fone e o que a pista ouve.
- **Saídas**, em uma tela própria, com som de teste em cada lado:
  1. *Placa com 4 saídas* (a maioria das controladoras): caixas em 1 e 2, fone em 3 e 4.
  2. *Cabo divisor*: caixas na esquerda, fone na direita, ambos em mono.
  3. *Duas saídas do computador*: caixas em uma, fone em outra. O fone atrasa um pouco.
- **Programa instalado:** o mesmo app em janela própria (Electron), com tudo dentro, inclusive o motor de áudio. Pergunta antes de fechar e não deixa a tela apagar.
- **Gravação que sobrevive a uma queda:** o que foi gravado vai para o disco a cada poucos segundos, e o app oferece recuperar.

## Abordagens para o programa instalado

- **Electron (escolhida):** leva o mesmo navegador em que tudo foi testado. Pastas, controladoras e áudio funcionam igual. É grande, com mais de 100 MB.
- **Tauri:** muito menor, mas no Mac usa o Safari, sem controladoras e sem abrir pastas. Seria preciso refazer essas partes.
- **Instalar pelo navegador:** leve, mas exige um endereço próprio e continua sendo uma aba.

## Limites

- O som passa pelo sistema, não por ASIO.
- O fone sai antes dos efeitos e depois do ganho, da equalização e do filtro.
- As saídas escolhidas ficam em cada computador, fora do backup.
- Sem assinatura digital, o Windows e o macOS avisam na primeira abertura.

## Pronto quando

- Testes mostram que o fone recebe só o que deve e que as caixas não mudam.
- O programa abre sem internet, lê e toca uma música.
- Quem encomendou toca uma hora com a própria placa, sem corte que se ouça.
