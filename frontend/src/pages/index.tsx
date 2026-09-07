import { useEffect } from 'react';
import { useRouter } from 'next/router';

// Landing route just forwards into the dashboard, which itself redirects to
// /login if there's no valid session.
export default function Home() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/dashboard');
  }, [router]);
  return null;
}
