"use client";

import confetti from "canvas-confetti";

export function winConfetti() {
  const colors = ["#00f08a", "#ffffff", "#ffc940", "#7cffc4"];
  const end = Date.now() + 900;
  confetti({ particleCount: 90, spread: 80, startVelocity: 45, origin: { y: 0.65 }, colors });
  (function frame() {
    confetti({ particleCount: 4, angle: 60, spread: 55, origin: { x: 0, y: 0.7 }, colors });
    confetti({ particleCount: 4, angle: 120, spread: 55, origin: { x: 1, y: 0.7 }, colors });
    if (Date.now() < end) requestAnimationFrame(frame);
  })();
}
