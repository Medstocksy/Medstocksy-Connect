/**
 * Bulk-send for today's pending reminders.
 *
 * Mirrors CampaignSendDialog's two modes: if the openWA bot is online the whole
 * batch fires automatically with human-pacing between sends; otherwise the
 * staff walks a one-at-a-time click-to-chat queue (each compose window needs
 * its own user gesture, so a manual batch cannot be automated).
 *
 * Rule 9 compliance:
 *   • opted-out customers are removed from the queue before it starts
 *   • crm_can_send_now() is re-checked before EVERY bot send, so a batch that
 *     runs into the hourly cap or the end of the send window stops there
 *     instead of blowing through it
 *   • every send is written to crm_messages + crm_send_log via logManualSend
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Loader2, Send, Bot, Hand, CheckCircle2, AlertCircle, BellRing, BellOff,
} from 'lucide-react';
import { useActivePharmacy } from '@/contexts/PharmacyContext';
import { useT } from '@/contexts/LanguageContext';
import {
  listDueReminders, markReminderSent, renderReminderMessage, type DueReminder,
} from '@/lib/api/reminders';
import {
  isBotConfigured, getBotStatus, sendViaBot, openWhatsAppCompose, logManualSend, canSendNow,
} from '@/lib/api/messages';
import { cn } from '@/lib/utils';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

interface SendAllTodayDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type Phase = 'idle' | 'sending' | 'done';

/** Matches the pacing CampaignSendDialog uses between automated sends. */
const BOT_SEND_DELAY_MS = 1500;

