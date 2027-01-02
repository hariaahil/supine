import { useEffect, useMemo, useRef, useState } from 'react';
import {
  MCP_TOOLS,
  createInitialStudioDocument,
  executeMcpTool,
  isProductionReady,
  normalizeStudioDocument,
  validateStudioDocument,
  type AspectRatio,
  type ExpressionName,
  type ExportFormat,
  type ResolutionPreset,
  type ShotType,
  type StudioDocument,
  type VfxType,
} from './index';

type HubTab =
  | 'mcp'
  | 'characters'
  | 'assets'
  | 'scenes'
  | 'storyboard'
  | 'audio'
  | 'render'
  | 'qa';

const EXPRESSIONS: ExpressionName[] = [
  'neutral',
  'happy',
  'sad',
  'angry',
  'surprised',
  'scared',
  'thinking',
  'laughing',
  'crying',
];

const SHOT_TYPES: ShotType[] = [
  'establishing',
  'wide',
  'medium',
  'close-up',
  'over-the-shoulder',
  'two-shot',
];

const VFX_TYPES: VfxType[] = [
  'rain',
  'snow',
  'smoke',
  'fire',
  'wind',
  'dust',
  'sparks',
  'explosion',
  'water',
  'glow',
  'speed-lines',
  'impact',
  'magic',
];

export interface StudioWorkbenchProps {
  onClose: () => void;
  projectName: string;
  project: StudioDocument['project'];
  onProjectChange: (project: StudioDocument['project']) => void;
}

