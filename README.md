# CS-Advanced — Enhanced Shooter Demo

Esta versão amplia a demo original com:
- Balística com velocidade e "drop", spread dinâmico e recoil que aumenta ao atirar.
- Mapa com obstáculos (caixas) que servem de cobertura e bloqueiam balas e visão.
- HUD melhorado, sons procedurais para tiro, reload e acertos.
- Modo experimental em 1ª pessoa usando raycasting simples (render vertical slices).

## Como usar
1. Descompacte e coloque os arquivos no GitHub ou Netlify/Itch.io. Abra `index.html` em um servidor local ou publique para rodar no navegador.
2. Controles:
   - Mover: WASD
   - Mira: mouse (top-down) / mouse move controla rotação (FP)
   - Atirar: clique
   - Recarregar: R
   - Trocar arma: 1 / 2
   - Correr: Shift
   - Alternar modo: seletor no HUD (Top-down / 1ª Pessoa)
   - Ajuda: H

## Estrutura
```
cs-advanced/
├── index.html
├── style.css
└── js/
    └── game.js
```

MIT © 2025
