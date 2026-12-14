import styles from './FocusAreas.module.css';
import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import {
  GradientCheckIcon,
  LockIcon,
  TensorIcon,
} from '@unlocalhosted/dither-icons';

gsap.registerPlugin(ScrollTrigger, useGSAP);

const CLIP_START = 'polygon(0% 0%, 0% 0%, 0% 100%, 0% 100%)';
const CLIP_END = 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)';

const CARDS = [
  {
    index: '01',
    title: 'Zero Double-Booking',
    copy: 'Every booking and 5-minute hold writes straight through a partial unique index on (turf, slotStart) where isActive is true.',
    Icon: LockIcon,
    cardClass: styles.accent,
  },
  {
    index: '02',
    title: 'Fail-Open Weather',
    copy: 'Open-Meteo forecasts load separately from slots with caching, timeout and stale fallback so weather trouble never stops play.',
    Icon: TensorIcon,
    cardClass: styles.dark,
  },
  {
    index: '03',
    title: 'Rain-Check Refunds',
    copy: 'Cancel >= 24h early or with >= 60% rain forecast under 24h for a 100% refund; dry late cancellations return 50% in exact paise.',
    Icon: GradientCheckIcon,
    cardClass: styles.light,
  },
];

export default function FocusAreas() {
  const rootRef = useRef(null);
  const [replayKey, setReplayKey] = useState(1);

  useEffect(() => {
    const id = setInterval(() => setReplayKey((k) => k + 1), 2200);
    return () => clearInterval(id);
  }, []);

  useGSAP(
    () => {
      const root = rootRef.current;
      if (!root) return;
      const cards = gsap.utils.toArray(`.${styles.area}`, root);

      const tl = gsap.timeline({
        defaults: { ease: 'power3.out' },
        scrollTrigger: {
          trigger: root,
          start: 'top 82%',
          toggleActions: 'play none none none',
          once: true,
        },
      });

      cards.forEach((card, index) => {
        const icon = card.querySelector(`.${styles.icon}`);
        gsap.set(card, { clipPath: CLIP_START });
        if (icon) gsap.set(icon, { scale: 0, force3D: false });

        const at = index * 0.14;
        tl.to(card, { clipPath: CLIP_END, duration: 0.8 }, at);
        if (icon) {
          tl.to(
            icon,
            { scale: 1, duration: 0.55, force3D: false },
            at + 0.15,
          );
        }
      });
    },
    { scope: rootRef },
  );

  return (
    <section ref={rootRef} className={styles.focusAreas}>
      <div className={`container ${styles.inner}`}>
        {CARDS.map(({ index, title, copy, Icon, cardClass }) => (
          <div key={index} className={`${styles.area} ${cardClass}`}>
            <div className={styles.top}>
              <div className={`di-trigger ${styles.icon}`}>
                <Icon
                  size={72}
                  texture="dither"
                  animate
                  replayKey={replayKey}
                />
              </div>
              <p className="mono sm">{index}</p>
            </div>
            <div className={styles.copy}>
              <p className="lg">{title}</p>
              <p>{copy}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
