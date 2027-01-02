import type { StudioDocument, CharacterAsset } from './types';
import type { TransformKeyframe } from '../animation';
import { computeSquashStretch } from '../animation';
import { generateNaturalBlinks, type BoneKeyframe, type FacialKeyframe } from './rigAnimation';

export function createPipBenchmarkCharacter(): CharacterAsset {
  return {
    id: 'char-pip',
    name: 'Pip',
    role: 'protagonist',
    personality: 'curious, resourceful young lantern-maker apprentice',
    costumes: [
      {
        id: 'pip-default',
        name: 'Apprentice Tunic',
        primaryColor: '#d9534f',
        secondaryColor: '#2c3548',
        accentColor: '#f4b942',
        description: 'Crimson tunic, slate trousers, and a long golden scarf.',
      },
    ],
    activeCostumeId: 'pip-default',
    views: {},
    rig: {
      preset: 'humanoid',
      bones: [
        { id: 'root', name: 'Root', parentId: null, x: 0, y: 0, length: 0, angle: 0 },
        { id: 'hips', name: 'Hips', parentId: 'root', x: 0, y: -64, length: 20, angle: 0 },
        { id: 'torso', name: 'Torso', parentId: 'hips', x: 0, y: -20, length: 65, angle: 0 },
        { id: 'neck', name: 'Neck', parentId: 'torso', x: 0, y: -70, length: 18, angle: 0 },
        { id: 'head', name: 'Head', parentId: 'neck', x: 0, y: -20, length: 40, angle: 0 },
        { id: 'armL', name: 'Left Arm', parentId: 'torso', x: -30, y: -72, length: 31, angle: -8 },
        { id: 'forearmL', name: 'Left Forearm', parentId: 'armL', x: 0, y: 31, length: 30, angle: 12 },
        { id: 'handL', name: 'Left Hand', parentId: 'forearmL', x: 0, y: 30, length: 10, angle: 0 },
        { id: 'armR', name: 'Right Arm', parentId: 'torso', x: 30, y: -72, length: 31, angle: 8 },
        { id: 'forearmR', name: 'Right Forearm', parentId: 'armR', x: 0, y: 31, length: 30, angle: -12 },
        { id: 'handR', name: 'Right Hand', parentId: 'forearmR', x: 0, y: 30, length: 10, angle: 0 },
        { id: 'legL', name: 'Left Leg', parentId: 'hips', x: -15, y: 0, length: 43, angle: 0 },
        { id: 'shinL', name: 'Left Shin', parentId: 'legL', x: 0, y: 41, length: 37, angle: 0 },
        { id: 'footL', name: 'Left Foot', parentId: 'shinL', x: 0, y: 35, length: 16, angle: 0 },
        { id: 'legR', name: 'Right Leg', parentId: 'hips', x: 15, y: 0, length: 43, angle: 0 },
        { id: 'shinR', name: 'Right Shin', parentId: 'legR', x: 0, y: 41, length: 37, angle: 0 },
        { id: 'footR', name: 'Right Foot', parentId: 'shinR', x: 0, y: 35, length: 16, angle: 0 },
      ],
      facial: {
        blink: 0,
        eyeDirX: 0,
        eyeDirY: 0,
        browLeft: 0,
        browRight: 0,
        mouthOpen: 0,
        mouthSmile: 0.2,
        viseme: 'rest',
        jawDrop: 0,
        headTilt: 0,
      },
    },
    expression: 'neutral',
    pose: 'idle',
    version: 1,
    tags: ['original', 'benchmark', 'apprentice'],
  };
}