export function StudioWorkbench({ onClose, projectName, project, onProjectChange }: StudioWorkbenchProps) {
  const [doc, setDoc] = useState<StudioDocument>(() => ({ ...createInitialStudioDocument(projectName), project }));
  const hydratedRef = useRef(false);
  const lastProjectRef = useRef(JSON.stringify(project));

  // The editor and MCP tools share the Durable Object document. Polling makes
  // generations created by external MCP clients appear in an already-open UI.
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch('/api/studio');
        if (!response.ok) throw new Error(`Studio sync failed (${response.status})`);
        const payload = await response.json() as { document?: StudioDocument };
        if (!payload.document || !active) return;
        hydratedRef.current = true;
        const normalized = normalizeStudioDocument(payload.document);
        setDoc(current => JSON.stringify(current) === JSON.stringify(normalized) ? current : normalized);
        const nextProject = JSON.stringify(payload.document.project);
        if (nextProject !== lastProjectRef.current) {
          lastProjectRef.current = nextProject;
          onProjectChange(payload.document.project);
        }
      } catch (error) {
        if (active) setToolOutput(JSON.stringify({ ok: false, error: String(error) }, null, 2));
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1500);
    return () => { active = false; window.clearInterval(timer); };
  }, [onProjectChange]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    const nextProject = JSON.stringify(doc.project);
    if (nextProject !== lastProjectRef.current) {
      lastProjectRef.current = nextProject;
      onProjectChange(doc.project);
    }
    void fetch('/api/studio', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ document: doc }),
    }).catch(error => setToolOutput(JSON.stringify({ ok: false, error: `Could not save Studio state: ${String(error)}` }, null, 2)));
  }, [doc, onProjectChange]);
  const [tab, setTab] = useState<HubTab>('mcp');

  // MCP Console state
  const [selectedTool, setSelectedTool] = useState<string>(MCP_TOOLS[0].name);
  const [toolArgs, setToolArgs] = useState<string>('{}');
  const [toolOutput, setToolOutput] = useState<string>('');

  // Character form state
  const [newCharName, setNewCharName] = useState('');
  const [newCharRole, setNewCharRole] = useState('');

  // Scene & Shot form state
  const [newSceneTitle, setNewSceneTitle] = useState('');
  const [newSceneLocation, setNewSceneLocation] = useState('');
  const [newPropName, setNewPropName] = useState('');
  const [newShotTitle, setNewShotTitle] = useState('');
  const [newShotType, setNewShotType] = useState<ShotType>('medium');
  const [selectedSceneId, setSelectedSceneId] = useState<string>(doc.scenes[0]?.id ?? '');
  const [newVfxType, setNewVfxType] = useState<VfxType>('rain');

  // Audio form state
  const [dlgText, setDlgText] = useState('');
  const [dlgCharId, setDlgCharId] = useState<string>(doc.characters[0]?.id ?? '');
  const [dlgEmotion, setDlgEmotion] = useState<ExpressionName>('happy');

  const issues = useMemo(() => validateStudioDocument(doc), [doc]);
  const ready = useMemo(() => isProductionReady(doc), [doc]);

  function runTool(name: string, args: Record<string, unknown>) {
    const res = executeMcpTool(doc, name, args);
    if (res.ok) setDoc(res.document);
    setToolOutput(JSON.stringify(res.ok ? { ok: true, tool: name, data: res.data } : { ok: false, error: res.error }, null, 2));
    return res;
  }

  function handleRunMcpConsole() {
    try {
      const parsed = toolArgs.trim() ? (JSON.parse(toolArgs) as Record<string, unknown>) : {};
      runTool(selectedTool, parsed);
    } catch (err) {
      setToolOutput(JSON.stringify({ ok: false, error: `Invalid JSON: ${String(err)}` }, null, 2));
    }
  }

  const activeScene = doc.scenes.find(s => s.id === selectedSceneId) ?? doc.scenes[0];

  return (
    <div className="studio-hub-overlay" role="dialog" aria-label="Supine Studio Hub">
      <div className="studio-hub">
        <header className="studio-hub-header">
          <div>
            <strong>SUPINE STUDIO HUB</strong>
            <span className="studio-hub-sub">
              {doc.project.name} · {doc.characters.length} chars · {doc.scenes.length} scenes · {MCP_TOOLS.length} MCP tools
            </span>
          </div>
          <button type="button" className="secondary" onClick={onClose}>Close</button>
        </header>

        <nav className="studio-hub-tabs">
          {(
            [
              ['mcp', 'AI Director / MCP'],
              ['characters', 'Characters & Rig'],
              ['assets', 'Visual Generator'],
              ['scenes', 'Scenes & VFX'],
              ['storyboard', 'Storyboard'],
              ['audio', 'Audio & Lip-Sync'],
              ['render', 'Render & Export'],
              ['qa', `QA (${issues.length})`],
            ] as Array<[HubTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={tab === id ? 'hub-tab active' : 'hub-tab'}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="studio-hub-body">
          {tab === 'mcp' && (
            <div className="hub-grid">
              <div className="hub-card">
                <h4>Run MCP Tool ({MCP_TOOLS.length} available)</h4>
                <label className="hub-field">
                  Tool
                  <select value={selectedTool} onChange={e => setSelectedTool(e.target.value)}>
                    {MCP_TOOLS.map(t => (
                      <option key={t.name} value={t.name}>
                        [{t.category}] {t.name}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="hub-muted">{MCP_TOOLS.find(t => t.name === selectedTool)?.description}</p>
                <label className="hub-field">
                  JSON Arguments
                  <textarea rows={4} value={toolArgs} onChange={e => setToolArgs(e.target.value)} />
                </label>
                <button type="button" className="primary" onClick={handleRunMcpConsole}>
                  Execute Tool
                </button>
              </div>
              <div className="hub-card">
                <h4>Result</h4>
                <pre className="hub-pre">{toolOutput || 'Select a tool and click Execute Tool.'}</pre>
              </div>
            </div>
          )}

          {tab === 'characters' && (
            <div className="hub-grid">
              <div className="hub-card">
                <h4>Create Character</h4>
                <label className="hub-field">
                  Name
                  <input value={newCharName} onChange={e => setNewCharName(e.target.value)} placeholder="e.g. Maya" />
                </label>
                <label className="hub-field">
                  Role
                  <input value={newCharRole} onChange={e => setNewCharRole(e.target.value)} placeholder="e.g. Hero" />
                </label>
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    if (!newCharName.trim()) return;
                    const res = runTool('create_character', { name: newCharName.trim(), role: newCharRole.trim() || undefined });
                    if (res.ok) {
                      setNewCharName('');
                      setNewCharRole('');
                    }
                  }}
                >
                  Add Character
                </button>
              </div>
              <div className="hub-card">
                <h4>Cast & Rig ({doc.characters.length})</h4>
                <div className="hub-list">
                  {doc.characters.map(ch => (
                    <div key={ch.id} className="hub-list-item">
                      <div>
                        <strong>{ch.name}</strong> <span className="hub-muted">({ch.rig.preset} · {ch.rig.bones.length} bones)</span>
                      </div>
                      <div className="hub-inline-controls">
                        <select
                          aria-label={`Expression for ${ch.name}`}
                          value={ch.expression}
                          onChange={e => runTool('set_character_expression', { characterId: ch.id, expression: e.target.value })}
                        >
                          {EXPRESSIONS.map(expr => (
                            <option key={expr} value={expr}>{expr}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="small-btn"
                          onClick={() => runTool('add_character_costume', { characterId: ch.id, name: `Alt ${ch.costumes.length + 1}` })}
                        >
                          + Costume ({ch.costumes.length})
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}


          {tab === 'assets' && (
            <div className="hub-grid">
              <div className="hub-card">
                <h4>Native 2D Visual Generator</h4>
                <p className="hub-muted">Traditional 2D production: generate a character model sheet plus separate transparent cel layers for head, torso, arms, legs and neck. Reuse painted-style environment and prop assets, then animate poses with interpolated bone keyframes and composite the scene. Native assets run locally without image API credits or provider keys.</p>
                <div className="hub-list">
                  {doc.characters.map(character => {
                    const art = doc.assets.find(asset => asset.id === `art-${character.id}`);
                    return (
                      <div key={character.id} className="hub-list-item">
                        <div className="hub-inline-controls">
                          <strong>{character.name}</strong>
                          <span className="hub-muted">{art ? 'Artwork ready' : 'No artwork yet'}</span>
                        </div>
                        {doc.assets.some(asset => asset.id.startsWith(`cel-${character.id}-`)) && <div className="hub-list-item"><strong>Character cel layers</strong><div className="hub-inline-controls" style={{ flexWrap: 'wrap' }}>{doc.assets.filter(asset => asset.id.startsWith(`cel-${character.id}-`)).map(layer => <div key={layer.id} style={{ display: 'grid', gap: 4, justifyItems: 'center' }}>{layer.dataUrl && <img src={layer.dataUrl} alt={layer.name} style={{ width: 82, height: 82, objectFit: 'contain', background: '#202733', borderRadius: 8 }} />}<span className="hub-muted">{layer.tags.find(tag => ['head','torso','arms','legs','neck'].includes(tag)) ?? 'cel'}</span></div>)}</div></div>}
                        {character.views.front && <div className="hub-inline-controls" style={{ flexWrap: 'wrap' }}>
                          {(['front', 'side', 'back'] as const).map(view => character.views[view] && (
                            <div key={view} style={{ display: 'grid', gap: 4, justifyItems: 'center' }}>
                              <img src={character.views[view]} alt={character.name + ' ' + view + ' view'} style={{ width: 100, height: 110, objectFit: 'contain', background: '#202733', borderRadius: 8 }} />
                              <span className="hub-muted">{view}</span>
                            </div>
                          ))}
                        </div>}
                        <button type="button" className="primary" onClick={() => runTool('generate_character_art', { characterId: character.id })}>
                          {art ? 'Regenerate character artwork' : 'Generate character artwork'}
                        </button>
                      </div>
                    );
                  })}
                  {doc.characters.length === 0 && <p className="hub-muted">Create a character first in Characters & Rig.</p>}
                </div>
              </div>
              <div className="hub-card">
                <h4>Environments & Props</h4>
                <label className="hub-field">
                  Active Scene
                  <select value={activeScene?.id ?? ''} onChange={e => setSelectedSceneId(e.target.value)}>
                    {doc.scenes.map(scene => <option key={scene.id} value={scene.id}>{scene.title} · {scene.location}</option>)}
                  </select>
                </label>
                {activeScene && (
                  <>
                    {activeScene.backgroundAssetId && (() => {
                      const background = doc.assets.find(asset => asset.id === activeScene.backgroundAssetId);
                      return background?.dataUrl ? <img src={background.dataUrl} alt={background.name} style={{ width: '100%', maxHeight: 190, objectFit: 'cover', borderRadius: 10, marginBottom: 10 }} /> : null;
                    })()}
                    <button type="button" className="primary" onClick={() => runTool('generate_scene_art', { sceneId: activeScene.id })}>
                      {activeScene.backgroundAssetId ? 'Regenerate environment' : 'Generate environment'}
                    </button>
                    <label className="hub-field">
                      Prop name
                      <input value={newPropName} onChange={e => setNewPropName(e.target.value)} placeholder="e.g. royal throne, brass pot, lantern" />
                    </label>
                    <button type="button" className="secondary" disabled={!newPropName.trim()} onClick={() => {
                      const result = runTool('generate_prop_art', { sceneId: activeScene.id, name: newPropName.trim() });
                      if (result.ok) setNewPropName('');
                    }}>Generate and add prop</button>
                    <div className="hub-list">
                      {activeScene.props.map(prop => {
                        const asset = doc.assets.find(item => item.id === prop.assetId);
                        return <div className="hub-list-item" key={prop.id}>
                          <strong>{prop.name}</strong>
                          {asset?.dataUrl && <img src={asset.dataUrl} alt={prop.name} style={{ width: 90, height: 90, objectFit: 'contain', background: '#202733', borderRadius: 8 }} />}
                        </div>;
                      })}
                    </div>
                  </>
                )}
                {!activeScene && <p className="hub-muted">Create a scene first in Scenes & VFX.</p>}
              </div>
              <div className="hub-card">
                <h4>Asset Library ({doc.assets.length})</h4>
                <div className="hub-list">
                  {doc.assets.map(asset => (
                    <div className="hub-list-item" key={asset.id}>
                      <strong>{asset.name}</strong>
                      <span className="hub-muted">{asset.category} · {asset.metadata?.model ?? 'imported'} · {asset.metadata?.status ?? 'ready'}</span>
                      {asset.dataUrl?.startsWith('data:image/') && <img src={asset.dataUrl} alt={asset.name} style={{ width: 110, height: 90, objectFit: 'contain', background: '#202733', borderRadius: 8 }} />}
                    </div>
                  ))}
                  {doc.assets.length === 0 && <p className="hub-muted">Generated and imported assets will appear here.</p>}
                </div>
              </div>
            </div>
          )}

          {tab === 'scenes' && (
            <div className="hub-grid">
              <div className="hub-card">
                <h4>Create Scene</h4>
                <label className="hub-field">
                  Title
                  <input value={newSceneTitle} onChange={e => setNewSceneTitle(e.target.value)} placeholder="e.g. Rooftop Finale" />
                </label>
                <label className="hub-field">
                  Location
                  <input value={newSceneLocation} onChange={e => setNewSceneLocation(e.target.value)} placeholder="e.g. City Roof" />
                </label>
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    if (!newSceneTitle.trim() || !newSceneLocation.trim()) return;
                    const res = runTool('create_scene', { title: newSceneTitle.trim(), location: newSceneLocation.trim() });
                    if (res.ok && res.data && typeof (res.data as { id?: string }).id === 'string') {
                      setSelectedSceneId((res.data as { id: string }).id);
                      setNewSceneTitle('');
                      setNewSceneLocation('');
                    }
                  }}
                >
                  Add Scene
                </button>
              </div>

              <div className="hub-card">
                <h4>Shot & VFX Controls</h4>
                <label className="hub-field">
                  Active Scene
                  <select value={activeScene?.id ?? ''} onChange={e => setSelectedSceneId(e.target.value)}>
                    {doc.scenes.map(s => (
                      <option key={s.id} value={s.id}>{s.title} ({s.location})</option>
                    ))}
                  </select>
                </label>
                <label className="hub-field">
                  New Shot Title
                  <input value={newShotTitle} onChange={e => setNewShotTitle(e.target.value)} placeholder="e.g. Wide establish" />
                </label>
                <label className="hub-field">
                  Shot Framing
                  <select value={newShotType} onChange={e => setNewShotType(e.target.value as ShotType)}>
                    {SHOT_TYPES.map(st => <option key={st} value={st}>{st}</option>)}
                  </select>
                </label>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    if (!activeScene || !newShotTitle.trim()) return;
                    runTool('create_shot', { sceneId: activeScene.id, title: newShotTitle.trim(), shotType: newShotType, duration: 4 });
                    setNewShotTitle('');
                  }}
                >
                  Add Shot
                </button>

                <hr className="hub-hr" />
                <div className="hub-inline-controls">
                  <select value={newVfxType} onChange={e => setNewVfxType(e.target.value as VfxType)}>
                    {VFX_TYPES.map(v => <option key={v} value={v}>{v}</option>)}
                  </select>
                  <button
                    type="button"
                    className="small-btn"
                    onClick={() => {
                      if (!activeScene) return;
                      setDoc(prev => ({
                        ...prev,
                        scenes: prev.scenes.map(s =>
                          s.id === activeScene.id
                            ? {
                                ...s,
                                vfx: [
                                  ...s.vfx,
                                  { id: `vfx-${Date.now()}`, type: newVfxType, start: 0, duration: 6, intensity: 0.7 },
                                ],
                              }
                            : s,
                        ),
                      }));
                    }}
                  >
                    + Add VFX Layer
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'storyboard' && (
            <div className="hub-card">
              <h4>Storyboard ({doc.scenes.reduce((n, s) => n + s.shots.length, 0)} shots)</h4>
              <div className="hub-list">
                {doc.scenes.map(s => (
                  <div key={s.id} className="hub-list-item">
                    <strong>{s.title}</strong>
                    <span className="hub-muted">{s.location} · {s.timeOfDay} · {s.vfx.length} VFX</span>
                    <div className="hub-shots">
                      {s.shots.length === 0 && <span className="hub-muted">No shots yet — add shots in Scenes & VFX.</span>}
                      {s.shots.map(sh => (
                        <div key={sh.id} className="hub-shot-card">
                          <div><strong>{sh.title}</strong></div>
                          <div className="hub-muted">{sh.shotType} · {sh.duration}s</div>
                          <button
                            type="button"
                            className="small-btn"
                            onClick={() =>
                              setDoc(prev => ({
                                ...prev,
                                scenes: prev.scenes.map(sc =>
                                  sc.id === s.id
                                    ? {
                                        ...sc,
                                        shots: sc.shots.map(x => (x.id === sh.id ? { ...x, approved: !x.approved } : x)),
                                      }
                                    : sc,
                                ),
                              }))
                            }
                          >
                            {sh.approved ? 'Approved' : 'Approve'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'audio' && (
            <div className="hub-grid">
              <div className="hub-card">
                <h4>Add Dialogue + Auto Lip-Sync</h4>
                <label className="hub-field">
                  Character
                  <select value={dlgCharId} onChange={e => setDlgCharId(e.target.value)}>
                    {doc.characters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </label>
                <label className="hub-field">
                  Emotion
                  <select value={dlgEmotion} onChange={e => setDlgEmotion(e.target.value as ExpressionName)}>
                    {EXPRESSIONS.map(ex => <option key={ex} value={ex}>{ex}</option>)}
                  </select>
                </label>
                <label className="hub-field">
                  Line
                  <input value={dlgText} onChange={e => setDlgText(e.target.value)} placeholder="Hello world!" />
                </label>
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    if (!dlgText.trim()) return;
                    const res = runTool('add_dialogue', {
                      characterId: dlgCharId || doc.characters[0]?.id,
                      text: dlgText.trim(),
                      start: 0,
                      duration: 3,
                      emotion: dlgEmotion,
                    });
                    if (res.ok) setDlgText('');
                  }}
                >
                  Generate Dialogue & Visemes
                </button>
              </div>
              <div className="hub-card">
                <h4>Dialogue & Viseme Cues ({doc.dialogue.length})</h4>
                <div className="hub-list">
                  {doc.dialogue.length === 0 && <p className="hub-muted">No dialogue lines yet.</p>}
                  {doc.dialogue.map(line => (
                    <div key={line.id} className="hub-list-item">
                      <strong>"{line.text}"</strong>
                      <span className="hub-muted">{line.emotion} · {line.lipSync.length} viseme cues</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'render' && (
            <div className="hub-grid">
              <div className="hub-card">
                <h4>Render Settings</h4>
                <label className="hub-field">
                  Resolution
                  <select
                    value={doc.renderSettings.resolution}
                    onChange={e => setDoc(p => ({ ...p, renderSettings: { ...p.renderSettings, resolution: e.target.value as ResolutionPreset } }))}
                  >
                    {(['720p', '1080p', '1440p', '4k'] as ResolutionPreset[]).map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                </label>
                <label className="hub-field">
                  Aspect Ratio
                  <select
                    value={doc.renderSettings.aspectRatio}
                    onChange={e => setDoc(p => ({ ...p, renderSettings: { ...p.renderSettings, aspectRatio: e.target.value as AspectRatio } }))}
                  >
                    {(['16:9', '9:16', '1:1'] as AspectRatio[]).map(a => <option key={a} value={a}>{a}</option>)}
                  </select>
                </label>
                <label className="hub-field">
                  FPS
                  <select
                    value={doc.renderSettings.fps}
                    onChange={e => setDoc(p => ({ ...p, renderSettings: { ...p.renderSettings, fps: Number(e.target.value) as 12 | 24 | 30 | 60 } }))}
                  >
                    {[12, 24, 30, 60].map(f => <option key={f} value={f}>{f}</option>)}
                  </select>
                </label>
                <label className="hub-field">
                  Format
                  <select
                    value={doc.renderSettings.format}
                    onChange={e => setDoc(p => ({ ...p, renderSettings: { ...p.renderSettings, format: e.target.value as ExportFormat } }))}
                  >
                    <option value="webm">WebM</option>
                    <option value="mp4">MP4 (queued job)</option>
                  </select>
                </label>
                <button type="button" className="primary" onClick={() => runTool('export_movie', { format: doc.renderSettings.format })}>
                  Queue Full Movie Render
                </button>
              </div>
              <div className="hub-card">
                <h4>Render Queue ({doc.renderJobs.length})</h4>
                <div className="hub-list">
                  {doc.renderJobs.length === 0 && <p className="hub-muted">No render jobs queued yet.</p>}
                  {doc.renderJobs.map(job => (
                    <div key={job.id} className="hub-list-item">
                      <strong>{job.scope.toUpperCase()} · {job.status}</strong>
                      <span className="hub-muted">{job.totalFrames} frames · {job.id}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'qa' && (
            <div className="hub-card">
              <h4>Production QA Report — {ready ? 'READY' : 'ISSUES FOUND'}</h4>
              <div className="hub-list">
                {issues.length === 0 && <p className="hub-muted">No errors, warnings, or info items found.</p>}
                {issues.map(issue => (
                  <div key={issue.id} className={`hub-list-item severity-${issue.severity}`}>
                    <strong>[{issue.severity.toUpperCase()}] {issue.code}</strong>
                    <span className="hub-muted">{issue.message}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
