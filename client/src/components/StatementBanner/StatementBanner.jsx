import styles from './StatementBanner.module.css';
import DitherImage from '../DitherImage/DitherImage';
import Copy from '../Copy/Copy';

export default function StatementBanner({
  copyTopLeft = 'Forecasts change fast. Your booking guarantee should not.',
  copyBottomRight = 'Rain checks calculated server-side with transparent rules.',
}) {
  return (
    <section className={styles.statementBanner}>
      <div className={styles.bg}>
        <DitherImage src="/images/statement.jpg" alt="" />
      </div>
      <div className={`container ${styles.content}`}>
        <Copy>
          <h5 className={styles.title}>{copyTopLeft}</h5>
        </Copy>
        <Copy>
          <h5 className={styles.copy}>{copyBottomRight}</h5>
        </Copy>
      </div>
    </section>
  );
}
