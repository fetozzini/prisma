# PRISMA — Puzzle Tático 8x8

Uma versão evoluída, responsiva, offline e **zero anúncios** de Block Blast construída com **Vite**, **TypeScript**, **HTML5 Canvas 2D** e **PWA**.

## Recursos

- **Tabuleiro 8x8 com Smart RNG:** a cada rodada de 3 peças (formas `1x1` a `1x5`, `2x2`, `3x3`, `L`, `J`, `T`, `Z`, `S` e diagonais curtas), o gerador garante que pelo menos 1 peça possua encaixe válido enquanto houver espaço no grid.
- **Multi-Clear & Combo:** limpezas simultâneas de linhas e colunas e sequências consecutivas multiplicam os pontos com textos flutuantes (`DUPLO!`, `TRIPLO!`, `COMBO x3!`, `TABULEIRO LIMPO!`).
- **Slot de Reserva (`RESERVA`):** guarde ou troque 1 peça por rodada de 3 peças.
- **Barra de Energia & Poderes:** encha a barra limpando linhas para escolher entre:
  - **Girar (90°):** rotaciona qualquer peça disponível na bandeja ou reserva (sem gastar energia em peças simétricas).
  - **Pulso 3x3:** limpa uma área 3x3 em qualquer região do tabuleiro.
- **Dois Modos:**
  - **Clássico:** infinito com recorde salvo no `localStorage`.
  - **Zen:** sem Game Over — se ficar sem jogadas, ativa a **Brisa Zen** limpando linhas automaticamente e zerando o combo.
- **Ergonomia Mobile:** touch offset (`-75px`) ao arrastar no toque com escala suave para o tamanho exato das células, ghost preview inteligente que ilumina as linhas/colunas prestes a limpar e auto-save contínuo.
- **4 Temas Instantâneos:** **Neon Dark**, **Minimal Light**, **Madeira** e **Pastel**.
- **Áudio Procedural & Háptica:** sons estilo marimba/kalimba via Web Audio API (sem arquivos MP3 externos) e vibração leve opcional via `navigator.vibrate`.
- **PWA 100% Offline:** `manifest.webmanifest`, ícones SVG/PNG e Service Worker via Workbox (`vite-plugin-pwa`).

## Scripts

```bash
npm install
npm run dev      # Servidor local de desenvolvimento
npm test         # Testes unitários (Vitest)
npm run build    # Checagem TypeScript + build de produção PWA
npm run preview  # Pré-visualizar o build gerado em dist/
```

## Deploy

Publicado automaticamente no GitHub Pages via `.github/workflows/deploy.yml` a cada push na branch `main`.
