export type TrackKind = 'video' | 'character' | 'voice' | 'music' | 'sfx';
import type { TransformKeyframe } from './animation';
import type { BoneKeyframe, FacialKeyframe } from './studio/rigAnimation';

export type Clip = { id: string; name: string; start: number; duration: number; color: string; protected?: boolean; keyframes?: TransformKeyframe[]; boneKeyframes?: BoneKeyframe[]; facialKeyframes?: FacialKeyframe[] };
export type Track = { id: string; name: string; kind: TrackKind; clips: Clip[] };
export type StudioProject = { id: string; name: string; duration: number; revision: number; tracks: Track[] };
export const initialProject: StudioProject = {
  id: 'project-demo', name: 'The Greedy Monkey', duration: 60, revision: 1,
  tracks: [
    { id: 'v1', name: 'Scenes', kind: 'video', clips: [{ id: 'scene-01', name: 'Forest opening', start: 0, duration: 12, color: '#3978aa' }, { id: 'scene-02', name: 'The discovery', start: 12, duration: 16, color: '#3978aa' }, { id: 'scene-03', name: 'The choice', start: 28, duration: 14, color: '#3978aa' }] },
    { id: 'c1', name: 'Characters', kind: 'character', clips: [{ id: 'char-01', name: 'Monkey hero', start: 1, duration: 40, color: '#8058b8' }] },
    { id: 'a1', name: 'Dialogue', kind: 'voice', clips: [{ id: 'voice-01', name: 'Narration', start: 0, duration: 36, color: '#ad7a3d' }] },
    { id: 'a2', name: 'Music', kind: 'music', clips: [{ id: 'music-01', name: 'Gentle forest theme', start: 0, duration: 58, color: '#39836b' }] },
    { id: 'a3', name: 'Sound effects', kind: 'sfx', clips: [{ id: 'sfx-01', name: 'Forest ambience', start: 0, duration: 60, color: '#9a7b3d' }] }
  ]
};
