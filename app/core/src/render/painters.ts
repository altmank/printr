/** Element type → painter. Groups and component instances draw nothing themselves. */
import type { Element } from '../schema/elements.ts';
import { paintBarcode, paintQr } from './codes.ts';
import type { Painter } from './env.ts';
import { paintIcon, paintImage } from './image.ts';
import { paintEllipse, paintLine, paintRect, paintShape } from './shapes.ts';
import { paintText } from './text.ts';

export const PAINTERS: Partial<Record<Element['type'], Painter>> = {
  text: paintText,
  rect: paintRect,
  ellipse: paintEllipse,
  line: paintLine,
  shape: paintShape,
  image: paintImage,
  icon: paintIcon,
  qr: paintQr,
  barcode: paintBarcode,
};
