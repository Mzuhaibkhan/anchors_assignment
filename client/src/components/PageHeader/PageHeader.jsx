import styles from './PageHeader.module.css';
import { useRef } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { WorkspaceIcon } from '@unlocalhosted/dither-icons';
import Copy from '../Copy/Copy';

gsap.registerPlugin(useGSAP);

export default function PageHeader({
  title,
  subtitle,
  description,
  eyebrow,
  rightSlot,
}) {
  const sectionRef = useRef(null);
  const iconRef = useRef(null);

  useGSAP(
    () => {
      if (!iconRef.current) return;
      gsap.fromTo(
        iconRef.current,
        { scale: 0 },
        {
          scale: 1,
          duration: 0.55,
          delay: 0.25,
          ease: 'power3.out',
          force3D: false,
        },
      );
    },
    { scope: sectionRef },
  );

  return (
    <section ref={sectionRef} className={styles.pageHeader}>
      <div className={`container ${styles.container}`}>
        <div className={styles.inner}>
          <Copy animateOnScroll={false} delay={0.1}>
            <div className={styles.heading}>
              {eyebrow ? <p className="mono sm">{eyebrow}</p> : null}
              <h1>
                <span>{title}</span>
                {subtitle ? (
                  <>
                    <br />
                    <span className={styles.subtitle}>{subtitle}</span>
                  </>
                ) : null}
              </h1>
            </div>
          </Copy>

          <div className={styles.meta}>
            <div ref={iconRef} className={`di-trigger ${styles.iconWrap}`}>
              <WorkspaceIcon size={64} texture="dither" animate />
              {rightSlot}
            </div>
            {description ? (
              <Copy animateOnScroll={false} delay={0.25}>
                <p className={styles.copy}>{description}</p>
              </Copy>
            ) : null}
          </div>
        </div>
      </div>
    </section>
  );
}
