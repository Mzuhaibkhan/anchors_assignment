import {
  createContext,
  useCallback,
  useContext,
  useEffect,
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
  const [serverWaking, setServerWaking] = useState(false);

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

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        serverWaking,
        login,
        signup,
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
