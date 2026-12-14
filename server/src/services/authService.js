import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createClerkClient, verifyToken } from '@clerk/backend';
import { User } from '../models/User.js';
import { env } from '../config/env.js';
import { HttpError } from '../utils/HttpError.js';

// Precomputed valid bcrypt hash used to normalize timing when a login email does not exist.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(
  'turfup-constant-time-dummy-secret',
  4,
);

function signToken(userId) {
  return jwt.sign({ sub: userId }, env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: env.JWT_EXPIRES_IN,
  });
}

function formatUser(user) {
  return {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    authProvider: user.authProvider || 'local',
    createdAt: user.createdAt,
  };
}

export async function signup({ name, email, password }) {
  const normalizedEmail = email.trim().toLowerCase();
  const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);

  try {
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      authProvider: 'local',
    });

    const token = signToken(user._id.toString());
    return { token, user: formatUser(user) };
  } catch (err) {
    if (err?.code === 11000) {
      throw new HttpError(
        409,
        'EMAIL_TAKEN',
        'An account with this email already exists.',
      );
    }
    throw err;
  }
}

export async function login({ email, password }) {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await User.findOne({ email: normalizedEmail }).select(
    '+passwordHash',
  );

  const hasLocalPassword = Boolean(user?.passwordHash);
  const hashToCheck = hasLocalPassword
    ? user.passwordHash
    : DUMMY_PASSWORD_HASH;
  const matches = await bcrypt.compare(password, hashToCheck);

  if (!user || !hasLocalPassword || !matches) {
    throw new HttpError(
      401,
      'INVALID_CREDENTIALS',
      'Invalid email or password.',
    );
  }

  const token = signToken(user._id.toString());
  return { token, user: formatUser(user) };
}

function pickVerifiedEmail(clerkUser) {
  const emails = clerkUser?.emailAddresses || [];
  if (emails.length === 0) return null;

  const primary = emails.find(
    (e) => e.id === clerkUser.primaryEmailAddressId,
  );
  if (primary?.verification?.status === 'verified') {
    return primary.emailAddress;
  }
  const verified = emails.find(
    (e) => e.verification?.status === 'verified',
  );
  return verified?.emailAddress || null;
}

export async function authenticateWithClerk({ clerkToken }) {
  const secretKey = process.env.CLERK_SECRET_KEY ?? env.CLERK_SECRET_KEY;
  if (!secretKey) {
    throw new HttpError(
      503,
      'CLERK_NOT_CONFIGURED',
      'Google sign-in via Clerk is not configured on the server.',
    );
  }

  const rawParties =
    process.env.CLERK_AUTHORIZED_PARTIES ?? env.CLERK_AUTHORIZED_PARTIES;
  const authorizedParties = rawParties
    ? rawParties
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  let payload;
  try {
    payload = await verifyToken(clerkToken, {
      secretKey,
      ...(authorizedParties?.length ? { authorizedParties } : {}),
    });
  } catch {
    throw new HttpError(
      401,
      'UNAUTHENTICATED',
      'Invalid or expired Clerk session token.',
    );
  }

  const clerkId = payload?.sub;
  if (!clerkId) {
    throw new HttpError(401, 'UNAUTHENTICATED', 'Invalid Clerk token subject.');
  }

  const clerk = createClerkClient({ secretKey });
  let clerkUser;
  try {
    clerkUser = await clerk.users.getUser(clerkId);
  } catch {
    throw new HttpError(
      401,
      'UNAUTHENTICATED',
      'Could not verify Clerk user profile.',
    );
  }

  const verifiedEmail = pickVerifiedEmail(clerkUser);
  if (!verifiedEmail) {
    throw new HttpError(
      401,
      'UNAUTHENTICATED',
      'A verified email address is required to sign in.',
    );
  }

  const normalizedEmail = verifiedEmail.trim().toLowerCase();
  const fullName = [clerkUser.firstName, clerkUser.lastName]
    .filter(Boolean)
    .join(' ')
    .trim();
  const displayName = (
    fullName ||
    clerkUser.username ||
    normalizedEmail.split('@')[0]
  ).slice(0, 60);

  let user = await User.findOne({ clerkId });
  if (!user) {
    user = await User.findOne({ email: normalizedEmail });
    if (user) {
      user.clerkId = clerkId;
      if (!user.name && displayName) user.name = displayName;
      await user.save();
    } else {
      try {
        user = await User.create({
          name: displayName,
          email: normalizedEmail,
          clerkId,
          authProvider: 'clerk',
        });
      } catch (err) {
        if (err?.code === 11000) {
          user =
            (await User.findOne({ clerkId })) ||
            (await User.findOne({ email: normalizedEmail }));
        } else {
          throw err;
        }
      }
    }
  }

  const token = signToken(user._id.toString());
  return { token, user: formatUser(user) };
}