export function SendAllTodayDialog({ open, onOpenChange }: SendAllTodayDialogProps) {
  const t = useT();
  const { pharmacyId } = useActivePharmacy();
  const qc = useQueryClient();

  const [phase, setPhase] = useState<Phase>('idle');
  const [index, setIndex] = useState(0);
  const [sentCount, setSentCount] = useState(0);
  const [failedCount, setFailedCount] = useState(0);
  const [stoppedByLimit, setStoppedByLimit] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef(false);

  const { data: due = [], isLoading } = useQuery<DueReminder[]>({
    queryKey: ['due-reminders', pharmacyId],
    queryFn: () => listDueReminders(pharmacyId),
    enabled: open && !!pharmacyId,
  });

  const { data: botStatus } = useQuery({
    queryKey: ['bot-status-send-all'],
    enabled: open && isBotConfigured(),
    queryFn: () => getBotStatus(),
    staleTime: 10_000,
  });
  const botReady = isBotConfigured() && botStatus?.ready === true;

  const { data: canSend } = useQuery({
    queryKey: ['can-send-now', pharmacyId],
    queryFn: () => canSendNow(pharmacyId),
    enabled: open && !!pharmacyId,
    staleTime: 30_000,
  });

  // Never queue an opted-out customer, or a row missing the template/customer
  // join it needs to render a message.
  const { queue, optedOutCount } = useMemo(() => {
    const sendable = due.filter((r) => r.customer && r.template);
    return {
      queue: sendable.filter((r) => r.customer?.whatsapp_opted_in),
      optedOutCount: sendable.filter((r) => !r.customer?.whatsapp_opted_in).length,
    };
  }, [due]);

  useEffect(() => {
    if (!open) return;
    setPhase('idle'); setIndex(0); setSentCount(0); setFailedCount(0);
    setStoppedByLimit(false); setError(null);
    cancelRef.current = false;
  }, [open]);

  const refreshCounts = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['due-reminders', pharmacyId] }),
      qc.invalidateQueries({ queryKey: ['reminders-today', pharmacyId] }),
      qc.invalidateQueries({ queryKey: ['scheduled-reminders'] }),
      qc.invalidateQueries({ queryKey: ['whatsapp-health', pharmacyId] }),
      qc.invalidateQueries({ queryKey: ['dashboard', pharmacyId] }),
    ]);
  };

  /** Send one reminder. Returns false on failure so the batch can keep going. */
  const sendOne = async (r: DueReminder): Promise<boolean> => {
    if (!r.customer || !r.template) return false;
    try {
      const body = await renderReminderMessage({
        body: r.template.body,
        customerName: r.customer.name,
        customerPhone: r.customer.phone,
        storedVars: r.variables,
        pharmacyId,
      });

      let messageId: string | undefined;
      if (botReady) {
        const res = await sendViaBot({ phone: r.customer.phone, body });
        messageId = res.messageId;
      } else {
        const opened = openWhatsAppCompose({ phone: r.customer.phone, body });
        if (!opened) throw new Error('Popup blocked.');
      }

      const logged = await logManualSend({
        pharmacyId,
        customerId: r.customer.id,
        phone: r.customer.phone,
        body,
        templateId: r.template.id,
      });
      await markReminderSent(r.id, messageId ?? logged.messageId);
      return true;
    } catch (e) {
      console.error('[send all today]', e);
      return false;
    }
  };

  // ── Bot mode: fire the whole queue, pacing + re-checking the limiter ──────
  const runBotBatch = async () => {
    setPhase('sending'); setError(null); setStoppedByLimit(false);
    cancelRef.current = false;
    let sent = 0;
    let failed = 0;

    for (let i = 0; i < queue.length; i++) {
      if (cancelRef.current) break;

      // Re-check before each send: a long batch can cross the hourly cap or
      // run past the send window, and Rule 9 says we stop rather than push on.
      const stillAllowed = await canSendNow(pharmacyId).catch(() => true);
      if (!stillAllowed) { setStoppedByLimit(true); break; }

      setIndex(i);
      const r = queue[i];
      if (!r) continue;
      const ok = await sendOne(r);
      if (ok) { sent += 1; setSentCount(sent); }
      else { failed += 1; setFailedCount(failed); }

      if (i < queue.length - 1) {
        await new Promise((res) => setTimeout(res, BOT_SEND_DELAY_MS));
      }
    }

    await refreshCounts();
    setPhase('done');
  };

  // ── Manual mode: one compose window at a time, advanced by the operator ───
  const startManual = async () => {
    setPhase('sending'); setError(null);
    const first = queue[0];
    if (!first) { setPhase('done'); return; }
    setIndex(0);
    const ok = await sendOne(first);
    if (ok) setSentCount(1); else setFailedCount(1);
  };

  const manualNext = async () => {
    const nextIdx = index + 1;
    if (nextIdx >= queue.length) {
      await refreshCounts();
      setPhase('done');
      return;
    }
    const stillAllowed = await canSendNow(pharmacyId).catch(() => true);
    if (!stillAllowed) {
      setStoppedByLimit(true);
      await refreshCounts();
      setPhase('done');
      return;
    }
    const r = queue[nextIdx];
    if (!r) return;
    setIndex(nextIdx);
    const ok = await sendOne(r);
    if (ok) setSentCount((c) => c + 1); else setFailedCount((c) => c + 1);
  };

  const total = queue.length;
  const current = queue[index];
  const pct = total > 0 ? Math.round(((phase === 'done' ? total : index) / total) * 100) : 0;
  const blocked = canSend === false;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (phase !== 'sending') onOpenChange(v); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BellRing className="h-4 w-4 text-primary" />
            {t('remall.title')}
          </DialogTitle>
          <DialogDescription>{t('remall.subtitle')}</DialogDescription>
        </DialogHeader>

        {/* Queue size + send mode */}
        <div className="flex items-center gap-3 rounded-xl border bg-card/40 p-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <BellRing className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-2xl font-bold tabular-nums leading-none">
              {isLoading ? '…' : total}
            </div>
            <div className="text-[11px] text-muted-foreground">{t('remall.queued')}</div>
          </div>
          <span className={cn(
            'inline-flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-semibold uppercase tracking-wider',
            botReady
              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
          )}>
            {botReady
              ? <><Bot className="h-3 w-3" /> {t('csend.mode_auto')}</>
              : <><Hand className="h-3 w-3" /> {t('csend.mode_manual')}</>}
          </span>
        </div>

        {optedOutCount > 0 && (
          <div className="flex items-start gap-1.5 rounded-md bg-muted px-3 py-2 text-[11px] text-muted-foreground">
            <BellOff className="mt-0.5 h-3 w-3 shrink-0" />
            <span>{t('remall.skipped_optout').replace('{n}', String(optedOutCount))}</span>
          </div>
        )}

        {blocked && phase === 'idle' && (
          <div className="flex items-start gap-1.5 rounded-md bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
            <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
            <span>{t('bell.cant_send_now')}</span>
          </div>
        )}

        {phase !== 'idle' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium">
                {phase === 'done' ? t('csend.complete') : t('csend.in_progress')}
              </span>
              <span className="font-mono text-muted-foreground">
                {phase === 'done' ? total : index + 1} / {total}
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
            </div>

            {phase === 'sending' && current && !botReady && (
              <div className="rounded-md border bg-muted/30 p-2 text-xs">
                <div className="font-semibold">
                  {current.customer?.name}{' '}
                  <span className="font-mono text-muted-foreground">{current.customer?.phone}</span>
                </div>
                <p className="mt-1 text-muted-foreground">{t('remall.manual_hint')}</p>
              </div>
            )}

            {phase === 'done' && (
              <div className="flex items-center gap-1.5 rounded-md bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {t('csend.sent_summary')
                  .replace('{sent}', String(sentCount))
                  .replace('{total}', String(total))}
              </div>
            )}

            {failedCount > 0 && (
              <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-[11px] text-destructive">
                {t('remall.failed').replace('{n}', String(failedCount))}
              </div>
            )}

            {stoppedByLimit && (
              <div className="flex items-start gap-1.5 rounded-md bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
                <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
                <span>{t('remall.stopped_rate_limit')}</span>
              </div>
            )}
          </div>
        )}

        {error && (
          <div className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}
          </div>
        )}

        <DialogFooter className="flex-wrap gap-2">
          {phase === 'idle' && (
            <>
              <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('btn.cancel')}</Button>
              <Button
                onClick={() => (botReady ? runBotBatch() : startManual())}
                disabled={isLoading || total === 0 || blocked}
              >
                <Send className="h-4 w-4" />
                {botReady
                  ? t('remall.send_auto').replace('{n}', String(total))
                  : t('csend.send_manual')}
              </Button>
            </>
          )}

          {phase === 'sending' && botReady && (
            <Button variant="ghost" onClick={() => { cancelRef.current = true; }}>
              <Loader2 className="h-4 w-4 animate-spin" />
              {t('csend.stop')}
            </Button>
          )}

          {phase === 'sending' && !botReady && (
            <Button onClick={manualNext}>
              {index + 1 >= total ? t('csend.finish') : t('bell.queue_next')}
            </Button>
          )}

          {phase === 'done' && (
            <Button onClick={() => onOpenChange(false)}>{t('csend.close')}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
