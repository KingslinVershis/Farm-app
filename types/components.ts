import type * as React from 'react';

export interface AppShellProps {
  children: React.ReactNode;
}

export interface TopbarProps {
  onOpenMobileMenu?: () => void;
}
