import type {
  Bone,
  BoneId,
  CharacterAsset,
  CharacterRig,
  CostumeVariant,
  ExpressionName,
  FacialRigState,
} from './types';

export const EXPRESSION_PRESETS: Record<ExpressionName, Partial<FacialRigState>> = {
  neutral: { blink: 0, browLeft: 0, browRight: 0, mouthOpen: 0.05, mouthSmile: 0.1, jawDrop: 0, headTilt: 0, viseme: 'rest' },
  happy: { blink: 0.1, browLeft: 0.25, browRight: 0.25, mouthOpen: 0.25, mouthSmile: 0.9, jawDrop: 0.15, headTilt: 4, viseme: 'A' },
  sad: { blink: 0.35, browLeft: -0.4, browRight: -0.4, mouthOpen: 0.1, mouthSmile: -0.75, jawDrop: 0.05, headTilt: -8, viseme: 'U' },
  angry: { blink: 0.15, browLeft: -0.7, browRight: -0.7, mouthOpen: 0.35, mouthSmile: -0.5, jawDrop: 0.25, headTilt: -3, viseme: 'E' },
  surprised: { blink: 0, browLeft: 0.8, browRight: 0.8, mouthOpen: 0.75, mouthSmile: 0, jawDrop: 0.7, headTilt: 2, viseme: 'O' },
  scared: { blink: 0.05, browLeft: 0.65, browRight: 0.65, mouthOpen: 0.6, mouthSmile: -0.4, jawDrop: 0.5, headTilt: -5, viseme: 'I' },
  thinking: { blink: 0.2, browLeft: 0.45, browRight: -0.2, mouthOpen: 0.05, mouthSmile: 0, jawDrop: 0, headTilt: 7, viseme: 'M' },
  laughing: { blink: 0.8, browLeft: 0.35, browRight: 0.35, mouthOpen: 0.85, mouthSmile: 1, jawDrop: 0.65, headTilt: 10, viseme: 'A' },
  crying: { blink: 0.7, browLeft: -0.6, browRight: -0.6, mouthOpen: 0.45, mouthSmile: -0.9, jawDrop: 0.35, headTilt: -10, viseme: 'E' },
};

export function createDefaultFacialRig(expression: ExpressionName = 'neutral'): FacialRigState {
  return {
    blink: 0,
    eyeDirX: 0,
    eyeDirY: 0,
    browLeft: 0,
    browRight: 0,
    mouthOpen: 0.05,
    mouthSmile: 0.1,
    viseme: 'rest',
    jawDrop: 0,
    headTilt: 0,
    ...EXPRESSION_PRESETS[expression],
  };
}

