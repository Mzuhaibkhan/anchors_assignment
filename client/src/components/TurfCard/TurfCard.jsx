import styles from './TurfCard.module.css';
import { Link } from 'react-router-dom';
import { formatINR } from '../../utils/format';
import Button from '../Button/Button';

export default function TurfCard({ turf, currentUserId }) {
  const id = turf._id || turf.id;
  const isOwner =
    currentUserId && turf.owner && turf.owner.toString() === currentUserId;

  return (
    <article className={styles.card}>
      <div>
        <div className={styles.top}>
          <span className={styles.sportBadge}>{turf.sport}</span>
          {typeof turf.distanceKm === 'number' ? (
            <span className={styles.distBadge}>
              {turf.distanceKm.toFixed(1)} km away
            </span>
          ) : (
            <span className="mono sm">
              {turf.openTime}–{turf.closeTime}
            </span>
          )}
        </div>

        <div className={styles.body} style={{ marginTop: '1rem' }}>
          <h6 className={styles.title}>{turf.name}</h6>
          <p className={styles.address}>{turf.address}</p>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
        <div className={styles.meta}>
          <span className={styles.price}>
            {formatINR(turf.pricePerHourPaise)}
            <span className="mono sm" style={{ opacity: 0.65 }}>
              {' '}
              / hr
            </span>
          </span>
          <span className="mono sm">
            {turf.openTime} – {turf.closeTime}
          </span>
        </div>

        <div className={styles.actions}>
          <Button
            variant="primary"
            compact
            to={`/turfs/${id}`}
            className={styles.viewBtn}
          >
            View slots
          </Button>
          {isOwner ? (
            <Link to={`/turfs/${id}/edit`} className={styles.editLink}>
              Edit
            </Link>
          ) : null}
        </div>
      </div>
    </article>
  );
}
