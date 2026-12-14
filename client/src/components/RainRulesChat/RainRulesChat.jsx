import styles from './RainRulesChat.module.css';
import Copy from '../Copy/Copy';

const RULES = [
  {
    q: 'Cancelled 24 hours or more before kick-off?',
    a: '100% refund (EARLY_CANCEL). Whether it rains or shines, cancelling at least 24h00m ahead returns the full price in exact paise.',
  },
  {
    q: 'Less than 24h left, and rain probability is 60% or higher?',
    a: '100% rain-check refund (RAIN_CHECK). Our server checks live Open-Meteo forecasts (with stale-cache and booking-snapshot fallback) so wet matches never cost you.',
  },
  {
    q: 'Less than 24h left, and weather is dry or forecast unavailable?',
    a: '50% refund (LATE_CANCEL). Half the snapshotted booking price returns cleanly, and the exact reason is explained before you confirm.',
  },
  {
    q: 'What if the slot has already started?',
    a: 'Not cancellable (409 SLOT_STARTED). Once slotStart <= server now, atomic database guards block late refunds.',
  },
];

export default function RainRulesChat() {
  return (
    <section className={styles.faq}>
      <div className={`container ${styles.inner}`}>
        <div className={styles.header}>
          <Copy variant="flicker">
            <p className={`mono sm ${styles.label}`}>
              <span className={styles.bullet} aria-hidden="true" />
              Refund Protocol
            </p>
          </Copy>
          <Copy>
            <h4>Transparent cancellation rules, verified on the server.</h4>
          </Copy>
        </div>

        <div className={styles.list}>
          {RULES.map((item) => (
            <div key={item.q} className={styles.item}>
              <div className={`${styles.row} ${styles.questionSlot}`}>
                <div className={`${styles.message} ${styles.question}`}>
                  <p className="md">{item.q}</p>
                </div>
              </div>
              <div className={`${styles.row} ${styles.answerSlot}`}>
                <div className={`${styles.message} ${styles.answer}`}>
                  <p>{item.a}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
