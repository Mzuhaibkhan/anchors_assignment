import { useEffect, useRef } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ClerkProvider } from '@clerk/clerk-react';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { AuthProvider, useAuth } from './context/AuthContext';
import Menu from './components/Menu/Menu';
import Footer from './components/Footer/Footer';
import DitherCursorTrail from './components/DitherCursorTrail/DitherCursorTrail';
import ProtectedRoute from './components/ProtectedRoute';
import ClerkBridge from './components/ClerkBridge';
import HomePage from './pages/HomePage';
import TurfsPage from './pages/TurfsPage';
import TurfDetailPage from './pages/TurfDetailPage';
import MyBookingsPage from './pages/MyBookingsPage';
import TurfFormPage from './pages/TurfFormPage';
import OwnerDashboardPage from './pages/OwnerDashboardPage';
import SSOCallbackPage from './pages/SSOCallbackPage';
import { LoginPage, SignupPage } from './pages/AuthPages';

const CLERK_PUBLISHABLE_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

gsap.registerPlugin(ScrollTrigger);

function ScrollToTop({ lenisRef }) {
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
    lenisRef.current?.scrollTo(0, { immediate: true });
    ScrollTrigger.refresh();
  }, [pathname, lenisRef]);

  return null;
}

function ColdStartBanner() {
  const { serverWaking } = useAuth();
  if (!serverWaking) return null;
  return (
    <div
      role="status"
      style={{
        position: 'fixed',
        bottom: '1rem',
        right: '1rem',
        zIndex: 1900,
        padding: '0.85rem 1.2rem',
        backgroundColor: 'var(--base-400)',
        color: 'var(--base-100)',
        border: '1px dashed var(--base-300)',
        maxWidth: '340px',
      }}
    >
      <p className="mono sm">
        Waking up the server, this can take up to a minute...
      </p>
    </div>
  );
}

function AppShell() {
  const lenisRef = useRef(null);

  useEffect(() => {
    const lenis = new Lenis({
      duration: 1.05,
      smoothWheel: true,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    });
    lenisRef.current = lenis;

    lenis.on('scroll', ScrollTrigger.update);

    let rafId = 0;
    function raf(time) {
      lenis.raf(time);
      rafId = requestAnimationFrame(raf);
    }
    rafId = requestAnimationFrame(raf);

    return () => {
      cancelAnimationFrame(rafId);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, []);

  return (
    <BrowserRouter>
      <ScrollToTop lenisRef={lenisRef} />
      <Menu lenisRef={lenisRef} />
      <ColdStartBanner />
      <main>
        <Routes>
          <Route path="/" element={<HomePage lenisRef={lenisRef} />} />
          <Route path="/turfs" element={<TurfsPage />} />
          <Route path="/turfs/:id" element={<TurfDetailPage />} />
          <Route
            path="/turfs/new"
            element={
              <ProtectedRoute>
                <TurfFormPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/turfs/:id/edit"
            element={
              <ProtectedRoute>
                <TurfFormPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/my-bookings"
            element={
              <ProtectedRoute>
                <MyBookingsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/owner"
            element={
              <ProtectedRoute>
                <OwnerDashboardPage />
              </ProtectedRoute>
            }
          />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/sso-callback" element={<SSOCallbackPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
      <Footer />
      <DitherCursorTrail />
    </BrowserRouter>
  );
}

export default function App() {
  if (CLERK_PUBLISHABLE_KEY) {
    return (
      <ClerkProvider
        publishableKey={CLERK_PUBLISHABLE_KEY}
        afterSignOutUrl="/"
      >
        <AuthProvider>
          <ClerkBridge />
          <AppShell />
        </AuthProvider>
      </ClerkProvider>
    );
  }

  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}
