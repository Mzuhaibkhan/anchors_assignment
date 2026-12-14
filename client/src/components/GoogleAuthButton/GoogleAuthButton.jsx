import styles from './GoogleAuthButton.module.css';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth as useClerkAuth, useSignIn, useSignUp } from '@clerk/react';
import { useAuth } from '../../context/AuthContext';

export const OAUTH_REDIRECT_KEY = 'turfup_oauth_redirect';
const HAS_CLERK = Boolean(import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.08.72-2.45 1.16-4.22 1.16-3.25 0-6-2.19-6.98-5.15H1.01v3.14C3.02 21.14 7.18 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.02 14c-.25-.72-.39-1.5-.39-2.3s.14-1.58.39-2.3V6.26H1.01A11.98 11.98 0 0 0 0 11.7c0 1.94.46 3.77 1.01 5.44l4.01-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.18 0 3.02 2.86 1.01 7.16l4.01 3.14C6 6.94 8.75 4.75 12 4.75Z"
      />
    </svg>
  );
}

function ActiveGoogleButton({ mode = 'signin', redirectTo = '/turfs', onError }) {
  const { signIn, fetchStatus: signInFetchStatus } = useSignIn();
  const { signUp, fetchStatus: signUpFetchStatus } = useSignUp();
  const { isLoaded, isSignedIn, getToken } = useClerkAuth();
  const { loginWithClerk } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  const fetching =
    (mode === 'signup' ? signUpFetchStatus : signInFetchStatus) === 'fetching';

  const handleClick = async () => {
    if (!isLoaded || busy || fetching) return;
    setBusy(true);
    onError?.('');

    try {
      sessionStorage.setItem(OAUTH_REDIRECT_KEY, redirectTo);

      // If browser already has an active Clerk session, exchange it directly.
      if (isSignedIn) {
        const clerkToken = await getToken();
        if (clerkToken) {
          await loginWithClerk(clerkToken);
          navigate(redirectTo, { replace: true });
          return;
        }
      }

      const authResource = mode === 'signup' ? signUp : signIn;
      const result = await authResource.sso({
        strategy: 'oauth_google',
        redirectUrl: '/sso-callback?complete=1',
        redirectCallbackUrl: '/sso-callback',
      });
      if (result?.error) {
        throw result.error;
      }
    } catch (err) {
      onError?.(
        err?.errors?.[0]?.longMessage ||
          err?.longMessage ||
          err?.message ||
          'Could not initiate Google sign-in.',
      );
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={!isLoaded || busy || fetching}
      className={styles.googleBtn}
    >
      <GoogleIcon />
      <span>
        {busy
          ? 'Redirecting to Google...'
          : mode === 'signup'
            ? 'Sign up with Google'
            : 'Continue with Google'}
      </span>
    </button>
  );
}

export default function GoogleAuthButton(props) {
  if (!HAS_CLERK) {
    return (
      <div>
        <button type="button" disabled className={styles.googleBtn}>
          <GoogleIcon />
          <span>
            {props.mode === 'signup'
              ? 'Sign up with Google'
              : 'Continue with Google'}
          </span>
        </button>
        <p className={`mono sm ${styles.hint}`}>
          Configure VITE_CLERK_PUBLISHABLE_KEY to activate Google OAuth.
        </p>
      </div>
    );
  }

  return <ActiveGoogleButton {...props} />;
}
