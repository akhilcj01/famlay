"use client";

import { motion } from "framer-motion";
import { useState } from "react";
import { cn } from "@/lib/util";

export const EMOJIS = ["😎", "🔥", "🦈", "🎯", "🐐", "👑", "🦁", "🐺", "🦅", "🐉", "⚡", "💎", "🚀", "🎮", "🏀", "⚽", "🃏", "🍀", "👻", "🤠", "🥷", "🧠", "🍕", "🌶️"];

export function EmojiPicker({ name, initial = "😎", options = EMOJIS }: { name: string; initial?: string; options?: string[] }) {
  const [v, setV] = useState(initial);
  return (
    <div className="mt-2 grid grid-cols-8 gap-1.5">
      <input type="hidden" name={name} value={v} />
      {options.map((e) => (
        <motion.button
          type="button"
          key={e}
          whileTap={{ scale: 0.85 }}
          onClick={() => setV(e)}
          className={cn("grid aspect-square place-items-center rounded-xl text-xl transition", v === e ? "bg-yes-dim ring-1 ring-yes" : "bg-panel-2 hover:bg-white/5")}
        >
          {e}
        </motion.button>
      ))}
    </div>
  );
}
