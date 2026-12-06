/**
 * Realistic components for the dev lab (`#/dev/pickers/components`) while the library has none yet.
 * Each one is a valid `p1l-component/1` document (see fixtures.test.ts). Sizes are in dots (8 dots/mm).
 */
import type { Component } from '@p1l/core';

const flowArrow: Component = {
  schema: 'p1l-component/1',
  id: 'pipes/flow-arrow',
  name: 'Flow arrow',
  description: 'A bold arrow with the pipe medium knocked out in white. Rotate it to show the flow direction.',
  tags: ['pipe', 'flow', 'direction', 'plumbing', 'heating'],
  category: 'pipes',
  params: [
    { id: 'medium', label: 'Medium', type: 'text', default: 'Hot water', placeholder: 'Hot water', maxLength: 18 },
  ],
  size: { w: 336, h: 72 },
  minSize: { w: 160 },
  stretch: 'x',
  elements: [
    { id: 'arrow', type: 'shape', shape: 'arrow', x: 0, y: 0, w: 336, h: 72, fill: 'black', headRatio: 0.18, shaftRatio: 0.72 },
    {
      id: 'label', type: 'text', text: '{medium}', x: 16, y: 14, w: 252, h: 44, size: 32, weight: 'bold',
      color: 'white', valign: 'middle', fit: 'shrink', minSize: 18, transform: 'upper',
    },
  ],
  samples: [
    { name: 'Heating flow', values: { medium: 'Heating flow' } },
    { name: 'Cold water', values: { medium: 'Cold water' } },
  ],
};

const warningTriangle: Component = {
  schema: 'p1l-component/1',
  id: 'safety/warning-triangle',
  name: 'Warning triangle',
  description: 'A hazard triangle with a headline and one line of instruction, for panels, sockets and machines.',
  tags: ['warning', 'hazard', 'danger', 'electrical', 'safety'],
  category: 'safety',
  params: [
    { id: 'hazard', label: 'Hazard', type: 'text', default: 'High voltage', placeholder: 'High voltage', required: true, maxLength: 20 },
    { id: 'action', label: 'Instruction', type: 'text', default: 'Isolate before opening', placeholder: 'Isolate before opening', maxLength: 32 },
  ],
  size: { w: 384, h: 120 },
  elements: [
    { id: 'sign', type: 'shape', shape: 'warning', x: 8, y: 8, w: 112, h: 100, fill: 'black' },
    {
      id: 'headline', type: 'text', text: '{hazard}', x: 136, y: 12, w: 240, h: 56, size: 40, weight: 'black',
      transform: 'upper', fit: 'shrink', minSize: 20, valign: 'middle',
    },
    {
      id: 'detail', type: 'text', text: '{action}', x: 136, y: 72, w: 240, h: 36, size: 22, weight: 'medium',
      fit: 'shrink', minSize: 14, valign: 'middle',
    },
  ],
  samples: [{ name: 'Hot surface', values: { hazard: 'Hot surface', action: 'Do not touch while running' } }],
};

