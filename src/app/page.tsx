'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/store/authStore';
import { getToken } from '@/lib/token-storage';
import { dashboardHrefForRole } from '@/lib/roleAccess';

/**
 * Root route ("/").
 *
 * ISSUE-5 FIX: clicking the 3Boxes HRMS logo/name used to land here and
 * unconditionally redirect to /login — logging an authenticated user out of
 * their context visually. Now:
 *   • a live session (valid stored token) → the role-appropriate dashboard
 *   • no session → the login page, exactly as before
 * The actual authenticated pages keep their own guards, so nothing about
 * authentication security changes — only the landing decision here.
 */
export default function HomePage() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);

  useEffect(() => {
    const token = getToken();
    if (token) {
      const href = dashboardHrefForRole(user?.role);
      router.replace(href);
      return;
    }
    router.replace('/login');
  }, [router, user?.role]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-thb-background">
      <div className="text-center">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-gradient-to-br from-green-500 to-emerald-600 mb-4 shadow-lg shadow-green-500/25 animate-pulse-subtle">
          <svg
            className="animate-spin h-6 w-6 text-white"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
            />
          </svg>
        </div>
        <p className="text-sm text-thb-text-secondary font-medium">
          Redirecting...
        </p>
      </div>
    </div>
  );
}
