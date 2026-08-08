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
 *
 * Motion follows the app's house curve (ease-out-expo, [0.16, 1, 0.3, 1]) and
 * is fully disabled under prefers-reduced-motion — an error screen is the last
 * place to make someone motion-sick.
 */
import { motion, useReducedMotion, type Variants } from 'framer-motion';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { useT } from '@/contexts/LanguageContext';
import medstocksyLogo from '@/assets/brand/medstocksy.png';

interface AppErrorScreenProps {
  title: string;
  description: string;
  /** Engineer-facing cause. Rendered in dev builds only. */
  devDetail?: string;
  onRetry?: () => void;
}

const EASE = [0.16, 1, 0.3, 1] as const;

export function AppErrorScreen({ title, description, devDetail, onRetry }: AppErrorScreenProps) {
  const t = useT();
  const reduceMotion = useReducedMotion();

  // With reduced motion every element simply appears: no travel, no scale,
  // no looping pulse.
  const container: Variants = {
    hidden: {},
    show: {
      transition: reduceMotion ? {} : { staggerChildren: 0.07, delayChildren: 0.12 },
    },
  };

  const item: Variants = {
    hidden: reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 },
    show: {
      opacity: 1,
      y: 0,
      transition: { duration: reduceMotion ? 0.2 : 0.5, ease: EASE },
    },
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background p-6">
      {/* Ambient drift — two soft orbs well below the content, purely
          atmospheric. Skipped entirely when motion is reduced. */}
      {!reduceMotion && (
        <>
          <motion.div
            aria-hidden
            className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-primary/10 blur-3xl"
            animate={{ x: [0, 40, 0], y: [0, 24, 0], scale: [1, 1.12, 1] }}
            transition={{ duration: 14, repeat: Infinity, ease: 'easeInOut' }}
          />
          <motion.div
            aria-hidden
            className="pointer-events-none absolute -bottom-32 -right-24 h-96 w-96 rounded-full bg-amber-500/10 blur-3xl"
            animate={{ x: [0, -32, 0], y: [0, -20, 0], scale: [1, 1.08, 1] }}
            transition={{ duration: 18, repeat: Infinity, ease: 'easeInOut', delay: 1.5 }}
          />
        </>
      )}

      <motion.div
        className="relative w-full max-w-md"
        variants={container}
        initial="hidden"
        animate="show"
      >
        <motion.div
          className="overflow-hidden rounded-2xl border bg-card/95 shadow-xl backdrop-blur-sm"
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 20, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: reduceMotion ? 0.2 : 0.55, ease: EASE }}
        >
          {/* Accent rule that draws itself across the top of the card. */}
          <motion.div
            className="h-1 origin-left bg-gradient-to-r from-amber-400 via-amber-500 to-primary"
            initial={reduceMotion ? { scaleX: 1 } : { scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: reduceMotion ? 0 : 0.8, ease: EASE, delay: 0.15 }}
          />

          <div className="p-8">
            <motion.img
              variants={item}
              src={medstocksyLogo}
              alt="Medstocksy"
              className="mb-7 h-8 w-auto"
            />

            {/* Warning mark with two pulse rings expanding out of it. This is
                the one looping animation, and it carries the "something needs
                attention" signal without a jarring colour flash. */}
            <motion.div variants={item} className="relative mb-5 h-14 w-14">
              {!reduceMotion && [0, 1].map((i) => (
                <motion.span
                  key={i}
                  aria-hidden
                  className="absolute inset-0 rounded-full bg-amber-500/25"
                  animate={{ scale: [1, 1.9], opacity: [0.55, 0] }}
                  transition={{
                    duration: 2.4,
                    repeat: Infinity,
                    ease: 'easeOut',
                    delay: i * 1.2,
                  }}
                />
              ))}
              <div className="relative flex h-14 w-14 items-center justify-center rounded-full bg-amber-500/15 ring-1 ring-amber-500/25">
                <AlertTriangle className="h-6 w-6 text-amber-600 dark:text-amber-400" />
              </div>
            </motion.div>

            <motion.h1
              variants={item}
              className="text-xl font-semibold tracking-tight text-foreground"
            >
              {title}
            </motion.h1>

            <motion.p
              variants={item}
              className="mt-2.5 text-sm leading-relaxed text-muted-foreground"
            >
              {description}
            </motion.p>

            <motion.button
              variants={item}
              onClick={onRetry ?? (() => window.location.reload())}
              whileHover={reduceMotion ? undefined : { scale: 1.02 }}
              whileTap={reduceMotion ? undefined : { scale: 0.98 }}
              transition={{ duration: 0.18, ease: EASE }}
              className="group mt-7 flex w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 py-3 text-sm font-medium text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <RefreshCw className="h-4 w-4 transition-transform duration-500 group-hover:rotate-180" />
              {t('btn.reload')}
            </motion.button>

            <motion.p
              variants={item}
              className="mt-4 text-center text-xs text-muted-foreground"
            >
              {t('error.contact_admin')}
            </motion.p>
          </div>
        </motion.div>

        {/* Dev only: the actual cause, so engineers are not left guessing. */}
        {import.meta.env.DEV && devDetail && (
          <motion.details
            variants={item}
            className="mt-4 rounded-xl border bg-muted/40 p-3 text-xs backdrop-blur-sm"
          >
            <summary className="cursor-pointer select-none font-medium text-muted-foreground hover:text-foreground">
              Technical details (development only)
            </summary>
            <pre className="mt-2 whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-muted-foreground">
              {devDetail}
            </pre>
          </motion.details>
        )}
      </motion.div>
    </div>
  );
}
