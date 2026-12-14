import styles from './Menu.module.css';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { FiArrowRight, FiLogOut } from 'react-icons/fi';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { SplitText } from 'gsap/SplitText';
import Logo from '../Logo/Logo';
import { useAuth } from '../../context/AuthContext';

gsap.registerPlugin(useGSAP, SplitText);

const NAV_LINKS = [
  { href: '/', label: 'Overview' },
  { href: '/turfs', label: 'Find a Turf' },
  { href: '/my-bookings', label: 'My Bookings' },
  { href: '/owner', label: 'Owner Console' },
  { href: '/turfs/new', label: 'List a Turf' },
];

export default function Menu({ lenisRef }) {
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef(null);
  const timelineRef = useRef(null);
  const hasOpenedRef = useRef(false);
  const isOpenRef = useRef(false);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();

  isOpenRef.current = isOpen;

  useGSAP(
    () => {
      const panel = menuRef.current?.querySelector(`.${styles.panel}`);
      const items = gsap.utils.toArray(`.${styles.navItem}`, menuRef.current);
      if (!panel) return;

      gsap.set(panel, { clipPath: 'inset(0 0 100% 0)' });
      gsap.set(items, { y: 18, opacity: 0 });

      const tl = gsap.timeline({ paused: true });
      tl.to(
        panel,
        {
          clipPath: 'inset(0 0 0% 0)',
          duration: 0.55,
          ease: 'power3.out',
        },
        0,
      );
      tl.to(
        items,
        {
          y: 0,
          opacity: 1,
          duration: 0.4,
          stagger: 0.045,
          ease: 'power3.out',
        },
        0.1,
      );
      timelineRef.current = tl;

      const hoverCleanups = [];
      const desktopMq = window.matchMedia('(min-width: 769px)');

      const clearHover = () => {
        hoverCleanups.forEach((fn) => fn());
        hoverCleanups.length = 0;
      };

      const bindHover = () => {
        clearHover();
        if (!desktopMq.matches) return;

        items.forEach((item) => {
          const label = item.querySelector(`.${styles.label}`);
          if (!label) return;

          const wordSplit = new SplitText(label, {
            type: 'words',
            mask: 'words',
            wordsClass: styles.word,
          });
          const words = wordSplit.words;
          if (!words?.length) {
            wordSplit.revert();
            return;
          }

          const applyShift = () => {
            words.forEach((w) => {
              w.style.setProperty('--shift', `${w.offsetHeight}px`);
            });
          };
          applyShift();
          document.fonts?.ready.then(applyShift);

          const play = (enter) => {
            gsap.to(words, {
              y: (_i, w) => (enter ? w.offsetHeight : 0),
              duration: 0.28,
              ease: 'power1.inOut',
              stagger: 0.03,
              overwrite: 'auto',
            });
          };

          const onEnter = () => play(true);
          const onLeave = () => play(false);
          item.addEventListener('mouseenter', onEnter);
          item.addEventListener('mouseleave', onLeave);

          hoverCleanups.push(() => {
            item.removeEventListener('mouseenter', onEnter);
            item.removeEventListener('mouseleave', onLeave);
            wordSplit.revert();
          });
        });
      };

      bindHover();
      desktopMq.addEventListener('change', bindHover);

      return () => {
        desktopMq.removeEventListener('change', bindHover);
        clearHover();
        tl.kill();
      };
    },
    { scope: menuRef },
  );

  useEffect(() => {
    const tl = timelineRef.current;
    document.body.style.overflow = isOpen ? 'hidden' : '';

    if (isOpen) {
      lenisRef?.current?.stop();
      hasOpenedRef.current = true;
      tl?.timeScale(1).play();
      return () => {
        lenisRef?.current?.start();
        document.body.style.overflow = '';
      };
    }

    if (!tl || !hasOpenedRef.current || tl.progress() === 0) return;
    tl.timeScale(1.4).reverse();
  }, [isOpen, lenisRef]);

  useEffect(() => {
    setIsOpen(false);
  }, [pathname]);

  useEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    let lastScrollY = window.scrollY;
    let isVisible = true;

    const handleScroll = () => {
      const y = window.scrollY;
      if (y > lastScrollY && y > 120) {
        if (isOpenRef.current) setIsOpen(false);
        if (isVisible) {
          menu.classList.add(styles.hidden);
          isVisible = false;
        }
      } else if (y < lastScrollY && !isVisible) {
        menu.classList.remove(styles.hidden);
        isVisible = true;
      }
      lastScrollY = y;
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const handleAuthAction = () => {
    setIsOpen(false);
    if (user) {
      logout();
      navigate('/');
    } else {
      navigate('/login');
    }
  };

  return (
    <div className={styles.menu} ref={menuRef} data-open={isOpen}>
      <div className={styles.bar}>
        <div className={styles.brandGroup}>
          <Link
            to="/"
            className={styles.logo}
            aria-label="TurfUp home"
            onClick={() => setIsOpen(false)}
          >
            <Logo />
          </Link>
          <div className={styles.brandText}>
            <p className="mono sm">TurfUp</p>
            <p className="mono sm">
              Slot Engine
              <br />
              <span className={styles.userBadge}>
                {user ? user.name : 'Guest'}
              </span>
            </p>
          </div>
        </div>

        <span className={styles.divider} aria-hidden="true" />

        <button
          type="button"
          className={styles.toggle}
          onClick={() => setIsOpen((prev) => !prev)}
          aria-expanded={isOpen}
          aria-label={isOpen ? 'Close menu' : 'Open menu'}
        >
          <span className={styles.toggleIcon}>
            <span />
            <span />
          </span>
        </button>
      </div>

      <div className={styles.panel}>
        <nav className={styles.nav} aria-label="Primary navigation">
          {NAV_LINKS.map((link, i) => (
            <Link
              key={link.href}
              to={link.href}
              className={`${styles.navItem}${pathname === link.href ? ` ${styles.navItemActive}` : ''}`}
              onClick={() => setIsOpen(false)}
            >
              <p className={`mono sm ${styles.index}`}>
                {String(i + 1).padStart(2, '0')}
              </p>
              <h6 className={styles.label}>{link.label}</h6>
            </Link>
          ))}
        </nav>

        <button
          type="button"
          className={styles.contact}
          onClick={handleAuthAction}
        >
          <p className={`mono sm ${styles.contactIndex}`}>06</p>
          <div className={styles.contactBody}>
            <h4 className={styles.contactTitle}>
              {user ? 'Sign Out' : 'Sign In / Join'}
            </h4>
            <p className={`mono sm ${styles.contactCode}`}>
              {user ? user.email : 'Player or Owner'}
            </p>
          </div>
          <span className={styles.contactArrow} aria-hidden="true">
            {user ? <FiLogOut /> : <FiArrowRight />}
          </span>
        </button>
      </div>
    </div>
  );
}
