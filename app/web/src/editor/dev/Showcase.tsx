import { useState, type ReactNode } from 'react';
import { useEditorStore } from '../model/context';
import type { Template } from '@p1l/core';
import { ShowcaseCard, ShowcaseGroup } from '@/dev/ShowcaseCard';
import { EditorCanvas } from '../canvas';
import { setMedia } from '../model/commands';
import { EditorProvider } from '../model/context';
import { sampleDoc } from '../model/sample';
import type { Guide } from '../model/snap';
import { createEditorStore } from '../model/store';
import { zoneSel, type UiState } from '../model/types';
import { Inspector, LayersPanel } from '../panels';
import { MediaSizePanel } from '../media/MediaSizePanel';
import { DEFAULT_SPEC, specFromMedia, toMedia, type MediaSpec } from '../media/spec';
import { boxesDoc, elementsDoc, zonesDoc } from './scenes';
import s from './Showcase.module.css';

/** One live editor (own store) in a fixed-size frame. */
function Scene({ doc, ui, children, prepare }: {
  doc: () => Template;
  ui?: Partial<UiState>;
  children: ReactNode;
  prepare?: (store: ReturnType<typeof createEditorStore>) => void;
}) {
  const [store] = useState(() => {
    const st = createEditorStore(doc(), ui);
    prepare?.(st);
    return st;
  });
  return <EditorProvider value={store}>{children}</EditorProvider>;
}

function Frame({ children, tall, height }: { children: ReactNode; tall?: boolean; height?: number }) {
  return (
    <div className={tall ? s.frameTall : s.frame} style={height ? { height } : undefined}>
      {children}
    </div>
  );
}

const still = { interactive: false } as const;

/** Snap demo: the QR being dragged lines up with the title's left edge and sits 3 mm from the divider. */
const SNAP_GUIDES: readonly Guide[] = [
  { axis: 'x', pos: 292, from: 12, to: 208 },
  { axis: 'y', pos: 96, from: 276, to: 372 },
  { axis: 'x', pos: 284, from: 136, to: 136, label: '2.0' },
];

/** Smart spacing: three equal gaps between the boxes. */
const SPACING_GUIDES: readonly Guide[] = [
  { axis: 'y', pos: 46, from: 122, to: 138, label: '2.0' },
  { axis: 'y', pos: 46, from: 246, to: 262, label: '2.0' },
];

const CUSTOM_40X60: MediaSpec = { ...DEFAULT_SPEC, widthMm: 40, lengthMm: 60 };

const withSpec = (doc: Template, spec: MediaSpec): Template => ({ ...doc, media: toMedia(spec, doc.media.margin) });

/** MediaSizePanel driving a live canvas: each change is one undoable "Label size" step on the document. */
function StockPanel() {
  const store = useEditorStore();
  const [spec, setSpec] = useState(() => specFromMedia(store.getState().doc.media));
  return (
    <div className={s.stock}>
      <div className={s.panel}>
        <MediaSizePanel
          value={spec}
          onChange={(next) => {
            setSpec(next);
            store.transact('Label size', (d) => {
              d.media = toMedia(next, d.media.margin);
            });
          }}
        />
      </div>
      <Frame tall><EditorCanvas {...still} /></Frame>
    </div>
  );
}

function StockDemo() {
  return <Scene doc={() => withSpec(sampleDoc(), CUSTOM_40X60)}><StockPanel /></Scene>;
}

