"""Local Blender -> Piper -> FFmpeg production pipeline."""
from __future__ import annotations
import json, os, subprocess, tempfile
from pathlib import Path
from .tooling import find_tool
from .asset_cache import AssetCache
from .job_store import JobStore

BLENDER_SCENE = r'''import bpy, math, sys
from mathutils import Vector
args=sys.argv[sys.argv.index("--")+1:]
out=Path(args[0]) if False else __import__('pathlib').Path(args[0])
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
s=bpy.context.scene; s.render.engine='CYCLES'; s.cycles.samples=24
s.render.resolution_x=1080; s.render.resolution_y=1920; s.render.resolution_percentage=100
s.render.fps=30; s.frame_end=150
s.world.color=(0.025,0.035,0.06)
def mat(n,c,metal=0):
 m=bpy.data.materials.new(n); m.diffuse_color=(*c,1); m.metallic=metal; m.roughness=.32; return m
silver=mat('Aircraft titanium',(.42,.5,.58),.72); dark=mat('Engine dark',(.035,.045,.055),.35); blue=mat('Wing blue',(.035,.18,.42),.45)
def cube(n,loc,scale,ma,bevel=.1):
 bpy.ops.mesh.primitive_cube_add(size=1, location=loc); o=bpy.context.object; o.name=n; o.dimensions=scale; bpy.ops.object.transform_apply(location=False,rotation=False,scale=True); o.data.materials.append(ma)
 if bevel: mod=o.modifiers.new('Soft manufactured edges','BEVEL'); mod.width=bevel; mod.segments=3
 return o
def cyl(n,loc,r,depth,ma,rot=(0,0,0)):
 bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=r, depth=depth, location=loc, rotation=rot); o=bpy.context.object; o.name=n; o.data.materials.append(ma); return o
# Fuselage, wings, tail and twin engines: stylized but recognizable commercial jet.
cyl('Fuselage',(0,0,0),.42,8.2,silver,(0,math.pi/2,0))
cube('Main wing',(0,0,-.05),(2.4,13,.16),blue,.08)
cube('Horizontal stabilizer',(-3.1,0,.05),(1.2,4.2,.12),silver,.06)
cube('Vertical tail',(-3.25,0,.65),(1.3,.16,1.5),blue,.06)
for y in (-2.1,2.1):
 cyl('Turbofan nacelle',(-.3,y,-.65),.52,1.6,dark,(0,math.pi/2,0)); cyl('Fan intake',(.52,y,-.65),.43,.06,silver,(0,math.pi/2,0))
# Camera and lighting
bpy.ops.object.light_add(type='AREA', location=(2,-5,8)); bpy.context.object.data.energy=1700; bpy.context.object.data.shape='DISK'; bpy.context.object.data.size=8
bpy.ops.object.camera_add(location=(10,-13,9)); cam=bpy.context.object; cam.rotation_euler=(Vector((0,0,0))-cam.location).to_track_quat('-Z','Y').to_euler(); cam.data.lens=48; s.camera=cam
s.render.image_settings.file_format='PNG'; s.render.film_transparent=False
# A slow camera orbit gives a short product-style 3D reveal.
for f in (1,75,150):
 cam.location=(10*math.cos((f-1)/149*.35),-13+8*math.sin((f-1)/149*.35),9); cam.rotation_euler=(Vector((0,0,0))-cam.location).to_track_quat('-Z','Y').to_euler(); cam.keyframe_insert(data_path='location',frame=f); cam.keyframe_insert(data_path='rotation_euler',frame=f)
s.render.filepath=str(out/'frame_'); bpy.ops.wm.save_as_mainfile(filepath=str(out/'aircraft.blend')); bpy.ops.render.render(animation=True)
'''

