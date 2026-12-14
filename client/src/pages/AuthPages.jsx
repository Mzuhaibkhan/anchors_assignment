import styles from './Pages.module.css';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import PageHeader from '../components/PageHeader/PageHeader';
import Button from '../components/Button/Button';
import GoogleAuthButton from '../components/GoogleAuthButton/GoogleAuthButton';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from?.pathname || '/turfs';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login({ email, password });
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.message || 'Sign in failed.');
    } finally {
      setBusy(false);
    }
  };

  const fillDemo = (demoEmail) => {
    setEmail(demoEmail);
    setPassword('DemoPassword123!');
  };

  return (
    <>
      <PageHeader
        eyebrow="Authentication"
        title="Sign In"
        description="Access slot holds, cancellations, and turf owner analytics with your TurfUp account."
      />

      <section className={styles.pageBody}>
        <div className="container" style={{ maxWidth: '580px' }}>
          <div className={styles.stack}>
            <form onSubmit={handleSubmit} className={styles.panel}>
              <div className={styles.stack}>
                {error ? <div className={styles.alertError}>{error}</div> : null}

                <GoogleAuthButton
                  mode="signin"
                  redirectTo={from}
                  onError={setError}
                />

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.75rem',
                    opacity: 0.6,
                  }}
                >
                  <span style={{ flex: 1, borderTop: '1px dashed var(--border-dash)' }} />
                  <span className="mono sm">or email</span>
                  <span style={{ flex: 1, borderTop: '1px dashed var(--border-dash)' }} />
                </div>

                <div className={styles.field}>
                  <label className="mono sm" htmlFor="login-email">
                    Email Address
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className={styles.input}
                  />
                </div>

                <div className={styles.field}>
                  <label className="mono sm" htmlFor="login-password">
                    Password
                  </label>
                  <input
                    id="login-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className={styles.input}
                  />
                </div>

                <Button variant="primary" type="submit" compact disabled={busy}>
                  {busy ? 'Signing in...' : 'Sign in'}
                </Button>

                <p className="sm">
                  New to TurfUp?{' '}
                  <Link
                    to="/signup"
                    state={{ from: location.state?.from }}
                    style={{ textDecoration: 'underline', fontWeight: 500 }}
                  >
                    Create an account
                  </Link>
                </p>
              </div>
            </form>

            <div className={styles.panel}>
              <p className="mono sm" style={{ marginBottom: '0.75rem' }}>
                Seeded Demo Credentials (DemoPassword123!)
              </p>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => fillDemo('owner@demo.com')}
                  className={styles.ghostBtn}
                >
                  Fill Owner
                </button>
                <button
                  type="button"
                  onClick={() => fillDemo('player@demo.com')}
                  className={styles.ghostBtn}
                >
                  Fill Player 1
                </button>
                <button
                  type="button"
                  onClick={() => fillDemo('player2@demo.com')}
                  className={styles.ghostBtn}
                >
                  Fill Player 2
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

export function SignupPage() {
  const { signup } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from?.pathname || '/turfs';

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await signup({ name, email, password });
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.message || 'Sign up failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="New Account"
        title="Join TurfUp"
        description="One account lets you both book slots across any venue and list your own sports turfs."
      />

      <section className={styles.pageBody}>
        <div className="container" style={{ maxWidth: '580px' }}>
          <form onSubmit={handleSubmit} className={styles.panel}>
            <div className={styles.stack}>
              {error ? <div className={styles.alertError}>{error}</div> : null}

              <GoogleAuthButton
                mode="signup"
                redirectTo={from}
                onError={setError}
              />

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.75rem',
                  opacity: 0.6,
                }}
              >
                <span style={{ flex: 1, borderTop: '1px dashed var(--border-dash)' }} />
                <span className="mono sm">or email</span>
                <span style={{ flex: 1, borderTop: '1px dashed var(--border-dash)' }} />
              </div>

              <div className={styles.field}>
                <label className="mono sm" htmlFor="signup-name">
                  Full Name
                </label>
                <input
                  id="signup-name"
                  required
                  minLength={1}
                  maxLength={60}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Aarav Sharma"
                  className={styles.input}
                />
              </div>

              <div className={styles.field}>
                <label className="mono sm" htmlFor="signup-email">
                  Email Address
                </label>
                <input
                  id="signup-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className={styles.input}
                />
              </div>

              <div className={styles.field}>
                <label className="mono sm" htmlFor="signup-password">
                  Password (8–72 characters)
                </label>
                <input
                  id="signup-password"
                  type="password"
                  required
                  minLength={8}
                  maxLength={72}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className={styles.input}
                />
              </div>

              <Button variant="primary" type="submit" compact disabled={busy}>
                {busy ? 'Creating account...' : 'Create account'}
              </Button>

              <p className="sm">
                Already registered?{' '}
                <Link
                  to="/login"
                  state={{ from: location.state?.from }}
                  style={{ textDecoration: 'underline', fontWeight: 500 }}
                >
                  Sign in
                </Link>
              </p>
            </div>
          </form>
        </div>
      </section>
    </>
  );
}