export function createRigPreset(preset: CharacterRig['preset'] = 'humanoid'): CharacterRig {
  const scale = preset === 'chibi' ? 0.75 : preset === 'quadruped' ? 0.9 : 1;
  const bones: Bone[] = [
    { id: 'root', name: 'Root', parentId: null, x: 0, y: 0, length: 0, angle: 0 },
    { id: 'hips', name: 'Hips', parentId: 'root', x: 0, y: -60 * scale, length: 18 * scale, angle: 0 },
    { id: 'torso', name: 'Torso', parentId: 'hips', x: 0, y: -42 * scale, length: 42 * scale, angle: 0 },
    { id: 'neck', name: 'Neck', parentId: 'torso', x: 0, y: -14 * scale, length: 14 * scale, angle: 0 },
    { id: 'head', name: 'Head', parentId: 'neck', x: 0, y: -32 * scale, length: 32 * scale, angle: 0 },
    { id: 'armL', name: 'Left Upper Arm', parentId: 'torso', x: -24 * scale, y: -34 * scale, length: 28 * scale, angle: -18 },
    { id: 'forearmL', name: 'Left Forearm', parentId: 'armL', x: 0, y: 28 * scale, length: 24 * scale, angle: -10 },
    { id: 'handL', name: 'Left Hand', parentId: 'forearmL', x: 0, y: 24 * scale, length: 10 * scale, angle: 0, ikEnabled: true },
    { id: 'armR', name: 'Right Upper Arm', parentId: 'torso', x: 24 * scale, y: -34 * scale, length: 28 * scale, angle: 18 },
    { id: 'forearmR', name: 'Right Forearm', parentId: 'armR', x: 0, y: 28 * scale, length: 24 * scale, angle: 10 },
    { id: 'handR', name: 'Right Hand', parentId: 'forearmR', x: 0, y: 24 * scale, length: 10 * scale, angle: 0, ikEnabled: true },
    { id: 'legL', name: 'Left Thigh', parentId: 'hips', x: -12 * scale, y: 4 * scale, length: 30 * scale, angle: -4 },
    { id: 'shinL', name: 'Left Shin', parentId: 'legL', x: 0, y: 30 * scale, length: 28 * scale, angle: 4 },
    { id: 'footL', name: 'Left Foot', parentId: 'shinL', x: 0, y: 28 * scale, length: 12 * scale, angle: 0, ikEnabled: true },
    { id: 'legR', name: 'Right Thigh', parentId: 'hips', x: 12 * scale, y: 4 * scale, length: 30 * scale, angle: 4 },
    { id: 'shinR', name: 'Right Shin', parentId: 'legR', x: 0, y: 30 * scale, length: 28 * scale, angle: -4 },
    { id: 'footR', name: 'Right Foot', parentId: 'shinR', x: 0, y: 28 * scale, length: 12 * scale, angle: 0, ikEnabled: true },
  ];
  return {
    preset,
    bones,
    facial: createDefaultFacialRig('neutral'),
  };
}

export function createCharacter(input: {
  id: string;
  name: string;
  role?: string;
  personality?: string;
  preset?: CharacterRig['preset'];
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  tags?: string[];
}): CharacterAsset {
  const defaultCostume: CostumeVariant = {
    id: `${input.id}-costume-default`,
    name: 'Default',
    primaryColor: input.primaryColor ?? '#6d5ce7',
    secondaryColor: input.secondaryColor ?? '#2d3436',
    accentColor: input.accentColor ?? '#fdcb6e',
  };
  return {
    id: input.id,
    name: input.name,
    role: input.role,
    personality: input.personality,
    relationships: {},
    costumes: [defaultCostume],
    activeCostumeId: defaultCostume.id,
    views: {},
    rig: createRigPreset(input.preset ?? 'humanoid'),
    expression: 'neutral',
    pose: 'idle',
    version: 1,
    tags: input.tags ?? ['character'],
  };
}

export function applyExpression(character: CharacterAsset, expression: ExpressionName): CharacterAsset {
  return {
    ...character,
    expression,
    rig: {
      ...character.rig,
      facial: {
        ...character.rig.facial,
        ...EXPRESSION_PRESETS[expression],
      },
    },
    version: character.version + 1,
  };
}

export function addCostume(character: CharacterAsset, costume: CostumeVariant): CharacterAsset {
  const exists = character.costumes.some(c => c.id === costume.id);
  const costumes = exists
    ? character.costumes.map(c => (c.id === costume.id ? costume : c))
    : [...character.costumes, costume];
  return {
    ...character,
    costumes,
    activeCostumeId: costume.id,
    version: character.version + 1,
  };
}

export function setBoneAngle(rig: CharacterRig, boneId: BoneId, angle: number): CharacterRig {
  return {
    ...rig,
    bones: rig.bones.map(b => (b.id === boneId ? { ...b, angle } : b)),
  };
}

export function findRigHierarchyIssues(rig: CharacterRig): string[] {
  const ids = new Set(rig.bones.map(b => b.id));
  const issues: string[] = [];
  for (const bone of rig.bones) {
    if (bone.parentId && !ids.has(bone.parentId)) {
      issues.push(`Bone "${bone.id}" references missing parent "${bone.parentId}".`);
    }
  }
  return issues;
}
