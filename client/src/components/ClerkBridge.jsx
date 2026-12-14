import { useEffect, useRef } from 'react';
import { useAuth as useClerkAuth, useClerk } from '@clerk/clerk-react';
import { useAuth } from '../context/AuthContext';
import { getToken as getLocalToken } from '../api/client';

export default function ClerkBridge() {
  const { isLoaded, isSignedIn, getToken } = useClerkAuth();
  const { signOut } = useClerk();
  const { user, loading, signingOut, loginWithClerk, registerClerkSignOut } =
    useAuth();
  const syncingRef = useRef(false);

  useEffect(() => {
    registerClerkSignOut(() => signOut());
    return () => registerClerkSignOut(null);
  }, [registerClerkSignOut, signOut]);

  useEffect(() => {
    if (
      !isLoaded ||
      !isSignedIn ||
      loading ||
      signingOut ||
      user ||
      getLocalToken()
    ) {
      return;
    }
    if (syncingRef.current) return;
    syncingRef.current = true;

    getToken()
      .then((clerkToken) => {
        if (clerkToken) {
          return loginWithClerk(clerkToken);
        }
        return null;
      })
      .catch(() => {})
      .finally(() => {
        syncingRef.current = false;
      });
  }, [isLoaded, isSignedIn, loading, user, getToken, loginWithClerk]);

  return null;
}
