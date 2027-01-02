import type { AssetItem, CharacterAsset, SceneSpec } from './types';

export type NativeAssetKind = 'character' | 'background' | 'prop';
export interface NativeAssetResult {
  asset: AssetItem;
  dataUrl: string;
  characterViews?: { front: string; side: string; back: string; turnaround: string };
  celLayers?: AssetItem[];
}

const esc = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!);
const hash = (value: string) => [...value].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 2166136261);
const pick = <T,>(items: T[], seed: number, offset = 0): T => items[(Math.abs(seed + offset) % items.length)];
const eyeColorForLayer = (seed: number) => pick(['#27364b', '#4d6a56', '#5c4539', '#334c70'], seed, 13);
const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

function wrapSvg(title: string, body: string, width = 1024, height = 1024) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">${body}</svg>`;
}

export function generateCharacterArtwork(character: CharacterAsset): NativeAssetResult {
  const seed = hash(character.id + character.name + character.personality);
  const costume = character.costumes.find(item => item.id === character.activeCostumeId) ?? character.costumes[0];
  const primary = costume?.primaryColor ?? '#6554a4';
  const secondary = costume?.secondaryColor ?? '#26364a';
  const accent = costume?.accentColor ?? '#e6bd65';
  const skin = pick(['#f2c49c', '#d99d76', '#bd805e', '#f0d0ad'], seed);
  const skinShade = pick(['#b8785d', '#9e654e', '#754b3d', '#c68b69'], seed, 11);
  const hair = pick(['#24202a', '#453026', '#171b24', '#6a4632'], seed, 7);
  const headwear = /king|emperor|royal|prince|queen|princess|turban/i.test(character.role + ' ' + character.name)
    ? `<path d="M405 280 Q512 90 620 280 L590 320 L430 320Z" fill="${accent}" stroke="${secondary}" stroke-width="14"/><circle cx="512" cy="190" r="28" fill="#e9e5d5" stroke="${accent}" stroke-width="10"/>`
    : `<path d="M390 300 Q385 170 512 160 Q645 170 634 310 Q590 240 545 255 Q480 220 430 290Z" fill="${hair}"/>`;
  const beard = /advisor|minister|old|king|emperor|birbal/i.test(character.role + ' ' + character.name)
    ? `<path d="M420 400 Q512 500 604 400 L580 500 Q512 570 444 500Z" fill="${hair}"/>` : '';
  const body = `
    <defs><linearGradient id="cloth" x2="0" y2="1"><stop stop-color="${primary}"/><stop offset="1" stop-color="${secondary}"/></linearGradient><radialGradient id="skin"><stop stop-color="#ffe0bd"/><stop offset="1" stop-color="${skin}"/></radialGradient><filter id="shadow"><feGaussianBlur stdDeviation="18"/></filter></defs>
    <ellipse cx="512" cy="910" rx="230" ry="42" fill="#101820" opacity=".2" filter="url(#shadow)"/>
    <path d="M330 920 Q340 650 420 585 L604 585 Q684 650 694 920Z" fill="url(#cloth)" stroke="${secondary}" stroke-width="12"/>
    <path d="M430 600 L512 760 L594 600" fill="none" stroke="${accent}" stroke-width="22"/>
    <path d="M350 670 Q270 760 305 865" fill="none" stroke="${primary}" stroke-width="72" stroke-linecap="round"/>
    <path d="M674 670 Q754 760 719 865" fill="none" stroke="${primary}" stroke-width="72" stroke-linecap="round"/>
    <path d="M305 860 L285 915 M719 860 L739 915" stroke="${skin}" stroke-width="42" stroke-linecap="round"/>
    <rect x="470" y="520" width="84" height="110" rx="34" fill="${skin}"/>
    <ellipse cx="512" cy="380" rx="145" ry="175" fill="url(#skin)" stroke="#9b634e" stroke-width="8"/>
    ${headwear}
    <path d="M405 355 Q450 320 485 355 M539 355 Q575 320 620 355" fill="none" stroke="${hair}" stroke-width="20" stroke-linecap="round"/>
    <ellipse cx="455" cy="390" rx="20" ry="27" fill="#fff"/><ellipse cx="569" cy="390" rx="20" ry="27" fill="#fff"/>
    <circle cx="460" cy="394" r="10" fill="#27364b"/><circle cx="564" cy="394" r="10" fill="#27364b"/>
    <path d="M435 345 L478 340 M545 340 L588 345" stroke="${hair}" stroke-width="13" stroke-linecap="round"/>
    <path d="M512 390 L495 440 L520 445" fill="none" stroke="#ad7359" stroke-width="9" stroke-linecap="round"/>
    <path d="M470 475 Q512 500 555 475" fill="none" stroke="#7e403b" stroke-width="12" stroke-linecap="round"/>
    ${beard}
    <path d="M390 610 L512 780 L634 610" fill="none" stroke="${accent}" stroke-width="12"/>
    <circle cx="512" cy="690" r="18" fill="${accent}" stroke="#fff0c6" stroke-width="6"/>
  `;
  const detailLayer = [
    '<path d="M400 560 Q512 590 624 560" fill="none" stroke="' + accent + '" stroke-width="7" opacity=".55"/>',
    '<path d="M420 625 Q512 650 604 625 M410 650 Q512 675 614 650" fill="none" stroke="' + accent + '" stroke-width="5" opacity=".32"/>',
    '<path d="M445 405 Q455 415 465 405 M559 405 Q569 415 579 405" fill="none" stroke="' + skinShade + '" stroke-width="3" opacity=".5"/>',
    '<path d="M490 458 Q512 465 534 458" fill="none" stroke="#fff0df" stroke-width="3" opacity=".35"/>',
    '<circle cx="390" cy="430" r="9" fill="' + accent + '" stroke="' + secondary + '" stroke-width="3"/>',
    '<circle cx="634" cy="430" r="9" fill="' + accent + '" stroke="' + secondary + '" stroke-width="3"/>',
    '<path d="M350 690 Q330 780 350 860 M674 690 Q694 780 674 860" fill="none" stroke="#ffffff" stroke-opacity=".13" stroke-width="8"/>',
    seed % 2 === 0 ? '<path d="M470 500 Q512 515 554 500" fill="none" stroke="' + hair + '" stroke-width="12" stroke-linecap="round"/>' : '<path d="M470 500 Q512 510 554 500" fill="none" stroke="' + skinShade + '" stroke-width="5" opacity=".45"/>',
    seed % 3 === 0 ? '<circle cx="512" cy="690" r="32" fill="none" stroke="' + accent + '" stroke-width="5"/>' : '',
  ].join('');
  const detailedBody = body + detailLayer;
  const svg = wrapSvg(character.name, detailedBody);
  const dataUrl = svgUrl(svg);
  const sideBody = detailedBody
    .replace('rx="145" ry="175"', 'rx="105" ry="175"')
    .replace('<ellipse cx="569" cy="390" rx="20" ry="27" fill="#fff"/>', '')
    .replace('<circle cx="564" cy="394" r="10" fill="#27364b"/>', '')
    .replace('M512 390 L495 440 L520 445', 'M512 390 L530 440 L510 445');
  const backBody = detailedBody
    .replace('<ellipse cx="455" cy="390" rx="20" ry="27" fill="#fff"/>', '')
    .replace('<ellipse cx="569" cy="390" rx="20" ry="27" fill="#fff"/>', '')
    .replace('<circle cx="460" cy="394" r="10" fill="#27364b"/>', '')
    .replace('<circle cx="564" cy="394" r="10" fill="#27364b"/>', '');
  const side = svgUrl(wrapSvg(character.name + ' side view', sideBody));
  const back = svgUrl(wrapSvg(character.name + ' back view', backBody));
  const turnaround = svgUrl(wrapSvg(character.name + ' turnaround', '<g transform="translate(-340 0) scale(.66 1)">' + body + '</g><g transform="translate(0 0) scale(.66 1)">' + sideBody + '</g><g transform="translate(340 0) scale(.66 1)">' + backBody + '</g>', 1536, 1024));
  const layerDefs = [
    { id: 'head', label: 'Head & face', markup: `<ellipse cx="512" cy="380" rx="145" ry="175" fill="${skin}" stroke="${skinShade}" stroke-width="9"/>${headwear}<ellipse cx="455" cy="390" rx="20" ry="27" fill="#fff"/><ellipse cx="569" cy="390" rx="20" ry="27" fill="#fff"/><circle cx="460" cy="394" r="10" fill="${eyeColorForLayer(seed)}"/><circle cx="564" cy="394" r="10" fill="${eyeColorForLayer(seed)}"/><path d="M512 390 L495 440 L520 445" fill="none" stroke="${skinShade}" stroke-width="9"/><path d="M470 475 Q512 500 555 475" fill="none" stroke="#7e403b" stroke-width="12"/>${beard}` },
    { id: 'torso', label: 'Torso & costume', markup: `<path d="M330 920 Q340 650 420 585 L604 585 Q684 650 694 920Z" fill="url(#cloth)" stroke="${secondary}" stroke-width="12"/><path d="M430 600 L512 760 L594 600" fill="none" stroke="${accent}" stroke-width="22"/><path d="M390 610 L512 780 L634 610" fill="none" stroke="${accent}" stroke-width="12"/>` },
    { id: 'arms', label: 'Upper arms & forearms', markup: `<path d="M350 670 Q270 760 305 865 M674 670 Q754 760 719 865" fill="none" stroke="${primary}" stroke-width="72" stroke-linecap="round"/><path d="M305 860 L285 915 M719 860 L739 915" stroke="${skin}" stroke-width="42" stroke-linecap="round"/>` },
    { id: 'legs', label: 'Legs & feet', markup: `<path d="M420 900 L420 1020 M604 900 L604 1020" stroke="${secondary}" stroke-width="58" stroke-linecap="round"/><path d="M390 1010 L450 1010 M574 1010 L634 1010" stroke="#252b39" stroke-width="30" stroke-linecap="round"/>` },
    { id: 'neck', label: 'Neck', markup: `<rect x="470" y="520" width="84" height="110" rx="34" fill="${skin}"/>` },
  ];
  const celLayers = layerDefs.map(layer => {
    const layerSvg = wrapSvg(character.name + ' ' + layer.label, `<defs><linearGradient id="cloth" x2="0" y2="1"><stop stop-color="${primary}"/><stop offset="1" stop-color="${secondary}"/></linearGradient></defs><g>${layer.markup}</g>`);
    return { id: `cel-${character.id}-${layer.id}`, name: `${character.name} — ${layer.label} cel`, category: 'character' as const, tags: ['traditional-2d', 'cel-layer', layer.id], version: character.version, dataUrl: svgUrl(layerSvg), metadata: { status: 'ready' as const, provider: 'manual' as const, model: 'frameforge-cel-layer-v1', mimeType: 'image/svg+xml', width: 1024, height: 1024, sourceAssetIds: [`art-${character.id}`], createdAt: new Date().toISOString() } };
  });
  return { dataUrl, characterViews: { front: dataUrl, side, back, turnaround }, celLayers, asset: { id: `art-${character.id}`, name: `${character.name} — Detailed native 2D artwork`, category: 'character', tags: ['native-2d', 'procedural', character.role ?? 'character'], version: character.version, dataUrl, metadata: { status: 'ready', provider: 'manual', model: 'frameforge-native-svg-v3-cel', mimeType: 'image/svg+xml', width: 1024, height: 1024, prompt: [character.name, character.role, character.personality].filter(Boolean).join(', '), createdAt: new Date().toISOString() } } };
}

