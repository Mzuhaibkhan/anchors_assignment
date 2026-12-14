import styles from './Pages.module.css';
import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
  HandleSSOCallback,
  useAuth as useClerkAuth,
  useSignIn,
  useSignUp,
} from '@clerk/react';
import { useAuth } from '../context/AuthContext';
import { OAUTH_REDIRECT_KEY } from '../components/GoogleAuthButton/GoogleAuthButton';
import PageHeader from '../components/PageHeader/PageHeader';

const HAS_CLERK = Boolean(import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);

function describeSignUpIssue(signUp, signUpErrors) {
  const globalErr =
    signUpErrors?.global?.[0]?.longMessage ||
    signUpErrors?.global?.[0]?.message ||
    signUpErrors?.raw?.[0]?.longMessage ||
    signUpErrors?.raw?.[0]?.message;
  if (globalErr) return globalErr;

  const extErr =
    signUp?.verifications?.externalAccount?.error?.longMessage ||
    signUp?.verifications?.externalAccount?.error?.message;
  if (extErr) return `Google OAuth error: ${extErr}`;

  if (signUp?.protectCheck) {
    return 'Security verification challenge was not completed. Disable ad blockers or VPN and try again.';
  }

  if (signUp?.missingFields?.length) {
    return `Clerk requires extra sign-up fields (${signUp.missingFields.join(', ')}). Set them to Optional or Off in Clerk Dashboard -> User & authentication.`;
  }

  if (signUp?.unverifiedFields?.length) {
    return `Unverified Clerk sign-up fields: ${signUp.unverifiedFields.join(', ')}.`;
  }

  const extStatus = signUp?.verifications?.externalAccount?.status;
  if (extStatus && extStatus !== 'verified') {
    return `Google sign-up incomplete (status: ${signUp?.status || 'unknown'}, Google status: ${extStatus}). Check Google Cloud Console redirect URI and Test Users.`;
  }

  return `Could not complete Google sign-up (status: ${signUp?.status || 'unknown'}). Check Clerk User & authentication settings.`;
}

function describeSignInIssue(signIn, signInErrors) {
  const globalErr =
    signInErrors?.global?.[0]?.longMessage ||
    signInErrors?.global?.[0]?.message ||
    signInErrors?.raw?.[0]?.longMessage ||
    signInErrors?.raw?.[0]?.message;
  if (globalErr) return globalErr;

  const firstFactorErr =
    signIn?.firstFactorVerification?.error?.longMessage ||
    signIn?.firstFactorVerification?.error?.message;
  if (firstFactorErr) return `Google OAuth error: ${firstFactorErr}`;

  if (signIn?.protectCheck) {
    return 'Security verification challenge was not completed. Disable ad blockers or VPN and try again.';
  }

  return `Could not complete Google sign-in (status: ${signIn?.status || 'unknown'}). Please try again.`;
}

function ActiveCallback() {
  const [searchParams] = useSearchParams();
  const isComplete = searchParams.get('complete') === '1';
  const { isLoaded, isSignedIn, getToken } = useClerkAuth();
  const { signIn, errors: signInErrors } = useSignIn();
  const { signUp, errors: signUpErrors } = useSignUp();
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
            <HandleSSOCallback
              navigateToApp={({ decorateUrl }) => {
                const nextUrl = decorateUrl('/sso-callback?complete=1');
                if (nextUrl.startsWith('http')) {
                  window.location.href = nextUrl;
                  return;
                }
                navigate(nextUrl, { replace: true });
              }}
              navigateToSignIn={() => {
                const detail = describeSignInIssue(signIn, signInErrors);
                console.error('[Clerk SSO SignIn Incomplete]', {
                  status: signIn?.status,
                  firstFactorVerification: signIn?.firstFactorVerification,
                  signInErrors,
                });
                setError(detail);
              }}
              navigateToSignUp={() => {
                const detail = describeSignUpIssue(signUp, signUpErrors);
                console.error('[Clerk SSO SignUp Incomplete]', {
                  status: signUp?.status,
                  missingFields: signUp?.missingFields,
                  unverifiedFields: signUp?.unverifiedFields,
                  externalAccount: signUp?.verifications?.externalAccount,
                  signUpErrors,
                });
                setError(detail);
              }}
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
