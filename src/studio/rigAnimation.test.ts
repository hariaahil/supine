import { describe, expect, it } from 'vitest';
import { createRigMotionKeyframes, sampleBonePose, sampleFacialState, solveTwoBoneIK } from './rigAnimation';

const base = { blink:0, eyeDirX:0, eyeDirY:0, browLeft:0, browRight:0, mouthOpen:0, mouthSmile:0, viseme:'rest' as const, jawDrop:0, headTilt:0 };

describe('skeletal and facial animation engine', () => {
  it('interpolates individual bones with shortest-path angle wrapping', () => {
    const value = sampleBonePose([
      { id:'a', time:0, angles:{ armL:170 } },
      { id:'b', time:2, angles:{ armL:-170 } },
    ],1);
    expect(value.armL).toBeCloseTo(180);
  });
  it('interpolates facial channels and switches visemes at the next key', () => {
    const value = sampleFacialState([
      { id:'a', time:0, state:{ mouthOpen:0, viseme:'M' } },
      { id:'b', time:2, state:{ mouthOpen:1, viseme:'A' } },
    ],1,base);
    expect(value.mouthOpen).toBeCloseTo(.5);
    expect(value.viseme).toBe('M');
  });
  it('creates articulated limb tracks for a walk cycle', () => {
    const rig=createRigMotionKeyframes(4,'walk');
    expect(rig.bones.length).toBeGreaterThan(3);
    expect(rig.bones[0].angles.armL).toBeDefined();
    expect(rig.bones[0].angles.legR).toBeDefined();
  });
  it('solves a reachable two-bone IK target', () => {
    const result=solveTwoBoneIK({x:0,y:0},{x:10,y:10},12,12);
    expect(Number.isFinite(result.upperAngle)).toBe(true);
    expect(Number.isFinite(result.lowerAngle)).toBe(true);
    expect(Math.hypot(result.reachable.x,result.reachable.y)).toBeCloseTo(Math.sqrt(200));
  });
});
