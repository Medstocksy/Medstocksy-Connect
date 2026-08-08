/**
 * Full-screen error state for failures that stop the app booting.
 *
 * Everything a pharmacy user sees here is plain language — no env var names,
 * no stack traces, no "schema cache" talk. The technical detail still matters
 * to whoever has to fix it, so it renders in development only, collapsed,
 * below the fold.
 *
 * Deliberately has no Supabase, auth or router dependency: it has to render
 * when those are exactly what failed.
 */
import { AlertTriangle } from 'lucide-react';
import { useT } from '@/contexts/LanguageContext';
import medstocksyLogo from '@/assets/brand/medstocksy.png';

interface AppErrorScreenProps {
  title: string;
  description: string;
  /** Engineer-facing cause. Rendered in dev builds only. */
  devDetail?: string;
  onRetry?: () => void;
}

export function AppErrorScreen({ title, description, devDetail, onRetry }: AppErrorScreenProps) {
  const t = useT();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-md">
        <div className="rounded-2xl border bg-card p-8 shadow-sm">
          <img src={medstocksyLogo} alt="Medstocksy" className="mb-6 h-8 w-auto" />

          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-amber-500/10">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
          </div>

          <h1 className="text-lg font-semibold text-foreground">{title}</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</p>

          <button
            onClick={onRetry ?? (() => window.location.reload())}
            className="mt-6 w-full rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            {t('btn.reload')}
          </button>

          <p className="mt-4 text-center text-xs text-muted-foreground">
            {t('error.contact_admin')}
          </p>
        </div>

        {/* Dev only: the actual cause, so engineers are not left guessing. */}
        {import.meta.env.DEV && devDetail && (
          <details className="mt-4 rounded-lg border bg-muted/30 p-3 text-xs">
            <summary className="cursor-pointer font-medium text-muted-foreground">
              Technical details (development only)
            </summary>
            <pre className="mt-2 whitespace-pre-wrap break-words font-mono text-[11px] text-muted-foreground">
              {devDetail}
            </pre>
          </details>
        )}
      </div>
    </div>
  );
}
