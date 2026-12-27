function buzz(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Silent fallback on unsupported devices/browsers
  }
}

export const haptics = {
  pickup: () => buzz(8),
  place: () => buzz(14),
  hold: () => buzz(10),
  invalid: () => buzz([14, 30, 14]),
  clear: (linesCleared: number) => {
    if (linesCleared >= 3) {
      buzz([18, 25, 28, 25, 18]);
    } else if (linesCleared === 2) {
      buzz([16, 22, 22]);
    } else {
      buzz(18);
    }
  },
  power: () => buzz([20, 25, 32]),
  zen: () => buzz([12, 35, 12]),
  gameOver: () => buzz([40, 40, 60]),
};
