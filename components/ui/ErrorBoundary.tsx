'use client';

import React from 'react';
import { debugLog } from '@/lib/debug/log';
import { noteCrash } from '@/lib/recovery';

interface Props {
  children: React.ReactNode;
  /** What to show instead of the crashed part. Gets a retry callback. */
  fallback: (retry: () => void, error: Error) => React.ReactNode;
  /** Name for the debug log and the console. */
  label: string;
}

interface State {
  error: Error | null;
}

/**
 * Stage 6.5: one broken part never blanks the whole TV. A React error inside it shows
 * the fallback instead (a "something broke" card for a game screen, a flat wheel for
 * the 3D roulette wheel), and the rest of the evening keeps working.
 */
export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    noteCrash(this.props.label, error);
    debugLog(`ErrorBoundary ${this.props.label}: ${error.message}`);
    console.error(`[${this.props.label}]`, error, info.componentStack);
  }

  retry = () => this.setState({ error: null });

  render() {
    if (this.state.error) return this.props.fallback(this.retry, this.state.error);
    return this.props.children;
  }
}

/** For what only decorates the screen: if it breaks it is simply not there. */
export const Extra = ({ name, children }: { name: string; children: React.ReactNode }) => (
  <ErrorBoundary label={name} fallback={() => null}>
    {children}
  </ErrorBoundary>
);
