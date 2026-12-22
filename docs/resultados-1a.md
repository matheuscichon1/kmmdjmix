# Resultados: motor e decks (1A)

Medido em um computador de teste virtual com 4 núcleos, Chrome sem tela, dois decks com "Manter tom", um a -8% e outro a +8%.

| Medição | Antes | Depois |
|---|---|---|
| Reserva do motor vazia, em 10 min | 1 | 0 |
| Prazo perdido pelo navegador, em 160 s | 52 | 4 |

O teste de 10 minutos **passou, no limite**: 2 prazos perdidos e 0,048 s de atraso, para um máximo de 0,05 s. Antes da correção do ritmo eram 27 prazos perdidos e 0,8 s.

- **Reserva vazia:** tocar logo após carregar começava com a reserva incompleta. Agora o deck espera enchê-la.
- **Prazo perdido:** os dois decks faziam o trabalho pesado no mesmo bloco. Agora ele é distribuído, e o navegador tem cerca de 27 ms de folga em vez de 10.
- **O que resta:** um som de controle, que só gasta o mesmo processamento, também perdeu prazo (1 vez em 150 s, contra 4 do app). Parte vem da máquina de teste, mas falta medir em um computador real.
