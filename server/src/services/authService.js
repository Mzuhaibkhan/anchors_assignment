import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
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

  const hashToCheck = user ? user.passwordHash : DUMMY_PASSWORD_HASH;
  const matches = await bcrypt.compare(password, hashToCheck);

  if (!user || !matches) {
    throw new HttpError(
      401,
      'INVALID_CREDENTIALS',
      'Invalid email or password.',
    );
  }

  const token = signToken(user._id.toString());
  return { token, user: formatUser(user) };
}