export function generateEnvironmentArtwork(scene: SceneSpec): NativeAssetResult {
  const seed = hash(scene.id + scene.location + scene.title);
  const night = scene.timeOfDay === 'night';
  const sky = night ? '#15243e' : pick(['#8ac5dc', '#e6a477', '#a9c7b5', '#e6c9a0'], seed);
  const ground = pick(['#52764b', '#8b7558', '#526c78', '#75634e'], seed, 9);
  const architecture = /palace|fort|castle|durbar|temple/i.test(scene.location + scene.title)
    ? `<path d="M130 700 V350 Q130 220 250 220 Q370 220 370 350 V700 M654 700 V350 Q654 220 774 220 Q894 220 894 350 V700" fill="#d8b68a" stroke="#9b7556" stroke-width="22"/><path d="M80 360 Q512 -20 944 360 L900 420 Q512 100 124 420Z" fill="#9d594c"/><rect x="390" y="380" width="244" height="320" rx="110" fill="#604a46" stroke="#e4c79d" stroke-width="22"/>`
    : `<path d="M120 700 V430 L300 300 L480 430 V700Z" fill="#d7b78e" stroke="#805e49" stroke-width="16"/><path d="M540 700 V390 L710 260 L890 390 V700Z" fill="#c59c78" stroke="#805e49" stroke-width="16"/><rect x="205" y="510" width="90" height="190" fill="#506274"/><rect x="635" y="470" width="90" height="230" fill="#506274"/>`;
  const trees = /forest|jungle|garden|park|village/i.test(scene.location + scene.title)
    ? Array.from({ length: 9 }, (_, i) => { const x = 40 + i * 118; const h = 140 + ((seed >>> (i % 16)) % 90); return `<path d="M${x+38} 760 V${760-h*.55}" stroke="#684a35" stroke-width="24"/><circle cx="${x+38}" cy="${760-h}" r="${h*.55}" fill="${pick(['#286b48','#3b8051','#5b9255'],seed,i)}"/>`; }).join('')
    : '';
  const interior = scene.setting === 'interior'
    ? `<rect x="0" y="0" width="1024" height="1024" fill="#6d5145" opacity=".2"/><path d="M80 720 V330 Q80 110 260 110 Q440 110 440 330 V720 M584 720 V330 Q584 110 764 110 Q944 110 944 330 V720" fill="#d7b98f" stroke="#8b6248" stroke-width="28"/><path d="M0 830 H1024" stroke="#d3a85e" stroke-width="28"/><path d="M180 830 L512 930 L844 830" fill="#a3473d" opacity=".7"/>`
    : '';
  const lake = /lake|river|water|ice|frozen/i.test(scene.location + ' ' + scene.title)
    ? `<path d="M0 760 Q260 690 520 760 T1024 750 V930 Q520 860 0 930Z" fill="#a9d8e6" stroke="#d9f3f6" stroke-width="12"/><path d="M80 820 Q260 770 420 820 M590 810 Q760 770 950 820 M180 885 Q360 850 520 885" fill="none" stroke="#f3ffff" stroke-width="10" opacity=".85"/><path d="M0 930 Q512 860 1024 930" fill="none" stroke="#79b7ce" stroke-width="12"/>`
    : '';
  const snow = scene.weather === 'snow'
    ? Array.from({ length: 46 }, (_, i) => `<circle cx="${(i*173+seed%97)%1024}" cy="${(i*97+seed%131)%760}" r="${3+(i%4)}" fill="#fff" opacity=".82"/>`).join('')
    : '';
  const horizon = night ? '#243a57' : '#f3d5ad';
  const body = `<defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="${sky}"/><stop offset="1" stop-color="${horizon}"/></linearGradient></defs><rect width="1024" height="1024" fill="url(#sky)"/><circle cx="820" cy="160" r="65" fill="${night ? '#e8e9e5' : '#ffe3a0'}"/><path d="M0 710 Q250 620 520 710 T1024 690 V1024 H0Z" fill="${ground}"/>${interior}${lake}${architecture}${trees}<path d="M0 850 Q512 760 1024 850 V1024 H0Z" fill="#293c35" opacity=".35"/>${snow}`;
  // The scene art is authored on a 1024×1024 design grid. Keep that viewBox
  // and stretch it into the 16:9 output viewport; using a 1920×1080 viewBox
  // here left the right half of every generated background empty.
  const dataUrl = svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080" viewBox="0 0 1024 1024" preserveAspectRatio="none" role="img" aria-label="${esc(scene.title)}">${body}</svg>`);
  return { dataUrl, asset: { id: `bg-${scene.id}`, name: `${scene.title} — Native environment`, category: 'background', tags: ['native-2d', 'procedural', scene.location], version: 1, dataUrl, metadata: { status: 'ready', provider: 'manual', model: 'frameforge-native-svg-v1', mimeType: 'image/svg+xml', width: 1920, height: 1080, prompt: `${scene.location}, ${scene.timeOfDay}, ${scene.weather}`, createdAt: new Date().toISOString() } } };
}

