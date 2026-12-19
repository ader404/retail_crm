'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ShieldAlert, ArrowLeft } from 'lucide-react';
import { useAuth } from '@/contexts/auth-context';

export default function ForbiddenPage() {
  const router = useRouter();
  const t = useTranslations('misc');
  const { getFirstAllowedRoute } = useAuth();

  return (
    <div className="min-h-screen flex items-center justify-center bg-background px-4">
      <div className="max-w-md w-full text-center">
        {/* Icon */}
        <div className="inline-flex items-center justify-center w-24 h-24 rounded-full bg-red-100 dark:bg-red-900/20 text-red-600 dark:text-red-400 mb-6">
          <ShieldAlert className="w-12 h-12" />
        </div>

        {/* Error Message */}
        <h1 className="text-5xl font-semibold tracking-tight text-foreground mb-4">{t('forbidden.code')}</h1>
        <h2 className="text-xl font-semibold text-foreground mb-4">
          {t('forbidden.title')}
        </h2>
        <p className="text-muted-foreground mb-8">
          {t('forbidden.description')}
        </p>

        {/* Actions */}
        <div className="space-y-3">
          <button
            onClick={() => router.back()}
            className="w-full h-11 flex items-center justify-center px-6 text-sm font-medium rounded-md text-primary-foreground bg-primary hover:bg-primary/90 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-ring transition-colors"
          >
            <ArrowLeft className="w-5 h-5 mr-2" />
            {t('forbidden.goBack')}
          </button>
          <button
            onClick={() => router.push(getFirstAllowedRoute())}
            className="w-full h-11 px-6 border border-input text-sm font-medium rounded-md text-foreground bg-card hover:bg-accent focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-ring transition-colors"
          >
            {t('forbidden.goToDashboard')}
          </button>
        </div>

        {/* Additional Info */}
        <div className="mt-8 p-4 bg-card rounded-md border border-border">
          <p className="text-sm text-muted-foreground">
            <strong className="text-foreground">{t('forbidden.needAccessTitle')}</strong>
            <br />
            {t('forbidden.needAccessDescription')}
          </p>
        </div>
      </div>
    </div>
  );
}
