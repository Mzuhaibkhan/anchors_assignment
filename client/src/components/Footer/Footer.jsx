import styles from './Footer.module.css';
import { Link } from 'react-router-dom';
import DitherImage from '../DitherImage/DitherImage';

const LINKS = [
  { to: '/', label: 'Overview' },
  { to: '/turfs', label: 'Find a Turf' },
  { to: '/my-bookings', label: 'My Bookings' },
  { to: '/owner', label: 'Owner Console' },
  { to: '/turfs/new', label: 'List a Turf' },
  { to: '/login', label: 'Account' },
];

export default function Footer() {
  return (
    <footer className={styles.footer}>
      <div className={styles.footerBg} aria-hidden="true">
        <DitherImage
          src="/images/statement.jpg"
          alt=""
          darkColor="#0c3b2e"
          lightColor="#66cdaa"
        />
      </div>
      <div className={`container ${styles.footerInner}`}>
        <div className={styles.footerContent}>
          <nav className={styles.footerLinks} aria-label="Footer">
            {LINKS.map(({ to, label }) => (
              <Link key={to} to={to} className={styles.footerLink}>
                <h6>{label}</h6>
              </Link>
            ))}
          </nav>
          <div className={styles.footerMeta}>
            <p className="mono sm">Architecture &amp; Guarantees</p>
            <p>
              Double-booking prevention enforced by a partial unique index in
              MongoDB, fail-open Open-Meteo forecasts cached per location, and
              pure-function rain-check refunds calculated server-side in integer
              paise.
            </p>
          </div>
        </div>
        <div className={styles.footerHeader}>
          <h1 className={styles.footerWord}>TurfUp</h1>
          <h1 className={styles.footerWord}>Play</h1>
        </div>
      </div>
    </footer>
  );
}
