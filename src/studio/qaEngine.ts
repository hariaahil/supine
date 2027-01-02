import type { StudioDocument, ValidationIssue } from './types';
import { findRigHierarchyIssues } from './characterEngine';

export function validateStudioDocument(doc: StudioDocument): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const characterIds = new Set(doc.characters.map(c => c.id));
  const assetIds = new Set(doc.assets.map(a => a.id));
  const voiceIds = new Set(doc.voiceProfiles.map(v => v.id));

  if (!doc.project.name.trim()) {
    issues.push({
      id: 'proj-empty-name',
      severity: 'error',
      code: 'PROJECT_NAME_MISSING',
      message: 'Project name cannot be empty.',
      targetType: 'project',
      targetId: doc.project.id,
    });
  }

  if (doc.project.duration <= 0) {
    issues.push({
      id: 'proj-invalid-duration',
      severity: 'error',
      code: 'INVALID_DURATION',
      message: 'Project duration must be greater than zero.',
      targetType: 'project',
      targetId: doc.project.id,
    });
  }

  // Character & rig integrity
  for (const ch of doc.characters) {
    const rigIssues = findRigHierarchyIssues(ch.rig);
    rigIssues.forEach((msg, i) => {
      issues.push({
        id: `rig-${ch.id}-${i}`,
        severity: 'error',
        code: 'BROKEN_RIG_HIERARCHY',
        message: `${ch.name}: ${msg}`,
        targetType: 'character',
        targetId: ch.id,
      });
    });
    if (!ch.costumes.some(c => c.id === ch.activeCostumeId)) {
      issues.push({
        id: `costume-${ch.id}`,
        severity: 'warning',
        code: 'MISSING_ACTIVE_COSTUME',
        message: `${ch.name}: active costume "${ch.activeCostumeId}" not found.`,
        targetType: 'character',
        targetId: ch.id,
      });
    }
  }

  // Timeline clip validation & overlap detection
  for (const track of doc.project.tracks) {
    const sorted = [...track.clips].sort((a, b) => a.start - b.start);
    for (let i = 0; i < sorted.length; i++) {
      const clip = sorted[i];
      if (clip.start + clip.duration > doc.project.duration + 0.001) {
        issues.push({
          id: `clip-bounds-${clip.id}`,
          severity: 'error',
          code: 'CLIP_OUT_OF_BOUNDS',
          message: `Clip "${clip.name}" exceeds project duration.`,
          targetType: 'clip',
          targetId: clip.id,
        });
      }
      if (i > 0) {
        const prev = sorted[i - 1];
        // Different character clips and SFX/music may intentionally play together. Video scene overlaps are resolved deterministically by latest-starting scene in the renderer.
        const overlapNeedsReview = track.kind === 'voice' || (track.kind === 'character' && prev.name.trim().toLowerCase() === clip.name.trim().toLowerCase());
        if (overlapNeedsReview && prev.start + prev.duration > clip.start + 0.001) {
          issues.push({
            id: `clip-overlap-${prev.id}-${clip.id}`,
            severity: 'warning',
            code: 'TIMELINE_OVERLAP',
            message: `Clips "${prev.name}" and "${clip.name}" overlap on track "${track.name}".`,
            targetType: 'clip',
            targetId: clip.id,
          });
        }
      }
    }
  }

  // Scene & shot validation
  for (const scene of doc.scenes) {
    if (scene.backgroundAssetId && !assetIds.has(scene.backgroundAssetId)) {
      issues.push({
        id: `scene-bg-${scene.id}`,
        severity: 'warning',
        code: 'MISSING_ASSET',
        message: `Scene "${scene.title}" references missing background asset "${scene.backgroundAssetId}".`,
        targetType: 'scene',
        targetId: scene.id,
      });
    }
    if (scene.shots.length === 0) {
      issues.push({
        id: `scene-empty-${scene.id}`,
        severity: 'warning',
        code: 'EMPTY_SCENE',
        message: `Scene "${scene.title}" has no shots yet.`,
        targetType: 'scene',
        targetId: scene.id,
      });
    }
    for (const cid of scene.characterIds) {
      if (!characterIds.has(cid)) {
        issues.push({
          id: `scene-char-${scene.id}-${cid}`,
          severity: 'error',
          code: 'BROKEN_CHARACTER_REF',
          message: `Scene "${scene.title}" references unknown character "${cid}".`,
          targetType: 'scene',
          targetId: scene.id,
        });
      }
    }
    for (const shot of scene.shots) {
      if (shot.duration <= 0) {
        issues.push({
          id: `shot-dur-${shot.id}`,
          severity: 'error',
          code: 'INVALID_SHOT_DURATION',
          message: `Shot "${shot.title}" must have positive duration.`,
          targetType: 'shot',
          targetId: shot.id,
        });
      }
      if (shot.characterIds.length === 0 && shot.dialogueIds.length === 0) {
        issues.push({
          id: `shot-empty-${shot.id}`,
          severity: 'info',
          code: 'EMPTY_SHOT',
          message: `Shot "${shot.title}" has no assigned characters or dialogue.`,
          targetType: 'shot',
          targetId: shot.id,
        });
      }
    }
  }

  // Audio & lip-sync validation
  for (const line of doc.dialogue) {
    if (!characterIds.has(line.characterId)) {
      issues.push({
        id: `dlg-char-${line.id}`,
        severity: 'error',
        code: 'BROKEN_CHARACTER_REF',
        message: `Dialogue "${line.id}" references unknown character "${line.characterId}".`,
        targetType: 'audio',
        targetId: line.id,
      });
    }
    if (line.voiceProfileId && !voiceIds.has(line.voiceProfileId)) {
      issues.push({
        id: `dlg-voice-${line.id}`,
        severity: 'warning',
        code: 'MISSING_VOICE_PROFILE',
        message: `Dialogue "${line.id}" uses unknown voice profile "${line.voiceProfileId}".`,
        targetType: 'audio',
        targetId: line.id,
      });
    }
    if (line.lipSync.length === 0 && line.text.trim().length > 0) {
      issues.push({
        id: `dlg-lipsync-${line.id}`,
        severity: 'warning',
        code: 'MISSING_LIP_SYNC',
        message: `Dialogue "${line.id}" has no lip-sync cues generated.`,
        targetType: 'audio',
        targetId: line.id,
      });
    }
  }

  return issues;
}

export function isProductionReady(doc: StudioDocument): boolean {
  return !validateStudioDocument(doc).some(i => i.severity === 'error');
}
