'use client';

import React, { useMemo } from 'react';

export interface MotionRevealTextProps {
  text: string;
  className?: string;
  staggerMs?: number;
  durationMs?: number;
  revealOnHover?: boolean;
  animateOnMount?: boolean;
}

/**
 * Splits text safely using Unicode Grapheme Segmenter so Tamil and complex scripts
 * are treated as complete character clusters rather than broken combining marks.
 */
const getGraphemes = (str: string): string[] => {
  if (!str) return [];
  if (typeof Intl !== 'undefined' && (Intl as any).Segmenter) {
    const segmenter = new (Intl as any).Segmenter(undefined, { granularity: 'grapheme' });
    return Array.from(segmenter.segment(str), (s: any) => s.segment);
  }
  return Array.from(str);
};

/**
 * MotionRevealText Component
 * Features a high-performance, GPU-accelerated motion text roll & reveal design.
 * On hover (or parent .group:hover), each letter/grapheme slides up while a duplicate
 * rolls in from below with a staggered delay curve.
 * Fully supports Tamil graphemes without splitting vowel markers.
 */
export const MotionRevealText: React.FC<MotionRevealTextProps> = ({
  text,
  className = '',
  staggerMs = 20,
  durationMs = 280,
  revealOnHover = true,
}) => {
  const graphemes = useMemo(() => getGraphemes(text), [text]);

  if (!graphemes.length) {
    return <span className={className}>{text}</span>;
  }

  return (
    <span
      className={`relative inline-flex items-center overflow-hidden leading-tight select-none ${className}`}
      aria-label={text}
    >
      {graphemes.map((char, index) => {
        const isSpace = char === ' ' || char === '\u00A0';

        if (isSpace) {
          return (
            <span key={index} className="inline-block w-[0.28em] whitespace-pre">
              &nbsp;
            </span>
          );
        }

        const delay = `${index * staggerMs}ms`;
        const duration = `${durationMs}ms`;

        return (
          <span
            key={index}
            className="relative inline-block overflow-hidden h-[1.35em] leading-[1.35em] pointer-events-none"
            aria-hidden="true"
          >
            {/* Primary Letter (moves up on hover) */}
            <span
              className={`block will-change-transform leading-[1.35em] ${
                revealOnHover
                  ? 'transition-transform ease-[cubic-bezier(0.33,1,0.68,1)] group-hover:-translate-y-full group-focus-visible:-translate-y-full hover:-translate-y-full'
                  : ''
              }`}
              style={{
                transitionDuration: duration,
                transitionDelay: delay,
              }}
            >
              {char}
            </span>

            {/* Revealed Duplicate Letter (rolls in from bottom on hover) */}
            <span
              className={`absolute inset-0 block will-change-transform leading-[1.35em] translate-y-full ${
                revealOnHover
                  ? 'transition-transform ease-[cubic-bezier(0.33,1,0.68,1)] group-hover:translate-y-0 group-focus-visible:translate-y-0 hover:translate-y-0'
                  : ''
              }`}
              style={{
                transitionDuration: duration,
                transitionDelay: delay,
              }}
            >
              {char}
            </span>
          </span>
        );
      })}
    </span>
  );
};

export default MotionRevealText;
