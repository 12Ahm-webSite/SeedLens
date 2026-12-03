'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function RootPage() {
  const router = useRouter();

  useEffect(() => {
    const search = window.location.search || '';
    const saved = localStorage.getItem('seedlens_locale');
    if (saved === 'ar' || saved === 'en') {
      router.replace(`/${saved}${search}`);
      return;
    }
    const navLang = (navigator.languages?.[0] || navigator.language || '').toLowerCase();
    const target = navLang === 'ar' || navLang.startsWith('ar-') ? 'ar' : 'en';
    router.replace(`/${target}${search}`);
  }, [router]);

  return null;
}
