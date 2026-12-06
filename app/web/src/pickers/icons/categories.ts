/** Hand-picked categories for labels. Each chip runs these searches and merges the hits in this order. */
export interface IconCategory {
  readonly id: string;
  readonly label: string;
  readonly terms: readonly string[];
}

export const ICON_CATEGORIES: readonly IconCategory[] = [
  { id: 'arrows', label: 'Arrows', terms: ['arrow', 'chevron', 'move', 'corner', 'undo', 'redo', 'rotate', 'refresh'] },
  {
    id: 'safety',
    label: 'Safety',
    terms: ['triangle-alert', 'octagon', 'shield', 'siren', 'flame', 'fire-extinguisher', 'hard-hat', 'construction',
      'biohazard', 'radiation', 'skull', 'ban', 'circle-alert', 'eye', 'ear', 'hand'],
  },
  {
    id: 'electrical',
    label: 'Electrical',
    terms: ['zap', 'plug', 'unplug', 'power', 'battery', 'cable', 'lightbulb', 'lamp', 'cpu', 'circuit-board',
      'utility-pole', 'solar-panel', 'toggle', 'cable-car', 'router', 'wifi'],
  },
  {
    id: 'plumbing',
    label: 'Plumbing',
    terms: ['droplet', 'waves', 'shower-head', 'bath', 'toilet', 'heater', 'thermometer', 'gauge', 'fuel', 'cylinder',
      'container', 'spray-can', 'pipette', 'wrench', 'heat'],
  },
  {
    id: 'tools',
    label: 'Tools',
    terms: ['wrench', 'hammer', 'screwdriver', 'drill', 'ruler', 'axe', 'pickaxe', 'shovel', 'paintbrush', 'paint-roller',
      'scissors', 'toolbox', 'bolt', 'nut', 'cog', 'magnet', 'tape-measure'],
  },
  {
    id: 'home',
    label: 'Home',
    terms: ['house', 'bed', 'sofa', 'armchair', 'door', 'key', 'lock', 'fence', 'warehouse', 'refrigerator', 'microwave',
      'washing-machine', 'tv', 'heater', 'lamp', 'baby', 'dog', 'cat'],
  },
  {
    id: 'food',
    label: 'Food',
    terms: ['apple', 'carrot', 'coffee', 'cookie', 'pizza', 'sandwich', 'soup', 'salad', 'wheat', 'egg', 'milk', 'fish',
      'beef', 'ham', 'cake', 'croissant', 'cherry', 'grape', 'banana', 'citrus', 'wine', 'beer', 'utensils', 'snowflake'],
  },
  {
    id: 'shipping',
    label: 'Shipping',
    terms: ['package', 'truck', 'box', 'container', 'forklift', 'ship', 'plane', 'barcode', 'qr-code', 'scan', 'tag',
      'weight', 'archive', 'mail', 'send', 'map-pin', 'hand-helping'],
  },
  {
    id: 'office',
    label: 'Office',
    terms: ['file', 'folder', 'clipboard', 'paperclip', 'printer', 'calendar', 'briefcase', 'book', 'notebook', 'pen',
      'phone', 'monitor', 'laptop', 'keyboard', 'mouse', 'inbox', 'user', 'users'],
  },
  {
    id: 'nature',
    label: 'Nature',
    terms: ['leaf', 'tree', 'flower', 'sprout', 'sun', 'moon', 'cloud', 'mountain', 'snowflake', 'wind', 'rainbow', 'bird',
      'bug', 'paw-print', 'rabbit', 'squirrel', 'shell', 'flame'],
  },
  {
    id: 'shapes',
    label: 'Shapes',
    terms: ['circle', 'square', 'triangle', 'hexagon', 'octagon', 'pentagon', 'diamond', 'star', 'heart', 'shapes',
      'rectangle', 'cylinder', 'cone', 'cuboid', 'pyramid', 'spade', 'club'],
  },
];

/** Merge hit lists in order, keeping each id's first appearance. */
export function mergeHits<T extends { readonly id: string }>(lists: readonly (readonly T[])[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const list of lists) {
    for (const item of list) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
  }
  return out;
}
