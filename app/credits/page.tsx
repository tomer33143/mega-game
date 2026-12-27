import Link from 'next/link';
import styles from './page.module.css';

const CREDITS: Array<[string, string]> = [
  ['גופנים', 'Heebo, Rubik ו-Noto Emoji (רישיון SIL Open Font License 1.1)'],
  ['דגלים', 'flag-icons (רישיון MIT)'],
  ['מפות', 'Natural Earth (נחלת הכלל), דרך world-atlas'],
  [
    'קוד פתוח',
    'Next.js, React, Three.js, PixiJS, Framer Motion, howler.js, Supabase, qrcode (רישיון MIT)',
  ],
  ['ציורים, מוזיקה וצלילים', 'נוצרו במיוחד למגה גיים'],
];

/** Small print, linked only from the bottom of the home page. */
export default function CreditsPage() {
  return (
    <main className={styles.main}>
      <h1>קרדיטים</h1>
      <dl>
        {CREDITS.map(([what, who]) => (
          <div key={what}>
            <dt>{what}</dt>
            <dd>{who}</dd>
          </div>
        ))}
      </dl>
      <p>
        <a href="/licenses.txt">נוסח הרישיונות המלא</a>
        {' · '}
        <Link href="/">חזרה</Link>
      </p>
    </main>
  );
}
