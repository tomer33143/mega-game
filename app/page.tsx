import Link from 'next/link';
import { Button } from '@/components/ui';
import styles from './page.module.css';

export default function HomePage() {
  return (
    <main className={styles.main}>
      <section className={styles.hero}>
        <span className={styles.badge}>קונסולת מסיבה • גרסת לובי v1</span>
        <h1 className={styles.title}>מגה גיים</h1>
        <p className={styles.subtitle}>
          הטלוויזיה היא הבמה המרכזית, והטלפונים של כולם הם השלטים. בחרו איך תרצו להתחבר:
        </p>
      </section>

      <section className={styles.grid} aria-label="בחירת מצב הפעלה">
        <div className={`${styles.choiceCard} ${styles.tvCard}`}>
          <div className={styles.cardHeader}>
            <span className={styles.icon} aria-hidden="true">
              📺
            </span>
            <h2 className={styles.cardTitle}>טלוויזיה</h2>
            <p className={styles.cardDesc}>
              פתחו חדר חדש על המסך הגדול, הציגו קוד ו-QR, ואספו את כל השחקנים ללובי.
            </p>
          </div>
          <Link href="/tv/">
            <Button variant="primary" size="xl" fullWidth>
              הפעלת מסך טלוויזיה
            </Button>
          </Link>
        </div>

        <div className={`${styles.choiceCard} ${styles.phoneCard}`}>
          <div className={styles.cardHeader}>
            <span className={styles.icon} aria-hidden="true">
              📱
            </span>
            <h2 className={styles.cardTitle}>טלפון</h2>
            <p className={styles.cardDesc}>
              הקלידו את קוד החדר בן 6 התווים, בחרו שם ואווטאר, והצטרפו מיד למשחק.
            </p>
          </div>
          <Link href="/play/">
            <Button variant="secondary" size="xl" fullWidth>
              הצטרפות כשחקן
            </Button>
          </Link>
        </div>
      </section>

      <p className={styles.footerHint}>
        טיפ: בטלפון אפשר גם לסרוק ישירות את קוד ה-QR שמופיע על מסך הטלוויזיה
      </p>
      <Link href="/credits/" className={styles.credits}>
        קרדיטים
      </Link>
    </main>
  );
}
