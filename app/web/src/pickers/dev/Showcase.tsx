import { useEffect, useState } from 'react';
import { PrinterChipView, type PrinterSnapshot } from '@/printer';
import { ShowcaseCard, ShowcaseGroup } from '@/dev/ShowcaseCard';
import { ComponentBrowserPanel } from '../components/ComponentBrowser';
import { COMPONENT_FIXTURES } from '../components/fixtures';
import { IconPickerPanel } from '../icons/IconPicker';
import { ImageAdjustPanel } from '../image/ImageAdjustPanel';
import { ComponentDragDemo } from './ComponentDragDemo';
import { makePhoto } from './photo';
import s from './Showcase.module.css';

type ChipSnapshot = Pick<PrinterSnapshot, 'state' | 'device' | 'battery' | 'lastError' | 'job' | 'releaseAt'>;
const dev = { id: 'mock-3a1f', name: 'P1L-3A1F' };
const base: ChipSnapshot = { state: 'disconnected', device: null, battery: null, lastError: null, job: null, releaseAt: null };
const CHIP_STATES: { label: string; snap: ChipSnapshot }[] = [
  { label: 'No printer', snap: base },
  { label: 'Connecting', snap: { ...base, state: 'connecting', device: dev } },
  { label: 'Connected', snap: { ...base, state: 'connected', device: dev, battery: 82 } },
  { label: 'Low battery', snap: { ...base, state: 'connected', device: dev, battery: 12 } },
  {
    label: 'Printing',
    snap: { ...base, state: 'printing', device: dev, battery: 78, job: { id: 1, total: 10, done: 3, labelProgress: 0.4, status: 'running' } },
  },
  {
    label: 'Error',
    snap: {
      ...base,
      state: 'error',
      device: dev,
      lastError: { code: 'disconnected', title: 'Printer disconnected', message: 'Press the power button and try again.', action: 'reconnect' },
    },
  },
  { label: 'Bluetooth off', snap: { ...base, state: 'off' } },
  { label: 'Unsupported', snap: { ...base, state: 'unsupported' } },
];

/** The generated photo, decoded and center-cropped to the 30×50 aspect, for the adjust demo. */
function usePhoto(): ImageBitmap | null {
  const [img, setImg] = useState<ImageBitmap | null>(null);
  useEffect(() => {
    let live = true;
    void makePhoto()
      .then((b) => createImageBitmap(b, 0, 150, 1600, 1000))
      .then((bm) => {
        if (live) setImg(bm);
        else bm.close();
      });
    return () => {
      live = false;
    };
  }, []);
  return img;
}

/** Pickers + printer part of the #/ui "Label design" sheet (p1-ux-pickers). */
export function Showcase() {
  const [pickedIcon, setPickedIcon] = useState('lucide:flame');
  const [pickedComponent, setPickedComponent] = useState('');
  const photo = usePhoto();
  return (
    <>
      <ShowcaseGroup title="Component library">
        <ShowcaseCard title="Drag a component onto the label" note="Sample components (the library ships real ones soon). Drop places an instance where it lands." wide>
          <ComponentDragDemo />
        </ShowcaseCard>
        <ShowcaseCard title="Component browser" note={pickedComponent ? `Picked ${pickedComponent}` : 'Rendered previews, params and natural size.'} wide>
          <div className={s.panelFrame}>
            <ComponentBrowserPanel source={COMPONENT_FIXTURES} onPick={setPickedComponent} />
          </div>
        </ShowcaseCard>
      </ShowcaseGroup>

      <ShowcaseGroup title="Icons and images">
        <ShowcaseCard title="Icon picker" note={`Search, categories, recents, keyboard. Preview prints 1-bit at real size and 4×. Picked ${pickedIcon}.`} wide>
          <div className={s.panelFrame}>
            <IconPickerPanel current={pickedIcon} onPick={setPickedIcon} />
          </div>
        </ShowcaseCard>
        <ShowcaseCard title="Image import: adjust" note="Original next to the live 1-bit dither at true dots (30×50 mm box)." wide>
          <div className={s.panelFrame}>
            {photo ? <ImageAdjustPanel image={photo} target={{ widthDots: 384, heightDots: 240 }} /> : <div className={s.loading}>Loading photo…</div>}
          </div>
        </ShowcaseCard>
      </ShowcaseGroup>

      <ShowcaseGroup title="Printer">
        <ShowcaseCard title="Printer chip" note="Every state, from the mock printer. Click opens the connect sheet in the app." wide>
          <div className={s.chipRow}>
            {CHIP_STATES.map(({ label, snap }) => (
              <figure key={label} className={s.chipCell}>
                <PrinterChipView snapshot={snap} />
                <figcaption>{label}</figcaption>
              </figure>
            ))}
          </div>
        </ShowcaseCard>
      </ShowcaseGroup>
    </>
  );
}
