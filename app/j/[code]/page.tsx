import { QrJoinClient } from './QrJoinClient';

/**
 * Static export requires at least one static param for `/j/[code]`.
 * `vercel.json` rewrites `/j/:code` -> `/j/join/index.html`, and the client component
 * reads the actual room code from `window.location.pathname`.
 */
export function generateStaticParams() {
  return [{ code: 'join' }];
}

export default function QrJoinPage({ params }: { params: { code: string } }) {
  return <QrJoinClient fallbackCode={params.code} />;
}
