import { useState, FormEvent } from 'react';
import { api } from '../lib/api';
import { Button } from '../components/Button';
import { Input } from '../components/Input';

export default function LoginPage() {
  const [notice, setNotice] = useState<string | null>(null);

  function handlePasswordSubmit(e: FormEvent) {
    e.preventDefault();
    // The backend only implements real Google OAuth for this assignment
    // (see README) - email/password fields are kept for Figma parity but
    // intentionally aren't wired to a fake auth path.
    setNotice('Email/password sign-in isn\u2019t available in this build \u2014 please continue with Google.');
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-sm rounded-2xl border border-gray-100 bg-white p-8 shadow-sm">
        <h1 className="mb-6 text-center text-2xl font-bold text-gray-900">Login</h1>

        <a
          href={api.googleLoginUrl()}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-50 py-2.5 text-sm font-medium text-gray-800 transition hover:bg-emerald-100"
        >
          <GoogleIcon />
          Login with Google
        </a>

        <div className="my-5 flex items-center gap-3 text-xs text-gray-400">
          <span className="h-px flex-1 bg-gray-200" />
          or sign up through email
          <span className="h-px flex-1 bg-gray-200" />
        </div>

        <form onSubmit={handlePasswordSubmit} className="space-y-3">
          <Input type="email" placeholder="Email ID" className="bg-gray-100 border-none" required />
          <Input type="password" placeholder="Password" className="bg-gray-100 border-none" required />
          {notice && <p className="text-xs text-amber-600">{notice}</p>}
          <Button type="submit" className="w-full">
            Login
          </Button>
        </form>
      </div>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20.5H24v7h11.3c-1.6 4.6-6 8-11.3 8-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.1 8 3l5-5C33.6 6.1 29 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.2-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="M6.3 14.7l5.7 4.2C13.6 15.3 18.4 12 24 12c3.1 0 5.8 1.1 8 3l5-5C33.6 6.1 29 4 24 4c-7.5 0-14 4.1-17.7 10.2z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5 0 9.5-1.9 13-5l-6-4.9c-2 1.4-4.5 2.4-7 2.4-5.3 0-9.7-3.4-11.3-8l-6 4.6C9.9 39.9 16.4 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20.5H24v7h11.3c-.8 2.3-2.2 4.2-4.1 5.6l6 4.9C40.7 34.9 44 30 44 24c0-1.2-.1-2.4-.4-3.5z"
      />
    </svg>
  );
}