export function generatePropArtwork(name: string, seedValue = name): NativeAssetResult {
  const seed = hash(seedValue);
  const color = /pot|vase|urn/i.test(name) ? '#4b4f54'
    : /throne|chair|seat/i.test(name) ? '#7b1e2b'
    : /pillar|column/i.test(name) ? '#d6c3a3'
    : /lamp|lantern/i.test(name) ? '#b98543'
    : pick(['#b87548', '#c7a45d', '#5b8391', '#71935c'], seed);
  const body = /pot|vase|urn/i.test(name) ? `<path d="M380 360 Q512 300 644 360 Q700 530 650 720 Q512 850 374 720 Q324 530 380 360Z" fill="${color}" stroke="#583e35" stroke-width="24"/><path d="M382 430 C280 395 280 570 374 570 M642 430 C744 395 744 570 650 570" fill="none" stroke="#583e35" stroke-width="28"/><ellipse cx="512" cy="350" rx="140" ry="48" fill="#e5bd83" stroke="#583e35" stroke-width="20"/><ellipse cx="512" cy="354" rx="122" ry="30" fill="#d5a64e" opacity=".95"/><path d="M390 470 Q512 520 634 470" fill="none" stroke="#f2d8ad" stroke-width="12" opacity=".6"/><path d="M440 300 Q405 245 450 195 M512 292 Q475 230 520 170 M584 300 Q625 245 570 195" fill="none" stroke="#fff6e8" stroke-width="18" stroke-linecap="round" opacity=".72"/>`
    : /throne|chair|seat/i.test(name) ? `<path d="M340 280 H684 V680 H340Z M280 650 H744 V790 H280Z" fill="${color}" stroke="#6c4b32" stroke-width="26"/><path d="M300 300 L230 130 H794 L724 300" fill="none" stroke="#d8b56b" stroke-width="48"/><circle cx="512" cy="205" r="38" fill="#f2d27a" stroke="#8b653b" stroke-width="12"/>`
    : /lamp|lantern/i.test(name) ? `<path d="M420 360 H604 L660 650 H364Z" fill="${color}" stroke="#5a4938" stroke-width="22"/><path d="M512 360 V210 M430 210 Q512 120 594 210" fill="none" stroke="#d8b56b" stroke-width="24"/><path d="M512 300 Q450 230 512 170 Q574 230 512 300" fill="#ffd56d"/>`
    : /pillar|column/i.test(name) ? `<path d="M350 180 H674 L630 280 H394Z M405 280 H619 V790 H405Z M350 790 H674 L710 900 H314Z" fill="${color}" stroke="#72533a" stroke-width="22"/><path d="M445 310 V760 M512 310 V760 M579 310 V760" stroke="#f0d3a1" stroke-width="12" opacity=".75"/><path d="M390 300 H634 M390 760 H634" stroke="#8c6748" stroke-width="18"/>`
    : /pole|staff|rod|beam|support/i.test(name) ? `<path d="M140 220 H884" stroke="#69452d" stroke-width="58" stroke-linecap="round"/><path d="M155 220 L185 850 M870 220 L840 850" stroke="#805735" stroke-width="42" stroke-linecap="round"/><path d="M512 245 V555" stroke="#4b4035" stroke-width="14"/><path d="M470 555 Q512 590 554 555" fill="none" stroke="#d7bd83" stroke-width="18"/><path d="M160 250 L185 820 M860 250 L840 820" stroke="#d7a66b" stroke-width="10" opacity=".7"/>`
    : /fire|flame|hearth/i.test(name) ? `<path d="M330 800 Q280 620 450 500 Q420 650 520 690 Q500 470 650 360 Q630 610 760 800Z" fill="#e65d32" stroke="#9b3f2a" stroke-width="18"/><path d="M430 800 Q400 660 520 570 Q500 700 590 800Z" fill="#ffd36c"/><path d="M330 840 H760" stroke="#68452e" stroke-width="34" stroke-linecap="round"/>`
    : `<rect x="300" y="360" width="424" height="360" rx="48" fill="${color}" stroke="#5b4635" stroke-width="24"/><path d="M300 460 H724 M430 360 V720 M594 360 V720" stroke="#e5c68c" stroke-width="18"/>`;
  const dataUrl = svgUrl(wrapSvg(name, body));
  return { dataUrl, asset: { id: `prop-${hash(name + seedValue).toString(36)}`, name: `${name} — Native prop`, category: 'prop', tags: ['native-2d', 'procedural', name.toLowerCase()], version: 1, dataUrl, metadata: { status: 'ready', provider: 'manual', model: 'frameforge-native-svg-v1', mimeType: 'image/svg+xml', width: 1024, height: 1024, prompt: name, createdAt: new Date().toISOString() } } };
}
