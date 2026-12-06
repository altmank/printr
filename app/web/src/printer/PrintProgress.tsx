import { Check, CircleAlert, CircleSlash, Clock, LoaderCircle } from 'lucide-react';
import { useEffect, useState, type CSSProperties } from 'react';
import { getSettings } from '@/app/settings';
import { getPlatform } from '@/platform';
import { Button, cx, Sheet, toast } from '@/ui';
import { ConnectSheet } from './ConnectSheet';
import s from './PrintProgress.module.css';
import { usePrinter } from './store';
import type { PrinterState, PrintHandle, PrintJob } from './types';
import { isWaitingForPrinter, jobFraction, jobHeadline, printedLabels } from './ui-printerText';

export interface PrintProgressProps {
  /** The job to follow, from `usePrinter().print(...)`. Default: the store's current job. */
  handle?: PrintHandle;
  /** `inline`: a compact bar for a footer or button area. `sheet`: its own Sheet that closes itself on success. */
  variant?: 'inline' | 'sheet';
  /** Retry after a failure (re-run the same print). Without it, Retry is hidden. */
  onRetry?: () => void;
  /** Sheet variant: called when it closes (done, cancelled or dismissed). */
  onClose?: () => void;
}

const AUTO_CLOSE_MS = 1200;

/** Toast + haptic once per finished job, even when several PrintProgress instances follow it. */
let lastFeedbackJobId: number | null = null;

function useFinishFeedback(job: PrintJob | null) {
  const id = job?.id;
  const status = job?.status;
  const done = job?.done ?? 0;
  useEffect(() => {
    if (id == null || (status !== 'done' && status !== 'failed') || lastFeedbackJobId === id) return;
    lastFeedbackJobId = id;
    if (status === 'done') toast.success(printedLabels(done));
    if (getSettings().haptics) getPlatform().haptics.notify(status === 'done' ? 'success' : 'error');
  }, [id, status, done]);
}

/** Follows `usePrinter().job`; the handle only picks the job. Cancel goes to the handle, else `cancel(job.id)`. */
export function PrintProgress({ handle, variant = 'inline', onRetry, onClose }: PrintProgressProps) {
  const printer = usePrinter();
  const job = printer.job && (!handle || printer.job.id === handle.jobId) ? printer.job : null;
  const [connectOpen, setConnectOpen] = useState(false);
  const [closedJobId, setClosedJobId] = useState<number | null>(null);
  useFinishFeedback(job);

  const open = job != null && job.id !== closedJobId;
  const close = () => {
    if (job) setClosedJobId(job.id);
    onClose?.();
  };

  // Sheet: close on its own shortly after success or cancel.
  const finished = variant === 'sheet' && open && (job.status === 'done' || job.status === 'cancelled');
  const jobId = job?.id;
  useEffect(() => {
    if (!finished || jobId == null) return;
    const t = setTimeout(() => {
      setClosedJobId(jobId);
      onClose?.();
    }, AUTO_CLOSE_MS);
    return () => clearTimeout(t);
  }, [finished, jobId, onClose]);

  const body = job && (
    <ProgressBody
      job={job}
      state={printer.state}
      deviceName={printer.device?.name}
      variant={variant}
      onCancel={handle ? () => handle.cancel() : () => printer.cancel(job.id)}
      {...(onRetry ? { onRetry } : {})}
      {...(variant === 'sheet' ? { onClose: close } : onClose ? { onClose } : {})}
      onConnect={() => setConnectOpen(true)}
    />
  );

  const connect = <ConnectSheet open={connectOpen} onOpenChange={setConnectOpen} />;

  if (variant === 'inline') {
    return (
      <>
        {body}
        {connect}
      </>
    );
  }
  return (
    <>
      <Sheet open={open} onOpenChange={(next) => !next && close()} title={job ? SHEET_TITLE[job.status] : 'Printing'} width={420}>
        {body}
      </Sheet>
      {connect}
    </>
  );
}

