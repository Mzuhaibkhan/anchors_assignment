import styles from './HomePage.module.css';
import { useEffect, useRef, useState } from 'react';
import { useGSAP } from '@gsap/react';
import gsap from 'gsap';
import CustomEase from 'gsap/CustomEase';
import Preloader from '../components/Preloader/Preloader';
import DitherImage from '../components/DitherImage/DitherImage';
import Copy from '../components/Copy/Copy';
import SectionHeader from '../components/SectionHeader/SectionHeader';
import Button from '../components/Button/Button';
import FocusAreas from '../components/FocusAreas/FocusAreas';
import TurfDirectory from '../components/TurfDirectory/TurfDirectory';
import Marquee from '../components/Marquee/Marquee';
import ProcessSteps from '../components/ProcessSteps/ProcessSteps';
import RainRulesChat from '../components/RainRulesChat/RainRulesChat';
import StatementBanner from '../components/StatementBanner/StatementBanner';
import {
  HOME_COPY_BASE_DELAY,
  PRELOADER_COPY_BASE_DELAY,
  PRELOADER_EASE,
  PRELOADER_HERO_SCALE_DURATION,
  markPreloaderSeen,
  shouldShowPreloader,
} from '../lib/preloader';

gsap.registerPlugin(useGSAP, CustomEase);
CustomEase.create('preloaderHop', PRELOADER_EASE);

export default function HomePage({ lenisRef }) {
  const heroRef = useRef(null);
  const ctasRef = useRef(null);
  const [showPreloader] = useState(() => shouldShowPreloader());
  const wait = showPreloader
    ? PRELOADER_COPY_BASE_DELAY - HOME_COPY_BASE_DELAY
    : 0;

  useEffect(() => {
    if (showPreloader) {
      lenisRef?.current?.stop();
    }
    return () => {
      if (showPreloader) markPreloaderSeen();
    };
  }, [showPreloader, lenisRef]);

  const expandHero = () => {
    const hero = heroRef.current;
    if (!hero) return Promise.resolve();
    hero.removeAttribute('data-hero-intro');

    return new Promise((resolve) => {
      gsap.fromTo(
        hero,
        {
          scale: 0,
          rotation: -14,
          autoAlpha: 1,
          transformOrigin: 'center center',
          force3D: true,
        },
        {
          scale: 1,
          rotation: 0,
          duration: PRELOADER_HERO_SCALE_DURATION,
          ease: 'preloaderHop',
          force3D: true,
          overwrite: true,
          onComplete: () => {
            lenisRef?.current?.start();
            markPreloaderSeen();
            resolve();
          },
        },
      );
    });
  };

  useGSAP(
    () => {
      const btns = gsap.utils.toArray(ctasRef.current?.children);
      if (!btns.length) return;
      gsap.fromTo(
        btns,
        { y: 180 },
        {
          y: 0,
          duration: 0.7,
          delay: wait + 0.18,
          stagger: 0.14,
          ease: 'power3.out',
        },
      );
    },
    { scope: ctasRef, dependencies: [wait] },
  );

  return (
    <>
      {showPreloader ? <Preloader onExpand={expandHero} /> : null}

      <section
        ref={heroRef}
        className={styles.hero}
        data-hero-intro={showPreloader ? '' : undefined}
      >
        <div className={styles.heroBg}>
          <DitherImage src="/images/hero.jpg" alt="Floodlit sports turf pitch" />
        </div>
        <div className={styles.heroHeader}>
          <Copy variant="flicker" animateOnScroll={false} delay={wait + 0.2}>
            <SectionHeader
              variant="v2"
              bullet
              left="Atomic Slot Locking"
              right="Weather-Aware Refunds"
            />
          </Copy>
        </div>
        <div className={`container ${styles.heroContent}`}>
          <Copy animateOnScroll={false} delay={wait + 0.1}>
            <h1 className={styles.heroTitle}>Book the pitch. Beat the rain.</h1>
          </Copy>
          <div ref={ctasRef} className={styles.heroCtas}>
            <Button variant="primary" href="#discover-turfs" className={styles.ctaPrimary}>
              Find a turf
            </Button>
            <Button variant="secondary" to="/owner" className={styles.ctaSecondary}>
              Owner console
            </Button>
          </div>
        </div>
      </section>

      <section className={styles.about}>
        <Copy variant="flicker">
          <SectionHeader bullet left="Platform Architecture" right="Built for fairness" />
        </Copy>
        <div className={`container ${styles.aboutCols}`}>
          <div className={styles.aboutCol} />
          <div className={styles.aboutCopy}>
            <Copy>
              <h4>
                TurfUp pairs database-guaranteed concurrency with live hourly rain
                intelligence — so two players can never double-book a slot, and
                monsoon matchdays never cost you.
              </h4>
            </Copy>
          </div>
        </div>
      </section>

      <FocusAreas />

      <TurfDirectory title="Discover Active Turfs" />

      <Marquee />

      <ProcessSteps />

      <RainRulesChat />

      <StatementBanner />
    </>
  );
}
