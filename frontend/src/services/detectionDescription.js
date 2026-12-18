// Turns object-detector output (labels + boxes) into a short, cautious spoken description.
// Pure functions: no browser APIs, so they are unit-tested in Node.

const MIN_SCORE = 0.5;
const MAX_ITEMS = 8;

// Labels that matter most when someone is walking.
const WALKING_HAZARDS = new Set([
  'person', 'bicycle', 'car', 'motorcycle', 'bus', 'truck', 'train', 'boat', 'dog', 'cat', 'horse',
  'cow', 'sheep', 'bench', 'chair', 'couch', 'dining table', 'potted plant', 'fire hydrant',
  'stop sign', 'parking meter', 'traffic light', 'suitcase', 'backpack', 'umbrella', 'bed', 'toilet',
  'tv', 'refrigerator', 'oven', 'sink',
]);

export function horizontalPosition(box, width) {
  const centre = ((box.xmin + box.xmax) / 2) / width;
  if (centre < 0.36) return 'on your left';
  if (centre > 0.64) return 'on your right';
  return 'ahead';
}

export function distanceHint(box, width, height) {
  // Rough only: how much of the picture the object fills.
  const share = ((box.xmax - box.xmin) * (box.ymax - box.ymin)) / (width * height);
  if (share > 0.25) return 'very close';
  if (share > 0.06) return 'a few steps away';
  return 'further away';
}

function article(label) {
  return /^[aeiou]/i.test(label) ? 'an' : 'a';
}

export function describeDetections(detections, width, height, { mode = 'scene' } = {}) {
  const kept = (detections || [])
    .filter((item) => item && item.box && item.score >= MIN_SCORE && width > 0 && height > 0)
    .sort((a, b) => ((b.box.xmax - b.box.xmin) * (b.box.ymax - b.box.ymin)) - ((a.box.xmax - a.box.xmin) * (a.box.ymax - a.box.ymin)))
    .slice(0, MAX_ITEMS);

  if (!kept.length) {
    return mode === 'obstacles'
      ? 'I could not clearly recognise any object in this photo, so I cannot say the way is clear. Please be careful and use your cane or ask someone nearby.'
      : 'I could not clearly recognise any object in this photo. Try a brighter, steadier photo.';
  }

  const counts = new Map();
  for (const item of kept) counts.set(item.label, (counts.get(item.label) || 0) + 1);
  const summary = [...counts.entries()]
    .map(([label, count]) => (count > 1 ? `${count} ${label}s` : `${article(label)} ${label}`))
    .join(', ');

  if (mode === 'scene') {
    return `I can see ${summary}. This was checked on your device and may miss things.`;
  }

  const hazards = kept.filter((item) => WALKING_HAZARDS.has(item.label));
  const others = kept.filter((item) => !WALKING_HAZARDS.has(item.label));
  const lines = hazards.map((item) => `${article(item.label)} ${item.label} ${horizontalPosition(item.box, width)}, ${distanceHint(item.box, width, height)}`);
  const head = hazards.length
    ? `Possible obstacles: ${lines.join('; ')}.`
    : 'I do not see a clear walking obstacle among the objects I recognised.';
  const tail = others.length ? ` Also visible: ${[...new Set(others.map((item) => item.label))].join(', ')}.` : '';
  return `${head}${tail} This was checked on your device, is only approximate and is not a safety guarantee.`;
}
