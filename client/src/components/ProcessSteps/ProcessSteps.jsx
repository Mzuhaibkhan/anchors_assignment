import styles from './ProcessSteps.module.css';
import { useRef } from 'react';
import { Link } from 'react-router-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import { FiArrowRight } from 'react-icons/fi';
import Copy from '../Copy/Copy';

gsap.registerPlugin(ScrollTrigger, useGSAP);

const CARDS = [
  { index: '01', copy: 'Find a pitch near your GPS or area.' },
  { index: '02', copy: 'Pick an open hour with live rain odds.' },
  { index: '03', copy: 'Lock the slot for 5 minutes atomically.' },
];

export default function ProcessSteps() {
  const sectionRef = useRef(null);

  useGSAP(
    () => {
      const section = sectionRef.current;
      if (!section) return;
      const cards = gsap.utils.toArray(`.${styles.step}`, section);
      const last = cards[cards.length - 1];
      const stick = () => getComputedStyle(cards[0]).top;

      cards.forEach((card, index) => {
        const steps = cards.length - 1 - index;
        if (steps < 1) return;

        gsap.to(card, {
          scale: 1 - 0.08 * steps,
          y: () =>
            steps * -1.8 * (Math.min(window.innerWidth, window.innerHeight) / 100),
          ease: 'none',
          scrollTrigger: {
            trigger: card,
            start: () => `top ${stick()}`,
            endTrigger: last,
            end: () => `top ${stick()}`,
            scrub: true,
            invalidateOnRefresh: true,
          },
        });
      });
    },
    { scope: sectionRef },
  );

  return (
    <section className={styles.processSteps} ref={sectionRef}>
      <div className={`container ${styles.inner}`}>
        <div className={styles.list}>
          {CARDS.map(({ index, copy }, i) => (
            <article
              key={index}
              className={styles.step}
              style={{ zIndex: i + 1 }}
            >
              <div className={styles.face}>
                <p className="lg">{copy}</p>
                <h6 className={styles.index}>{index}</h6>
              </div>
            </article>
          ))}
          <Link
            to="/turfs"
            className={`${styles.step} ${styles.cta}`}
            style={{ zIndex: CARDS.length + 1 }}
          >
            <div className={styles.face}>
              <p className="lg">Play dry, or get 100% rain-check refund.</p>
              <span className={styles.arrow} aria-hidden="true">
                <FiArrowRight />
              </span>
            </div>
          </Link>
        </div>
        <Copy start="top 78%" trigger={`.${styles.processSteps}`}>
          <h5 className={styles.headline}>
            How a turf slot goes from free to game-on in four steps.
          </h5>
        </Copy>
      </div>
    </section>
  );
}
