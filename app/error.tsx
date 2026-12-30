'use client';

import { Recovery } from '@/components/recovery/Recovery';

export default function PageError({ error, reset }: { error: Error; reset: () => void }) {
  return <Recovery error={error} reset={reset} />;
}