def run_job(jid: str, store: JobStore, cache: AssetCache):
    job=store.get(jid)
    if not job:return
    payload=job['payload']; title=job['title']; work=store.root/'jobs'/jid; work.mkdir(parents=True,exist_ok=True)
    try:
        store.update(jid,status='running',stage='preflight',progress=5,error=None); store.checkpoint(jid,'preflight','running')
        blender,ffmpeg,piper=find_tool('blender'),find_tool('ffmpeg'),find_tool('piper')
        missing=[n for n,v in [('blender',blender),('ffmpeg',ffmpeg),('piper',piper)] if not v]
        if missing: raise RuntimeError('Missing required local tools: '+', '.join(missing)+'. Install them and restart the worker.')
        store.checkpoint(jid,'preflight','complete',json.dumps({'blender':blender,'ffmpeg':ffmpeg,'piper':piper}))
        script=work/'scene.py'; script.write_text(BLENDER_SCENE,encoding='utf-8')
        store.update(jid,stage='3d_render',progress=15); store.checkpoint(jid,'3d_render','running')
        spec={'scene':'frameforge-aircraft-v1','title':title,'frames':150,'resolution':[1080,1920],'fps':30}
        blend=cache.get('blender-project',spec)
        if blend is None:
            p=subprocess.run([blender,'-b','--python',str(script),'--',str(work)],capture_output=True,text=True,timeout=7200)
            if p.returncode: raise RuntimeError('Blender scene creation/render failed: '+(p.stderr or p.stdout)[-2500:])
            blend=cache.put('blender-project',spec,work/'aircraft.blend')
        else:
            # A cached .blend is reusable, but image frames are job outputs and
            # must be rendered into this job directory on every production.
            p=subprocess.run([blender,'-b',str(blend),'-o',str(work/'frame_'),'-a'],capture_output=True,text=True,timeout=7200)
            if p.returncode: raise RuntimeError('Blender cached-scene render failed: '+(p.stderr or p.stdout)[-2500:])
        store.checkpoint(jid,'3d_render','complete',str(blend)); store.update(jid,stage='narration',progress=70)
        narration=payload.get('narration') or 'An aircraft flies because its wings generate lift as air moves around them. The engines provide thrust, pushing the aircraft forward. The fuselage carries passengers and cargo, while the tail helps maintain stability and control.'
        textfile=work/'narration.txt'; textfile.write_text(narration,encoding='utf-8')
        wav=work/'narration.wav'; model=os.environ.get('FRAMEFORGE_PIPER_MODEL')
        if not model or not Path(model).is_file(): raise RuntimeError('Set FRAMEFORGE_PIPER_MODEL to a downloaded Piper voice .onnx model before production.')
        p=subprocess.run([piper,'--model',model,'--output_file',str(wav)],input=narration,text=True,capture_output=True,timeout=600)
        if p.returncode or not wav.exists(): raise RuntimeError('Piper TTS failed: '+p.stderr[-1500:])
        store.checkpoint(jid,'narration','complete',str(wav)); store.update(jid,stage='assembly',progress=85)
        # Blender animation frames are PNGs; FFmpeg assembles and muxes narration.
        silent=work/'visual.mp4'; output=work/(jid+'.mp4')
        p=subprocess.run([ffmpeg,'-y','-framerate','30','-i',str(work/'frame_%04d.png'),'-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart',str(silent)],capture_output=True,text=True,timeout=3600)
        if p.returncode: raise RuntimeError('FFmpeg video encode failed: '+p.stderr[-2000:])
        p=subprocess.run([ffmpeg,'-y','-i',str(silent),'-i',str(wav),'-map','0:v:0','-map','1:a:0','-c:v','copy','-c:a','aac','-shortest','-movflags','+faststart',str(output)],capture_output=True,text=True,timeout=600)
        if p.returncode: raise RuntimeError('FFmpeg audio mux failed: '+p.stderr[-2000:])
        probe=find_tool('ffprobe')
        if probe:
            check=subprocess.run([probe,'-v','error','-show_entries','format=duration','-of','default=nw=1:nk=1',str(output)],capture_output=True,text=True,timeout=30)
            if check.returncode or not check.stdout.strip(): raise RuntimeError('MP4 validation failed: ffprobe did not read duration.')
        elif output.stat().st_size<100_000: raise RuntimeError('MP4 validation failed: output is unexpectedly small.')
        store.checkpoint(jid,'assembly','complete',str(output)); store.update(jid,status='completed',stage='completed',progress=100,output_path=str(output))
    except Exception as exc:
        store.checkpoint(jid,job.get('stage','pipeline'),'failed',str(exc)); store.update(jid,status='failed',stage='failed',error=str(exc))