const SHEET_TITLE: Record<PrintJob['status'], string> = {
  queued: 'Printing',
  running: 'Printing',
  done: 'Printed',
  failed: 'Print failed',
  cancelled: 'Print cancelled',
};

interface BodyProps {
  job: PrintJob;
  state: PrinterState;
  deviceName: string | undefined;
  variant: 'inline' | 'sheet';
  onCancel: () => void;
  onRetry?: () => void;
  onClose?: () => void;
  onConnect: () => void;
}

function ProgressBody({ job, state, deviceName, variant, onCancel, onRetry, onClose, onConnect }: BodyProps) {
  const waiting = isWaitingForPrinter(job, state);
  const active = job.status === 'queued' || job.status === 'running';
  const fraction = jobFraction(job);
  const pct = Math.round(fraction * 100);
  const sub = subline(job, waiting, state === 'offline' && deviceName != null);
  const headline = jobHeadline(job, state, deviceName);

  return (
    <div className={cx(s.root, s[variant], s[job.status], waiting && s.waiting)}>
      <div className={s.top}>
        <span className={s.icon} aria-hidden>
          <StatusIcon job={job} waiting={waiting} />
        </span>
        <div className={s.text}>
          <p className={s.headline} role="status" aria-live="polite">
            {headline}
          </p>
          {sub && <p className={s.sub}>{sub}</p>}
        </div>
        {job.status === 'running' && <span className={s.pct}>{pct}%</span>}
      </div>

      {active && !waiting && (
        <div
          className={cx(s.track, job.status === 'queued' && s.indeterminate)}
          role="progressbar"
          aria-label="Print progress"
          aria-valuemin={0}
          aria-valuemax={100}
          {...(job.status === 'running' ? { 'aria-valuenow': pct, 'aria-valuetext': headline } : {})}
        >
          <span className={s.fill} style={{ '--p': fraction } as CSSProperties} />
        </div>
      )}

      <Actions job={job} waiting={waiting} onCancel={onCancel} onRetry={onRetry} onClose={onClose} onConnect={onConnect} />
    </div>
  );
}

function subline(job: PrintJob, waiting: boolean, offline: boolean): string | null {
  if (waiting) return offline ? 'Switch it on. It starts as soon as it connects.' : 'It starts as soon as a printer connects.';
  if (job.status === 'failed') return job.error?.message ?? 'The printer stopped before the job finished.';
  if (job.status === 'running') return 'Keep the printer on until it finishes.';
  return null;
}

function StatusIcon({ job, waiting }: { job: PrintJob; waiting: boolean }) {
  if (waiting) return <Clock />;
  switch (job.status) {
    case 'queued':
    case 'running':
      return <LoaderCircle className={s.spin} />;
    case 'done':
      return <Check />;
    case 'failed':
      return <CircleAlert />;
    case 'cancelled':
      return <CircleSlash />;
  }
}

function Actions({ job, waiting, onCancel, onRetry, onClose, onConnect }: Omit<BodyProps, 'state' | 'deviceName' | 'variant'> & { waiting: boolean }) {
  const active = job.status === 'queued' || job.status === 'running';
  const buttons = [];
  if (waiting) {
    buttons.push(
      <Button key="connect" variant="primary" onClick={onConnect}>
        Connect
      </Button>,
    );
  }
  if (active) {
    buttons.push(
      <Button key="cancel" variant={waiting ? 'ghost' : 'secondary'} onClick={onCancel}>
        Cancel
      </Button>,
    );
  }
  if (job.status === 'failed' && onRetry) {
    buttons.push(
      <Button key="retry" variant="primary" onClick={onRetry}>
        Retry
      </Button>,
    );
  }
  if (!active && onClose && job.status !== 'done') {
    buttons.push(
      <Button key="close" variant={job.status === 'failed' && onRetry ? 'ghost' : 'secondary'} onClick={onClose}>
        Close
      </Button>,
    );
  }
  if (buttons.length === 0) return null;
  return <div className={s.actions}>{buttons}</div>;
}
