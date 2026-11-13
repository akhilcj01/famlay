/** Motion tokens (team/design/DIRECTION.md §2.5) for Framer Motion. Mirrors the CSS vars in globals.css. */
export const EASE_OUT = [0.23, 1, 0.32, 1] as const;
export const EASE_IN_OUT = [0.77, 0, 0.175, 1] as const;
export const EASE_IN = [0.5, 0, 0.75, 0] as const;

export const DUR = { 1: 0.12, 2: 0.18, 3: 0.24, 4: 0.4, 5: 0.6 } as const;

export const SPRING_LOCK = { type: "spring", stiffness: 520, damping: 34 } as const;
export const SPRING_SHEET = { type: "spring", stiffness: 380, damping: 38 } as const;
