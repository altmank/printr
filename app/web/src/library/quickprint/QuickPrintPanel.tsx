/**
 * Quick print body: a crisp live preview, the auto-generated form, copies and the Print button.
 * Wide containers put the preview left and the form right; narrow ones (phone, a ~560 px showcase card) stack them.
 */
import type { FieldValues, Template } from '@p1l/core';
import { AlertTriangle, Eraser, Printer, RotateCcw } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { PrintProgress } from '@/printer';
import { Button, Kbd, Segmented, Select, StickBands, StickHint, Stepper, Tooltip, cx } from '@/ui';
import { FieldForm } from './FieldInput';
import { MAX_COPIES, printButtonText } from './logic';
import { PresetBar } from './PresetBar';
import { NATIVE, useStock } from './stock';
import { useQuickPrint, type PreviewCopy, type QuickPrintPreview, type QuickPrintState } from './useQuickPrint';
import s from './QuickPrintPanel.module.css';

export interface QuickPrintPanelProps {
  template: Template;
  /** Store id: last values are loaded from it and recorded after a successful print. */
  templateId?: string;
  /** No printer: Print renders the bitmaps and shows a toast instead. */
  dryRun?: boolean;
  /** Tighter spacing and a smaller preview (cards, embeds). */
  compact?: boolean;
  /** Phone screen: the preview sticks to the top and the Print bar is fixed to the bottom. */
  phone?: boolean;
  className?: string;
  /** Start from these values instead of the label's last ones (reprint, preset "Edit first"). */
  initialValues?: FieldValues | undefined;
  /** Stock option to start on (`roll:<id>`, `size:50x80`). */
  initialStock?: string | undefined;
  /** Show the template's presets above the form (needs `templateId`). */
  presets?: boolean;
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * How big the preview is: `width` in CSS px and `scale`, the integer device pixels per dot to draw at. From 2 device
 * px per dot up the preview snaps down to a whole multiple, so every dot is the same crisp square (a 50x80 label in a
 * wide box would otherwise stretch 2 px dots to an uneven 2.4). Below that it fills the box from a larger render,
 * scaled down smoothly (`exact` false), so a small phone preview doesn't drop to half size or show uneven rows.
 */
function usePreviewFit(dotsW: number, dotsH: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ scale: 0, width: 0, exact: true });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const dpr = window.devicePixelRatio || 1;
      const cs = getComputedStyle(el);
      const w = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const h = el.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const ratio = Math.min((w * dpr) / dotsW, (h * dpr) / dotsH);
      if (!(ratio > 0)) return;
      const next = ratio >= 2
        ? { scale: Math.floor(ratio), width: (Math.floor(ratio) * dotsW) / dpr, exact: true }
        : { scale: Math.ceil(ratio), width: (ratio * dotsW) / dpr, exact: false };
      setFit((cur) => (cur.scale === next.scale && cur.exact === next.exact && Math.abs(cur.width - next.width) < 0.5 ? cur : next));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    mq.addEventListener('change', update);
    return () => {
      ro.disconnect();
      mq.removeEventListener('change', update);
    };
  }, [dotsW, dotsH]);
  return { ref, ...fit };
}

function PreviewCanvas({ preview, width, exact, label }: { preview: QuickPrintPreview; width: number; exact: boolean; label: string }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const c = preview.canvas;
    c.className = s.canvas ?? '';
    c.style.width = `${width}px`;
    c.style.height = `${(width * c.height) / c.width}px`;
    c.style.imageRendering = exact ? 'pixelated' : 'auto';
    if (c.parentElement !== host.current) host.current?.replaceChildren(c);
  }, [preview, width, exact]);
  // The label box: canvas plus "may stick" row highlights, sized exactly to the canvas so rows line up.
  return (
    <div className={s.canvasHost} role="img" aria-label={label}>
      <div className={s.labelBox}>
        <div ref={host} />
        <StickBands bands={preview.stick} heightDots={preview.heightDots} />
      </div>
    </div>
  );
}

