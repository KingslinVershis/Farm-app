'use client';

import React from 'react';
import GooeyNav, { type GooeyNavItem as BaseGooeyNavItem } from '@/components/reactbits/GooeyNav';
import { useTheme } from '@/components/providers/ThemeProvider';

export interface GooeyNavItem {
  key?: string;
  label: React.ReactNode;
  icon?: React.ReactNode;
  href?: string;
}

export interface GooeyTabNavProps {
  items: GooeyNavItem[];
  activeIndex: number;
  onChange: (index: number, item: GooeyNavItem) => void;
  className?: string;
  containerClassName?: string;
  sticky?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

/**
 * Common Tab Switch Design across the application (standardized from Settings Page GooeyNav).
 * Features:
 * - WebGL2 GooeyNav metaball pill transition with emerald active fill (#10b981) and white active ink.
 * - Framed glass capsule synced with light/dark theme.
 * - Fixed/static layout flow with flex-wrap (no sticky scroll or horizontal scrollbar).
 */
export const GooeyTabNav: React.FC<GooeyTabNavProps> = ({
  items,
  activeIndex,
  onChange,
  className = '',
  containerClassName = '',
  sticky = false,
  size = 'md',
}) => {
  const { theme } = useTheme();
  const isDark = theme !== 'light';

  const mappedItems: BaseGooeyNavItem[] = items;

  return (
    <div
      className={`${
        sticky ? 'sticky top-[54px] sm:top-[58px] lg:top-[62px] z-30' : 'relative z-10'
      } w-full sm:w-fit max-w-full select-none ${containerClassName}`.trim()}
    >
      <GooeyNav
        items={mappedItems}
        activeIndex={activeIndex}
        onChange={(idx, item) => onChange(idx, item as GooeyNavItem)}
        theme={isDark ? 'dark' : 'light'}
        color="#10b981"
        activeTextColor="#ffffff"
        colors={['#10b981', '#14b8a6', '#34d399', '#059669']}
        size={size}
        frame={true}
        animationTime={600}
        particleCount={15}
        timeVariance={300}
        spread={56}
        gooeyness={0.5}
        wobble={0.5}
        hoverEffect={true}
        className={className}
      />
    </div>
  );
};

export default GooeyTabNav;
