// components/home/ShelfPinButton.jsx
// Pin / unpin button for shelf cards. Animation is IDENTICAL to FollowButton in HomeProductFeed.jsx
// (lift, drive down, settle, plus the impact ripple). The white disc + ring keeps it visible over any image.
//
// POSITIONING: `className` goes on an OUTER wrapper (e.g. "absolute right-2 top-2 z-20"). The button
// inside has its own `relative`, so the two never fight over `position` (that clash is what pushed
// the pin outside the card before).
// Render it as a SIBLING of the card's <Link>, never inside it.
import { motion, AnimatePresence } from "framer-motion";
import { Pin } from "lucide-react";

export default function ShelfPinButton({ pinned, onToggle, className = "" }) {
    return (
        <div className={className}>
            <motion.button
                type="button"
                aria-pressed={pinned}
                aria-label={pinned ? "Pinned. Tap to unpin" : "Pin this product to the top"}
                title={pinned ? "Tap to unpin" : "Pin to keep this product at the top of your feed"}
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); onToggle?.(); }}
                onKeyDown={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                className="relative inline-flex h-7 w-7 items-center justify-center rounded-full bg-white/95 p-0 shadow-[0_2px_8px_rgba(0,0,0,0.22)] ring-1 ring-black/10 outline-none transition-colors hover:bg-white focus-visible:ring-2 focus-visible:ring-[#de3207]"
            >
                {/* Impact ripple where the pin lands (only plays when pinned) */}
                <AnimatePresence>
                    {pinned && (
                        <motion.span
                            key="ripple"
                            className="pointer-events-none absolute rounded-full"
                            style={{ width: 6, height: 6, bottom: 6, background: "#000" }}
                            initial={{ opacity: 0.35, scale: 0.4 }}
                            animate={{ opacity: 0, scale: 3.2 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: 0.35, ease: "easeOut", delay: 0.12 }}
                        />
                    )}
                </AnimatePresence>

                <motion.span
                    className="flex items-center justify-center"
                    style={{ originX: 0.5, originY: 1 }}
                    initial={false}
                    animate={
                        pinned
                            ? {
                                rotate: [45, 20, 0, 0, 0],
                                y: [0, -7, 2.5, 0, 0],
                                x: [0, -1, 0, 0, 0],
                                scaleY: [1, 1.08, 0.86, 1.03, 1],
                                scaleX: [1, 0.96, 1.08, 0.99, 1],
                            }
                            : { rotate: 45, x: -5, y: -2, scaleY: 1, scaleX: 1 }
                    }
                    transition={
                        pinned
                            ? { duration: 0.42, times: [0, 0.3, 0.55, 0.78, 1], ease: "easeOut" }
                            : { type: "spring", stiffness: 500, damping: 30 }
                    }
                >
                    <Pin
                        className="h-4 w-4"
                        strokeWidth={2.4}
                        style={{ color: pinned ? "#FED813" : "#667077" }}
                        fill={pinned ? "#FED813" : "none"}
                    />
                </motion.span>
            </motion.button>
        </div>
    );
}