export function QuickPrintPanel({
  template, templateId, dryRun = false, compact = false, phone = false, className, initialValues, initialStock, presets = false,
}: QuickPrintPanelProps) {
  const stock = useStock(template, initialStock);
  const dims = stock.dims;
  const fit = usePreviewFit(dims.width, dims.height);
  const stockLabel = stock.value !== NATIVE ? stock.options.find((o) => o.value === stock.value)?.label : undefined;
  const qp = useQuickPrint({
    template, templateId, dryRun, previewScale: fit.scale, media: stock.media, initialValues,
    stock: stockLabel ? { key: stock.value, label: stockLabel } : undefined,
  });
  const printRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const canPrint = !qp.invalidReason && !qp.busy;
  const firstRange = qp.ranges.values().next().value;
  const shortcut = isMac ? '⌘ Enter' : 'Ctrl Enter';

  // Enter moves to the next input (the Print button after the last); Cmd/Ctrl+Enter prints from anywhere in the form.
  const onKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    // Dialogs opened from inside the form (preset name) are portalled elsewhere in the DOM but still bubble here in React.
    if (!formRef.current?.contains(e.target as Node)) return;
    const target = e.target as HTMLElement;
    if (e.metaKey || e.ctrlKey) {
      e.preventDefault();
      // Blur first so number fields commit, then press Print once React has re-rendered with the new values.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      requestAnimationFrame(() => printRef.current?.click());
      return;
    }
    if (target instanceof HTMLTextAreaElement || target.tagName === 'BUTTON') return;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
    e.preventDefault();
    const inputs = [...(formRef.current?.querySelectorAll<HTMLElement>('input:not([type=hidden]):not(:disabled), select, textarea') ?? [])];
    const next = inputs[inputs.indexOf(target) + 1];
    requestAnimationFrame(() => (next ?? printRef.current)?.focus());
  };

  const printButton = (
    <Button
      ref={printRef}
      type="submit"
      variant="primary"
      size="lg"
      block
      icon={<Printer />}
      loading={qp.busy}
      disabled={!canPrint}
      aria-describedby={qp.invalidReason ? `${formId(templateId)}-why` : undefined}
    >
      {printButtonText(qp.copies, dryRun)}
    </Button>
  );

  return (
    <div
      className={cx(s.root, compact && s.compact, phone && s.phone, className)}
      style={{ '--aspect': dims.height / dims.width } as CSSProperties}
    >
      <div className={s.panel}>
        <div className={s.previewCol}>
          <div ref={fit.ref} className={s.stage}>
            {qp.preview ? (
              <PreviewCanvas preview={qp.preview} width={fit.width} exact={fit.exact} label={`Preview of ${template.name}`} />
            ) : (
              <div className={s.placeholder} aria-hidden />
            )}
          </div>
          <PreviewMeta qp={qp} />
        </div>
  
        <form
          ref={formRef}
          id={formId(templateId)}
          className={s.side}
          onKeyDown={onKeyDown}
          onSubmit={(e) => {
            e.preventDefault();
            // A dialog's own form (e.g. "Save as preset") bubbles its submit here through the React portal: not a print.
            if (e.target !== e.currentTarget) return;
            void qp.print();
          }}
          noValidate
        >
          {qp.fields.length > 0 && (
            <div className={s.formHead}>
              {presets && templateId && (
                <PresetBar templateId={templateId} template={template} values={qp.values} onApply={qp.applyValues} />
              )}
              <ValueTools qp={qp} />
            </div>
          )}
          <div className={s.fields}>
            {qp.fields.length > 0 ? (
              <FieldForm
                fields={qp.fields}
                values={qp.values}
                onChange={qp.setValue}
                warnings={qp.warnedFields}
                ranges={qp.ranges}
                steps={qp.steps}
                onStepChange={qp.setStep}
                quiet={qp.quietFields}
              />
            ) : (
              <p className={s.noFields}>This label has nothing to fill in. Choose how many to print.</p>
            )}
          </div>
  
          <div className={s.footer}>
            {stock.options.length > 1 && (
              <div className={s.copiesRow}>
                <label className={s.copiesLabel} htmlFor={`${formId(templateId)}-stock`}>
                  Print on
                </label>
                <Select
                  id={`${formId(templateId)}-stock`}
                  className={s.stock}
                  value={stock.value}
                  onChange={(e) => stock.setValue(e.target.value)}
                  options={[...stock.options]}
                />
              </div>
            )}
            <div className={s.copiesRow}>
              <span className={s.copiesLabel}>Copies</span>
              <Stepper aria-label="Copies" value={qp.copies} onChange={qp.setCopies} min={1} max={MAX_COPIES} />
            </div>
            {firstRange && qp.copies > 1 && <p className={s.range}>{firstRange}</p>}
            {qp.invalidReason ? (
              <Tooltip content={qp.invalidReason}>
                <span className={s.disabledWrap}>{printButton}</span>
              </Tooltip>
            ) : (
              printButton
            )}
            <p className={s.why} id={`${formId(templateId)}-why`} aria-live="polite">
              {qp.invalidReason ?? (qp.printerOffline ? (
                "Printer offline: labels print when it's back"
              ) : (
                <span className={s.kbdHint}>
                  <Kbd>{shortcut}</Kbd> prints
                </span>
              ))}
            </p>
          </div>
        </form>
      </div>
      {qp.handle && <PrintProgress handle={qp.handle} variant="sheet" onRetry={qp.retry} onClose={qp.closeProgress} />}
    </div>
  );
}

