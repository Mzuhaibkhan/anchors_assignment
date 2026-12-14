import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const verifyTokenMock = vi.fn();
const getUserMock = vi.fn();

vi.mock('@clerk/backend', () => ({
  verifyToken: (...args) => verifyTokenMock(...args),
  createClerkClient: () => ({
    users: {
      getUser: (...args) => getUserMock(...args),
    },
  }),
}));

import { app } from '../src/app.js';
import { User } from '../src/models/User.js';
import { createUser } from './helpers.js';

describe('Clerk Google Sign-In and Sign-Up exchange', () => {
  beforeEach(() => {
    verifyTokenMock.mockReset();
    getUserMock.mockReset();
  });

  it('returns 503 CLERK_NOT_CONFIGURED when CLERK_SECRET_KEY is not set', async () => {
    const res = await request(app)
      .post('/api/auth/clerk')
      .send({ token: 'clerk-jwt-123' });
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('CLERK_NOT_CONFIGURED');
  });

  it('rejects invalid Clerk tokens and unverified emails with 401', async () => {
    process.env.CLERK_SECRET_KEY = 'sk_test_mock_secret';

    verifyTokenMock.mockRejectedValueOnce(new Error('bad signature'));
    const badToken = await request(app)
      .post('/api/auth/clerk')
      .send({ token: 'bad-token' });
    expect(badToken.status).toBe(401);
    expect(badToken.body.error.code).toBe('UNAUTHENTICATED');

    verifyTokenMock.mockResolvedValueOnce({ sub: 'user_clerk_unverified' });
    getUserMock.mockResolvedValueOnce({
      id: 'user_clerk_unverified',
      primaryEmailAddressId: 'em_1',
      emailAddresses: [
        {
          id: 'em_1',
          emailAddress: 'unverified@gmail.com',
          verification: { status: 'unverified' },
        },
      ],
    });

    const unverifiedRes = await request(app)
      .post('/api/auth/clerk')
      .send({ token: 'valid-token' });
    expect(unverifiedRes.status).toBe(401);
    expect(unverifiedRes.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('creates a local user on first Google sign-up, reuses it on sign-in, and rejects password login for Google-only users', async () => {
    process.env.CLERK_SECRET_KEY = 'sk_test_mock_secret';

    verifyTokenMock.mockResolvedValue({ sub: 'user_google_001' });
    getUserMock.mockResolvedValue({
      id: 'user_google_001',
      firstName: 'Priya',
      lastName: 'Nair',
      primaryEmailAddressId: 'em_primary',
      emailAddresses: [
        {
          id: 'em_primary',
          emailAddress: 'Priya.Nair@gmail.com',
          verification: { status: 'verified' },
        },
      ],
    });

    // First sign-up via Clerk Google
    const first = await request(app)
      .post('/api/auth/clerk')
      .send({ token: 'clerk-session-token' });
    expect(first.status).toBe(200);
    expect(first.body.token).toBeTruthy();
    expect(first.body.user).toMatchObject({
      name: 'Priya Nair',
      email: 'priya.nair@gmail.com',
      authProvider: 'clerk',
    });

    // Returned TurfUp JWT works on /api/auth/me
    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${first.body.token}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.id).toBe(first.body.user.id);

    // Returning Google sign-in maps to the exact same Mongo user
    const second = await request(app)
      .post('/api/auth/clerk')
      .send({ token: 'clerk-session-token' });
    expect(second.status).toBe(200);
    expect(second.body.user.id).toBe(first.body.user.id);
    expect(await User.countDocuments({ email: 'priya.nair@gmail.com' })).toBe(1);

    // Password login on Google-only account returns clean 401 without crashing bcrypt
    const passLogin = await request(app).post('/api/auth/login').send({
      email: 'priya.nair@gmail.com',
      password: 'AnyPassword123!',
    });
    expect(passLogin.status).toBe(401);
    expect(passLogin.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('links an existing local email/password user when signing in with Google for the same verified email', async () => {
    process.env.CLERK_SECRET_KEY = 'sk_test_mock_secret';
    const local = await createUser({
      name: 'Vikram Rao',
      email: 'vikram@gmail.com',
      password: 'Password123!',
    });

    verifyTokenMock.mockResolvedValueOnce({ sub: 'user_google_link' });
    getUserMock.mockResolvedValueOnce({
      id: 'user_google_link',
      firstName: 'Vikram',
      lastName: 'Rao',
      primaryEmailAddressId: 'em_v',
      emailAddresses: [
        {
          id: 'em_v',
          emailAddress: 'vikram@gmail.com',
          verification: { status: 'verified' },
        },
      ],
    });

    const linked = await request(app)
      .post('/api/auth/clerk')
      .send({ token: 'clerk-link-token' });
    expect(linked.status).toBe(200);
    expect(linked.body.user.id).toBe(local.user.id);
    expect(await User.countDocuments({ email: 'vikram@gmail.com' })).toBe(1);
  });
});
