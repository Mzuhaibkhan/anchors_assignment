import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  apiRequest,
  getToken,
  onUnauthorized,
  pingHealth,
  setToken,
} from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [serverWaking, setServerWaking] = useState(false);
  const clerkSignOutRef = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    const wakeTimer = setTimeout(() => {
      if (active) setServerWaking(true);
    }, 4000);

    pingHealth({ signal: controller.signal })
      .catch(() => {})
      .finally(() => {
        clearTimeout(wakeTimer);
        if (active) setServerWaking(false);
      });

    return () => {
      active = false;
      clearTimeout(wakeTimer);
      controller.abort();
    };
  }, []);

  useEffect(() => {
    const unsubscribe = onUnauthorized(() => {
      setUser(null);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }

    let active = true;
    apiRequest('/api/auth/me', { retryNetwork: true })
      .then((res) => {
        if (active) setUser(res.user);
      })
      .catch(() => {
        if (active) {
          setToken(null);
          setUser(null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async ({ email, password }) => {
    const res = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { email, password },
      token: null,
    });
    setToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const signup = useCallback(async ({ name, email, password }) => {
    const res = await apiRequest('/api/auth/signup', {
      method: 'POST',
      body: { name, email, password },
      token: null,
    });
    setToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const loginWithClerk = useCallback(async (clerkToken) => {
    const res = await apiRequest('/api/auth/clerk', {
      method: 'POST',
      body: { token: clerkToken },
      token: null,
    });
    setToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const registerClerkSignOut = useCallback((fn) => {
    clerkSignOutRef.current = fn;
  }, []);

  const logout = useCallback(async () => {
    setSigningOut(true);
    setToken(null);
    setUser(null);
    try {
      if (typeof clerkSignOutRef.current === 'function') {
        await clerkSignOutRef.current();
      }
    } catch {
      // Ignore signOut errors.
    } finally {
      setSigningOut(false);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        signingOut,
        serverWaking,
        login,
        signup,
        loginWithClerk,
        registerClerkSignOut,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