/** Build a 12-second original cartoon benchmark scene with walk cycle, blinks, 4 expressions, lantern action & camera move. */
export function createBenchmarkStudioDocument(): StudioDocument {
  const duration = 12;
  const pip = createPipBenchmarkCharacter();
  const sq = (amount: number) => computeSquashStretch(amount);

  const transformKeyframes: TransformKeyframe[] = [
    { id: 'tr-0', time: 0, x: -0.55, y: 0, scale: 1.0, rotation: 0, opacity: 1, ...sq(0), easing: 'ease-out' },
    { id: 'tr-1', time: 2.2, x: -0.18, y: -0.02, scale: 1.02, rotation: 2, opacity: 1, ...sq(0.06), arcOffset: -0.02, easing: 'ease-in-out' },
    { id: 'tr-2', time: 4.0, x: 0.02, y: 0, scale: 1.04, rotation: 0, opacity: 1, ...sq(-0.08), easing: 'anticipate' },
    { id: 'tr-3', time: 5.5, x: 0.02, y: 0, scale: 1.04, rotation: -3, opacity: 1, ...sq(0.04), easing: 'ease-in-out' },
    { id: 'tr-4', time: 8.0, x: 0.08, y: -0.03, scale: 1.06, rotation: 2, opacity: 1, ...sq(0.1), arcOffset: -0.03, easing: 'overshoot' },
    { id: 'tr-5', time: 10.2, x: 0.08, y: 0, scale: 1.05, rotation: 0, opacity: 1, ...sq(-0.04), easing: 'ease-out' },
    { id: 'tr-6', time: 12.0, x: 0.08, y: 0, scale: 1.05, rotation: 0, opacity: 1, ...sq(0), easing: 'ease-in-out' },
  ];

  const boneKeyframes: BoneKeyframe[] = [
    // Walk cycle 0s -> 4s
    { id: 'bk-0', time: 0.0, angles: { torso: 6, head: -3, armL: 28, forearmL: -12, armR: -26, forearmR: 12, legL: -30, shinL: 14, legR: 28, shinR: -10 }, easing: 'ease-in-out' },
    { id: 'bk-1', time: 0.6, angles: { torso: 3, head: 0, armL: 0, forearmL: 4, armR: 0, forearmR: -4, legL: 2, shinL: 6, legR: -2, shinR: -6 }, easing: 'ease-in-out' },
    { id: 'bk-2', time: 1.2, angles: { torso: 6, head: -3, armL: -28, forearmL: 12, armR: 28, forearmR: -12, legL: 28, shinL: -10, legR: -30, shinR: 14 }, easing: 'ease-in-out' },
    { id: 'bk-3', time: 1.8, angles: { torso: 3, head: 1, armL: 0, forearmL: -4, armR: 0, forearmR: 4, legL: -2, shinL: -6, legR: 2, shinR: 6 }, easing: 'ease-in-out' },
    { id: 'bk-4', time: 2.4, angles: { torso: 6, head: -2, armL: 28, forearmL: -12, armR: -26, forearmR: 12, legL: -28, shinL: 12, legR: 26, shinR: -10 }, easing: 'ease-in-out' },
    { id: 'bk-5', time: 3.2, angles: { torso: 2, head: 0, armL: -18, forearmL: 8, armR: 18, forearmR: -8, legL: 14, shinL: -6, legR: -14, shinR: 6 }, easing: 'ease-in-out' },
    // Stop & surprise 4s -> 5.5s
    { id: 'bk-6', time: 4.0, angles: { torso: -6, head: -8, armL: -55, forearmL: -25, armR: 55, forearmR: 25, legL: -4, shinL: 4, legR: 4, shinR: -4 }, easing: 'anticipate' },
    // Thinking lean 5.5s -> 7.5s
    { id: 'bk-7', time: 6.2, angles: { torso: 8, head: 10, armL: -15, forearmL: 10, armR: -52, forearmR: -68, legL: 0, shinL: 0, legR: 0, shinR: 0 }, easing: 'ease-in-out' },
    // Raising lantern happily 7.5s -> 12s
    { id: 'bk-8', time: 8.2, angles: { torso: -4, head: -6, armL: -65, forearmL: -20, armR: -105, forearmR: -25, legL: -6, shinL: 4, legR: 6, shinR: -4 }, easing: 'overshoot' },
    { id: 'bk-9', time: 10.5, angles: { torso: -2, head: -2, armL: -25, forearmL: 10, armR: -92, forearmR: -18, legL: 0, shinL: 0, legR: 0, shinR: 0 }, easing: 'ease-in-out' },
    { id: 'bk-10', time: 12.0, angles: { torso: 0, head: 0, armL: -16, forearmL: 12, armR: -86, forearmR: -14, legL: 0, shinL: 0, legR: 0, shinR: 0 }, easing: 'ease-in-out' },
  ];

  const actingFacial: FacialKeyframe[] = [
    // Neutral curious walk
    { id: 'fc-0', time: 0.0, state: { eyeDirX: 0.35, eyeDirY: 0, browLeft: 0.05, browRight: 0.05, mouthOpen: 0, mouthSmile: 0.2, viseme: 'rest', jawDrop: 0, headTilt: 0 }, easing: 'ease-in-out' },
    // Surprised discovery
    { id: 'fc-1', time: 4.1, state: { eyeDirX: 0.6, eyeDirY: -0.2, browLeft: 0.85, browRight: 0.85, mouthOpen: 0.78, mouthSmile: -0.1, viseme: 'O', jawDrop: 0.75, headTilt: -6 }, easing: 'anticipate' },
    // Thinking
    { id: 'fc-2', time: 6.2, state: { eyeDirX: -0.3, eyeDirY: -0.35, browLeft: 0.45, browRight: -0.25, mouthOpen: 0.05, mouthSmile: -0.15, viseme: 'M', jawDrop: 0, headTilt: 8 }, easing: 'ease-in-out' },
    // Happy triumph
    { id: 'fc-3', time: 8.3, state: { eyeDirX: 0.1, eyeDirY: -0.1, browLeft: 0.35, browRight: 0.35, mouthOpen: 0.62, mouthSmile: 0.95, viseme: 'A', jawDrop: 0.45, headTilt: -4 }, easing: 'overshoot' },
    { id: 'fc-4', time: 11.2, state: { eyeDirX: 0, eyeDirY: 0, browLeft: 0.2, browRight: 0.2, mouthOpen: 0.18, mouthSmile: 0.88, viseme: 'E', jawDrop: 0.12, headTilt: 2 }, easing: 'ease-in-out' },
  ];

  const facialKeyframes = [...actingFacial, ...generateNaturalBlinks(duration, 2.8, 1.1)].sort((a, b) => a.time - b.time);

  return {
    project: {
      id: 'project-benchmark-pip',
      name: 'Pip and the Twilight Lantern',
      duration,
      revision: 1,
      tracks: [
        {
          id: 'v-bench',
          name: 'Scenes',
          kind: 'video',
          clips: [{ id: 'scene-bench-01', name: 'Twilight Street', start: 0, duration, color: '#3978aa' }],
        },
        {
          id: 'c-bench',
          name: 'Characters',
          kind: 'character',
          clips: [
            {
              id: 'clip-pip',
              name: 'Pip',
              start: 0,
              duration,
              color: '#d9534f',
              keyframes: transformKeyframes,
              boneKeyframes,
              facialKeyframes,
            },
          ],
        },
        { id: 'a-bench', name: 'Music', kind: 'music', clips: [] },
      ],
    },
    screenplay: {
      logline: 'Pip discovers a lost glowing lantern on a quiet twilight street and lifts it to light the way home.',
      genre: 'Animated Short',
      acts: [{ id: 'act-1', title: 'Discovery', summary: 'Pip walks down the twilight street, discovers the lantern, and raises it proudly.', sceneIds: ['scene-bench-01'] }],
      rawText: 'EXT. TWILIGHT STREET - SUNSET. Pip walks carefully along the cobblestones, spots a glowing lantern, pauses in thought, and lifts it into the sky.',
    },
    characters: [pip],
    voiceProfiles: [],
    dialogue: [],
    scenes: [
      {
        id: 'scene-bench-01',
        actId: 'act-1',
        title: 'Twilight Street',
        location: 'quiet village street',
        setting: 'exterior',
        timeOfDay: 'sunset',
        weather: 'clear',
        parallaxLayers: [
          { id: 'sky', depth: 0.1, color: '#3d348b' },
          { id: 'mid', depth: 0.5, color: '#f7b267' },
          { id: 'fg', depth: 1.0, color: '#4a4e69' },
        ],
        props: [{ id: 'prop-lantern', name: 'Glowing Lantern', x: 0.22, y: 0.08, scale: 0.85, rotation: 0 }],
        vfx: [{ id: 'vfx-glow', type: 'glow', start: 7.4, duration: 4.6, intensity: 0.55, color: '#ffdd88' }],
        characterIds: [pip.id],
        shots: [
          {
            id: 'shot-bench-01',
            sceneId: 'scene-bench-01',
            title: 'Pip Discovers the Lantern',
            description: 'Tracking wide shot pushing into a medium close-up as Pip raises the glowing lantern.',
            start: 0,
            duration,
            shotType: 'wide',
            characterIds: [pip.id],
            dialogueIds: [],
            animationNotes: 'Walk cycle -> surprise hold -> thoughtful tilt -> triumphant lantern lift.',
            cameraDirection: 'Gentle pan right and push-in from 1.0x to 1.28x zoom.',
            cameraKeyframes: [
              { id: 'cam-0', time: 0, x: 0.05, y: 0, zoom: 1.0, rotation: 0, shake: 0, depthOfField: 0 },
              { id: 'cam-1', time: 4.5, x: -0.02, y: -0.02, zoom: 1.12, rotation: 0, shake: 0, depthOfField: 0.1 },
              { id: 'cam-2', time: 9.0, x: -0.04, y: -0.04, zoom: 1.26, rotation: 0, shake: 0, depthOfField: 0.2 },
              { id: 'cam-3', time: 12.0, x: -0.04, y: -0.03, zoom: 1.28, rotation: 0, shake: 0, depthOfField: 0.2 },
            ],
            transition: 'cut',
            approved: true,
          },
        ],
        status: 'validated',
      },
    ],
    assets: [],
    renderSettings: {
      fps: 24,
      resolution: '1080p',
      aspectRatio: '16:9',
      format: 'mp4',
    },
    renderJobs: [],
    historyMeta: {
      savedAt: new Date().toISOString(),
      autosaveEnabled: true,
      version: 1,
    },
  };
}
