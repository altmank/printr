import { ArrowRight, Check, FolderOpen, ImagePlus, Loader2, RotateCcw, RotateCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { useSettings } from '@/app/settings';
import { getPlatform } from '@/platform';
import { Button, cx, IconButton, Segmented, Sheet, toast, useIsPhone, type SegmentedOption } from '@/ui';
import type { ImageImportProps, ImageTarget } from '../types';
import { cropImage, decodeImage, ImageDecodeError, looksLikeImage, rotateImage } from './canvas';
import {
  applyAspect, bakeSize, initialCrop, presetAspect, rotatedSize, rotateRect, rotateTurns, roundRect,
  type AspectPreset, type Rect, type Size, type Turns,
} from './crop';
import { CropStage } from './CropStage';
import { defaultAdjust, ImageAdjustPanel, type ImageAdjust } from './ImageAdjustPanel';
import s from './ImageImport.module.css';

type Step = 'source' | 'crop' | 'adjust';

const STEP_NAME: Record<Step, string> = { source: 'Choose', crop: 'Crop', adjust: 'Adjust' };

const DEFAULT_TARGET: ImageTarget = { widthDots: 384, heightDots: 240 };

const PRESETS: SegmentedOption<AspectPreset>[] = [
  { value: 'fit', label: 'Fit box' },
  { value: 'free', label: 'Free' },
  { value: 'square', label: 'Square' },
  { value: 'original', label: 'Original' },
];

const ERROR_COPY: Record<ImageDecodeError['kind'] | 'no-image' | 'picker', string> = {
  'not-image': "That file isn't an image. Choose a PNG, JPEG, WebP, GIF or SVG.",
  'decode-failed':
    "That image couldn't be opened. It may be damaged or in a format this browser can't read. HEIC photos: save them as JPEG first.",
  'no-image': 'There is no image on the clipboard. Copy an image, then paste again.',
  picker: "The file picker didn't open. Try again, or drop the image here instead.",
};

const PASTE_KEY = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘V' : 'Ctrl+V';

/** Choose → crop → adjust → a baked PNG patch for an `image` element. */
export function ImageImport({ open, onOpenChange, onDone, target = DEFAULT_TARGET, initialFile }: ImageImportProps) {
  const settings = useSettings();
  const phone = useIsPhone();
  const box: Size = useMemo(() => ({ w: target.widthDots, h: target.heightDots }), [target.widthDots, target.heightDots]);

  const [step, setStep] = useState<Step>('source');
  const [base, setBase] = useState<ImageBitmap | null>(null);
  const [turns, setTurns] = useState<Turns>(0);
  const [preset, setPreset] = useState<AspectPreset>('fit');
  const [crop, setCrop] = useState<Rect | null>(null);
  const [adjust, setAdjust] = useState<ImageAdjust>(() => defaultAdjust(settings.dither));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  /** Off when `initialFile` skips the source step; back on if that file fails to open. */
  const [withSource, setWithSource] = useState(!initialFile);
  const loadSeq = useRef(0);
  const defaultDither = useRef(settings.dither);
  defaultDither.current = settings.dither;

  const steps: Step[] = withSource ? ['source', 'crop', 'adjust'] : ['crop', 'adjust'];
  const hasImage = base !== null;
  const rotated = useMemo(() => (base ? rotateImage(base, turns) : null), [base, turns]);
  const size: Size | null = rotated ? { w: rotated.width, h: rotated.height } : null;
  const aspect = size ? presetAspect(preset, box, size) : null;

  useEffect(() => () => base?.close(), [base]);

  const load = useCallback(
    async (blob: Blob, name = '') => {
      const seq = ++loadSeq.current;
      setLoading(true);
      setError(null);
      try {
        const bmp = await decodeImage(blob, name);
        if (seq !== loadSeq.current) {
          bmp.close();
          return;
        }
        const sz = { w: bmp.width, h: bmp.height };
        setBase(bmp);
        setTurns(0);
        setPreset('fit');
        setCrop(initialCrop(sz, presetAspect('fit', box, sz)));
        setStep('crop');
      } catch (err) {
        if (seq !== loadSeq.current) return;
        const message = ERROR_COPY[err instanceof ImageDecodeError ? err.kind : 'decode-failed'];
        if (hasImage) {
          toast.error(message); // keep the image being edited
        } else {
          setError(message);
          setWithSource(true);
          setStep('source');
        }
      } finally {
        if (seq === loadSeq.current) setLoading(false);
      }
    },
    [box, hasImage],
  );

  const loadRef = useRef(load);
  loadRef.current = load;

  // Fresh start on every open; `initialFile` skips the source step.
  useEffect(() => {
    if (!open) {
      loadSeq.current++;
      return;
    }
    setStep(initialFile ? 'crop' : 'source');
    setWithSource(!initialFile);
    setBase(null);
    setCrop(null);
    setError(null);
    setDragOver(false);
    setAdjust(defaultAdjust(defaultDither.current));
    if (initialFile) void loadRef.current(initialFile, initialFile instanceof File ? initialFile.name : '');
  }, [open, initialFile]);

  // Paste an image anywhere while the importer is open.
  useEffect(() => {
    if (!open) return;
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []);
      const file = files.find((f) => looksLikeImage(f.type, f.name));
      if (file) {
        e.preventDefault();
        void load(file, file.name);
      } else if (step === 'source') {
        setError(ERROR_COPY['no-image']);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [open, load, step]);

  const choose = async () => {
    try {
      const [file] = await getPlatform().files.open({ accept: ['image/*'] });
      if (file) await load(file.blob, file.name);
    } catch {
      setError(ERROR_COPY.picker);
    }
  };

  const onDragOver = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setDragOver(true);
  };
  const onDragLeave = (e: DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) void load(file, file.name);
    else setError(ERROR_COPY['not-image']);
  };

  const changePreset = (p: AspectPreset) => {
    setPreset(p);
    if (!size || !crop) return;
    const a = presetAspect(p, box, size);
    setCrop(p === 'original' ? initialCrop(size, a) : applyAspect(crop, a, size));
  };

  const rotate = (dir: 1 | -1) => {
    if (!size || !crop) return;
    const next = rotateTurns(turns, dir);
    const nextSize = rotatedSize(size.w, size.h, 1);
    setTurns(next);
    setCrop(applyAspect(rotateRect(crop, size.w, size.h, dir), presetAspect(preset, box, nextSize), nextSize));
  };

  const baked = useMemo(() => {
    if (step !== 'adjust' || !rotated || !crop) return null;
    const r = roundRect(crop);
    return cropImage(rotated, r, bakeSize(r, box));
  }, [step, rotated, crop, box]);

  const done = () => {
    if (!baked) return;
    onDone({
      patch: { src: baked.toDataURL('image/png'), ...adjust },
      naturalWidth: baked.width,
      naturalHeight: baked.height,
    });
    onOpenChange(false);
  };

  const index = steps.indexOf(step);
  const back = index > 0 ? steps[index - 1] : undefined;
  const footer = (
    <div className={s.footer}>
      <div className={s.progress} aria-label={`Step ${index + 1} of ${steps.length}: ${STEP_NAME[step]}`}>
        <span className={s.dots} aria-hidden>
          {steps.map((st, i) => (
            <span key={st} className={s.dot} data-state={i < index ? 'done' : i === index ? 'on' : undefined} />
          ))}
        </span>
        <span className={s.progressText} aria-hidden>
          {STEP_NAME[step]}
          <span className={s.progressOf}>
            {' '}
            {index + 1}/{steps.length}
          </span>
        </span>
      </div>
      <div className={s.actions}>
        {back ? (
          <Button variant="ghost" onClick={() => setStep(back)}>
            Back
          </Button>
        ) : (
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
        )}
        {step === 'crop' && (
          <Button variant="primary" trailingIcon={<ArrowRight />} disabled={!crop} onClick={() => setStep('adjust')}>
            Next
          </Button>
        )}
        {step === 'adjust' && (
          <Button variant="primary" icon={<Check />} disabled={!baked} onClick={done}>
            Use image
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Import image" footer={footer} width={960}>
      <div
        className={cx(s.root, step === 'source' && s.rootSource)}
        data-drag={dragOver || undefined}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {step === 'source' && (
          <div className={s.drop} data-over={dragOver || undefined}>
            <span className={s.dropIcon} aria-hidden>
              <ImagePlus />
            </span>
            <p className={s.dropTitle}>{phone ? 'Choose a photo or image' : 'Drop an image here'}</p>
            <p className={s.dropHelp}>
              {!phone && <span className={s.dropLine}>Or paste one with {PASTE_KEY}.</span>}
              <span className={s.dropLine}>PNG, JPEG, WebP, GIF or SVG.</span>
            </p>
            <Button variant="primary" size="lg" icon={<FolderOpen />} loading={loading} onClick={() => void choose()}>
              Choose image
            </Button>
            {error && (
              <p className={s.error} role="alert">
                {error}
              </p>
            )}
          </div>
        )}

        {step === 'crop' && (
          <div className={s.cropStep}>
            <div className={s.cropArea}>
              {rotated && crop ? (
                <CropStage image={rotated} crop={crop} aspect={aspect} onChange={setCrop} />
              ) : (
                <div className={s.placeholder}>
                  <Loader2 className={s.spin} aria-label="Opening image" />
                </div>
              )}
            </div>
            <div className={s.toolbar}>
              <Segmented aria-label="Crop shape" value={preset} onChange={changePreset} options={PRESETS} />
              <div className={s.rotate}>
                <IconButton label="Rotate left" icon={<RotateCcw />} disabled={!rotated} onClick={() => rotate(-1)} />
                <IconButton label="Rotate right" icon={<RotateCw />} disabled={!rotated} onClick={() => rotate(1)} />
              </div>
            </div>
          </div>
        )}

        {step === 'adjust' && baked && <ImageAdjustPanel image={baked} target={target} value={adjust} onChange={setAdjust} />}
      </div>
    </Sheet>
  );
}