export function Showcase() {
  return (
    <>
      <ShowcaseGroup title="Designer canvas">
        <ShowcaseCard wide title="Canvas" note="True 50 × 30 mm aspect on the desk, paper shadow, safe area, 1 mm grid. Fixed zooms: 1×, 2×, fit." testId="showcase-editor-canvas">
          <div className={s.row}>
            <Scene doc={sampleDoc}><Frame height={300}><EditorCanvas {...still} view={1} grid /></Frame></Scene>
            <Scene doc={sampleDoc}><Frame height={300}><EditorCanvas {...still} view={2} grid /></Frame></Scene>
          </div>
          <Scene doc={sampleDoc}><Frame height={420}><EditorCanvas {...still} rulers /></Frame></Scene>
        </ShowcaseCard>
        <ShowcaseCard wide title="Boxes, fills and line styles" note="Solid, dashed, dotted, double, dash-dot; grey dither, hatch, dots, black; rounded and pill corners; preset shapes.">
          <Scene doc={boxesDoc} ui={{ paper: true }}><Frame height={360}><EditorCanvas {...still} /></Frame></Scene>
        </ShowcaseCard>
        <ShowcaseCard wide title="Every element" note="Text (fit, inverted), lines with arrowheads, icons, a dithered image, QR and barcode.">
          <Scene doc={elementsDoc} ui={{ paper: true }}><Frame height={360}><EditorCanvas {...still} /></Frame></Scene>
        </ShowcaseCard>
        <ShowcaseCard wide title="Zones" note="Named zones (dashed). The body zone stacks its three lines; the icon fills the side zone.">
          <Scene doc={zonesDoc} ui={{ selection: [zoneSel('body')] }}><Frame height={360}><EditorCanvas {...still} /></Frame></Scene>
        </ShowcaseCard>
      </ShowcaseGroup>

      <ShowcaseGroup title="Selection and snapping">
        <ShowcaseCard title="Single selection" note="Eight handles and the rotate handle.">
          <Scene doc={sampleDoc} ui={{ selection: ['flow'] }}><Frame><EditorCanvas {...still} /></Frame></Scene>
        </ShowcaseCard>
        <ShowcaseCard title="Multi-select" note="Each item outlined, one box around all.">
          <Scene doc={sampleDoc} ui={{ selection: ['qr', 'caption', 'tagno'] }}><Frame><EditorCanvas {...still} /></Frame></Scene>
        </ShowcaseCard>
        <ShowcaseCard title="Smart guides" note="Edges line up; distances in mm.">
          <Scene doc={sampleDoc} ui={{ selection: ['qr'] }}><Frame><EditorCanvas {...still} guides={SNAP_GUIDES} /></Frame></Scene>
        </ShowcaseCard>
        <ShowcaseCard title="Smart spacing" note="Equal gaps marked while you drag.">
          <Scene doc={boxesDoc} ui={{ selection: ['dashed'] }}><Frame><EditorCanvas {...still} guides={SPACING_GUIDES} /></Frame></Scene>
        </ShowcaseCard>
      </ShowcaseGroup>

      <ShowcaseGroup title="Inspector and layers">
        <ShowcaseCard title="Inspector: text">
          <Scene doc={sampleDoc} ui={{ selection: ['title'] }}><div className={s.panel}><Inspector /></div></Scene>
        </ShowcaseCard>
        <ShowcaseCard title="Inspector: shape">
          <Scene doc={sampleDoc} ui={{ selection: ['flow'] }}><div className={s.panel}><Inspector /></div></Scene>
        </ShowcaseCard>
        <ShowcaseCard title="Layers">
          <Scene doc={sampleDoc} ui={{ selection: ['title'] }}><div className={s.panel}><LayersPanel /></div></Scene>
        </ShowcaseCard>
      </ShowcaseGroup>

      <ShowcaseGroup title="Media size">
        <ShowcaseCard title="Label stock" note="Presets, Custom… with common sizes, My rolls and the print offset (shared with Settings). The canvas follows.">
          <StockDemo />
        </ShowcaseCard>
        <ShowcaseCard wide title="Any width × length" note="50 × 30 and 50 × 80 presets next to a custom 40 × 60 mm roll. Sizes come from core resolveMedia.">
          <div className={s.sizes}>
            <figure><Scene doc={sampleDoc}><Frame tall><EditorCanvas {...still} /></Frame></Scene><figcaption>50 × 30 mm</figcaption></figure>
            <figure><Scene doc={sampleDoc} prepare={(st) => setMedia(st, '50x80')}><Frame tall><EditorCanvas {...still} /></Frame></Scene><figcaption>50 × 80 mm (experimental)</figcaption></figure>
            <figure><Scene doc={() => withSpec(sampleDoc(), CUSTOM_40X60)}><Frame tall><EditorCanvas {...still} /></Frame></Scene><figcaption>40 × 60 mm (custom)</figcaption></figure>
          </div>
        </ShowcaseCard>
      </ShowcaseGroup>
    </>
  );
}
