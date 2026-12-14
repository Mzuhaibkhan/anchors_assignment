import styles from './Pages.module.css';
import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AuthenticateWithRedirectCallback,
  useAuth as useClerkAuth,
} from '@clerk/clerk-react';
import { useAuth } from '../context/AuthContext';
import { OAUTH_REDIRECT_KEY } from '../components/GoogleAuthButton/GoogleAuthButton';
import PageHeader from '../components/PageHeader/PageHeader';

const HAS_CLERK = Boolean(import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);

function ActiveCallback() {
  const [searchParams] = useSearchParams();
  const isComplete = searchParams.get('complete') === '1';
  const { isLoaded, isSignedIn, getToken } = useClerkAuth();
  const { loginWithClerk } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    let active = true;

    (async () => {
      try {
        const clerkToken = await getToken();
        if (!clerkToken) {
          throw new Error('Clerk session token unavailable.');
        }
        await loginWithClerk(clerkToken);
        const dest = sessionStorage.getItem(OAUTH_REDIRECT_KEY) || '/turfs';
        sessionStorage.removeItem(OAUTH_REDIRECT_KEY);
        if (active) navigate(dest, { replace: true });
      } catch (err) {
        if (active) {
          setError(err?.message || 'Google sign-in verification failed.');
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [isLoaded, isSignedIn, getToken, loginWithClerk, navigate]);

  return (
    <>
      <PageHeader
        eyebrow="Google Single Sign-On"
        title="Finishing Sign-In"
        description="Verifying your Google account session via Clerk."
      />
      <section className={styles.pageBody}>
        <div className="container" style={{ maxWidth: '580px' }}>
          <div className={styles.panel}>
            {error ? (
              <div className={styles.stack}>
                <div className={styles.alertError}>{error}</div>
                <Link to="/login" className={styles.ghostBtn}>
                  Back to Sign In
                </Link>
              </div>
            ) : (
              <p className="mono sm">
                Completing authentication with TurfUp...
              </p>
            )}
          </div>
          {!isComplete ? (
            <AuthenticateWithRedirectCallback
              signInForceRedirectUrl="/sso-callback?complete=1"
              signUpForceRedirectUrl="/sso-callback?complete=1"
            />
          ) : null}
        </div>
      </section>
    </>
  );
}

export default function SSOCallbackPage() {
  if (!HAS_CLERK) {
    return <Navigate to="/login" replace />;
  }
  return <ActiveCallback />;
}