const breakerTag: Component = {
  schema: 'p1l-component/1',
  id: 'electrical/breaker-tag',
  name: 'Breaker tag',
  description: 'A framed tag for a consumer unit: circuit number, rating and what it feeds.',
  tags: ['breaker', 'circuit', 'fuse', 'consumer unit', 'electrical'],
  category: 'electrical',
  params: [
    { id: 'circuit', label: 'Circuit', type: 'text', default: 'C12', placeholder: 'C12', required: true, maxLength: 4 },
    { id: 'rating', label: 'Rating', type: 'choice', options: ['6 A', '10 A', '16 A', '20 A', '32 A'], default: '16 A' },
    { id: 'feeds', label: 'Feeds', type: 'text', default: 'Kitchen sockets', placeholder: 'Kitchen sockets', maxLength: 18 },
  ],
  size: { w: 192, h: 136 },
  elements: [
    { id: 'frame', type: 'rect', x: 2, y: 2, w: 188, h: 132, stroke: 4, radius: 10 },
    { id: 'number', type: 'text', text: '{circuit}', x: 14, y: 10, w: 164, h: 60, size: 56, weight: 'black', align: 'center', valign: 'middle', fit: 'shrink' },
    { id: 'divider', type: 'line', x1: 14, y1: 76, x2: 178, y2: 76, stroke: 2 },
    { id: 'rating-text', type: 'text', text: '{rating}', x: 14, y: 82, w: 164, h: 24, size: 22, weight: 'bold', align: 'center', valign: 'middle' },
    {
      id: 'feeds-text', type: 'text', text: '{feeds}', x: 14, y: 106, w: 164, h: 22, size: 18, align: 'center', valign: 'middle',
      fit: 'shrink', minSize: 12,
    },
  ],
  samples: [{ name: 'Lighting', values: { circuit: 'C3', rating: '6 A', feeds: 'Upstairs lights' } }],
};

const qrBlock: Component = {
  schema: 'p1l-component/1',
  id: 'common/qr-block',
  name: 'QR with caption',
  description: 'A QR code with a short caption under it. Link a manual, a wiki page or a shopping list.',
  tags: ['qr', 'link', 'url', 'code', 'scan'],
  category: 'common',
  params: [
    { id: 'link', label: 'Link', type: 'text', default: 'https://wiki.home/garage/shelf-3', placeholder: 'https://…', required: true },
    { id: 'caption', label: 'Caption', type: 'text', default: 'Scan for manual', placeholder: 'Scan for manual', maxLength: 16 },
  ],
  size: { w: 152, h: 184 },
  elements: [
    { id: 'code', type: 'qr', data: '{link}', x: 4, y: 0, w: 144, h: 144, ecc: 'M' },
    { id: 'caption-text', type: 'text', text: '{caption}', x: 0, y: 148, w: 152, h: 32, size: 20, weight: 'semibold', align: 'center', valign: 'middle', fit: 'shrink', minSize: 12 },
  ],
  samples: [{ name: 'Router', values: { link: 'http://192.168.1.1', caption: 'Router admin' } }],
};

const dateStrip: Component = {
  schema: 'p1l-component/1',
  id: 'food/date-strip',
  name: 'Date strip',
  description: 'A full-width strip: what the date means on black, the date itself on white. Sits at the bottom of food labels.',
  tags: ['date', 'best before', 'use by', 'expiry', 'food', 'pantry'],
  category: 'food',
  params: [
    { id: 'kind', label: 'Meaning', type: 'choice', options: ['Best before', 'Use by', 'Opened', 'Frozen'], default: 'Best before' },
    { id: 'date', label: 'Date', type: 'date', default: 'today', format: 'DD MMM YYYY' },
  ],
  size: { w: 384, h: 56 },
  minSize: { w: 240 },
  stretch: 'x',
  elements: [
    { id: 'tag', type: 'text', text: '{kind}', x: 0, y: 0, w: 168, h: 56, size: 24, weight: 'bold', invert: true, align: 'center', valign: 'middle', fit: 'shrink', minSize: 14 },
    { id: 'value', type: 'text', text: '{date|DD MMM YYYY}', x: 180, y: 0, w: 204, h: 56, size: 30, weight: 'bold', valign: 'middle', fit: 'shrink', minSize: 16 },
    { id: 'rule', type: 'line', x1: 0, y1: 55, x2: 384, y2: 55, stroke: 2 },
  ],
  samples: [{ name: 'Leftovers', values: { kind: 'Use by', date: '2026-12-08' } }],
};

const ALL: readonly Component[] = [flowArrow, warningTriangle, breakerTag, qrBlock, dateStrip];

/** The dev lab passes this as `source`. */
export const COMPONENT_FIXTURES: ReadonlyMap<string, Component> = new Map(ALL.map((c) => [c.id, c]));
