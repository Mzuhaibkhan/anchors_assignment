import { z } from 'zod';
import {
  authenticateWithClerk,
  login,
  signup,
} from '../services/authService.js';

export const signupBodySchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(60),
    email: z.string().trim().email('Valid email is required'),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(72, 'Password cannot exceed 72 characters'),
  })
  .strict();

export const loginBodySchema = z
  .object({
    email: z.string().trim().email('Valid email is required'),
    password: z.string().min(1, 'Password is required').max(72),
  })
  .strict();

export const clerkBodySchema = z
  .object({
    token: z.string().min(1, 'Clerk session token is required'),
  })
  .strict();

export async function handleSignup(req, res) {
  const result = await signup(req.body);
  res.status(201).json(result);
}

export async function handleLogin(req, res) {
  const result = await login(req.body);
  res.status(200).json(result);
}

export async function handleClerkAuth(req, res) {
  const result = await authenticateWithClerk({ clerkToken: req.body.token });
  res.status(200).json(result);
}

export async function handleMe(req, res) {
  res.status(200).json({ user: req.user });
}