/** Clear (empty every field to type fresh values) and Reset (the template's defaults). Both undo from the toast. */
function ValueTools({ qp }: { qp: QuickPrintState }) {
  return (
    <div className={s.valueTools}>
      <span className={s.valueTitle}>Values</span>
      <span className={s.valueActions}>
        <Tooltip content="Empty every field to type new values">
          <Button size="sm" variant="ghost" icon={<Eraser />} disabled={qp.isClear} onClick={qp.clearAll}>
            Clear
          </Button>
        </Tooltip>
        <Tooltip content="Back to the label's default values">
          <Button size="sm" variant="ghost" icon={<RotateCcw />} disabled={qp.isDefault} onClick={qp.resetToDefaults}>
            Reset
          </Button>
        </Tooltip>
      </span>
    </div>
  );
}

function formId(templateId: string | undefined) {
  return `qp-${(templateId ?? 'preview').replace(/[^\w-]/g, '-')}`;
}

function PreviewMeta({ qp }: { qp: QuickPrintState }) {
  const warnings = qp.preview?.warnings ?? [];
  return (
    <div className={s.meta}>
      {qp.perCopy && qp.copies > 1 && (
        <Segmented<PreviewCopy>
          aria-label="Preview copy"
          value={qp.previewCopy}
          onChange={qp.setPreviewCopy}
          options={[
            { value: 'first', label: 'Copy 1' },
            { value: 'last', label: `Copy ${qp.copies}` },
          ]}
        />
      )}
      {qp.previewError && (
        <p className={cx(s.warning, s.danger)} role="alert">
          <AlertTriangle aria-hidden /> Couldn't draw the preview: {qp.previewError}
        </p>
      )}
      {warnings.map((w) => (
        <p key={w.elementId} className={s.warning} role="status">
          <AlertTriangle aria-hidden /> {w.message}
        </p>
      ))}
      <StickHint bands={qp.preview?.stick} />
      {(qp.preview?.problems ?? []).map((m) => (
        <p key={m} className={cx(s.warning, s.quiet)} role="status">
          <AlertTriangle aria-hidden /> Can't draw: {m}
        </p>
      ))}
    </div>
  );
}
