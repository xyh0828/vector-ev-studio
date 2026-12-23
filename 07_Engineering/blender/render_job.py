"""Render a frozen live project in a separate Blender process.

blender -b snapshot.blend --python-exit-code 1 -P render_job.py -- still|movie output
"""
import math
import os
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[1]
FPS = 24
FRAMES = 4 * FPS


def frame_subject(scene, count):
    """Fit all visible part bounds, including new, unparented vehicle parts."""
    deps = bpy.context.evaluated_depsgraph_get()
    points = []
    for ob in scene.objects:
        if ob.hide_render or ob.name == 'Studio Floor' or ob.type not in {'MESH', 'CURVE', 'FONT', 'SURFACE'}:
            continue
        geo = ob.evaluated_get(deps)
        points.extend(geo.matrix_world @ Vector(p) for p in geo.bound_box)
    if not points:
        raise ValueError('No visible parts in Blender snapshot')
    low = Vector(min(p[i] for p in points) for i in range(3))
    high = Vector(max(p[i] for p in points) for i in range(3))
    center = (low + high) * .5
    points = [p - center for p in points]
    camera = bpy.data.objects.new('EV Orbit', bpy.data.cameras.new('EV Orbit'))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.lens = 56
    camera.data.sensor_width = 36
    camera.data.clip_start = .01
    horizontal = camera.data.sensor_width / (2 * camera.data.lens) * .88
    vertical = horizontal * 9 / 16
    poses = []
    distances = []
    for i in range(count):
        t = i / (count - 1) if count > 1 else 0
        progress = .35 * t + .65 * t * t * (3 - 2 * t)
        az = math.radians(25 + 130 * progress if count > 1 else 44)
        tilt = math.radians(18 - 6 * progress)
        direction = Vector((math.cos(az) * math.cos(tilt),
                            math.sin(az) * math.cos(tilt), math.sin(tilt)))
        rotation = (-direction).to_track_quat('-Z', 'Y')
        side = rotation @ Vector((1, 0, 0))
        up = rotation @ Vector((0, 1, 0))
        distance = max(p.dot(direction) + max(abs(p.dot(side)) / horizontal,
                                             abs(p.dot(up)) / vertical) for p in points)
        poses.append((direction, rotation))
        distances.append(distance)
    # A single radius prevents focal pumping while keeping 6% margin on each side.
    radius = max(distances)
    for i, (direction, rotation) in enumerate(poses):
        camera.location = center + direction * radius
        camera.rotation_euler = rotation.to_euler('XYZ', camera.rotation_euler)
        if count > 1:
            camera.keyframe_insert('location', frame=i + 1)
            camera.keyframe_insert('rotation_euler', frame=i + 1)
    bpy.context.view_layer.update()


def encode(source, target):
    """Make the native Blender H.264 output seekable in the local browser."""
    subprocess.run([os.environ['EV_FFMPEG'], '-hide_banner', '-v', 'error', '-nostdin', '-n',
                    '-i', str(source), '-c:v', 'copy', '-an', '-movflags', '+faststart', str(target)],
                   check=True, creationflags=subprocess.CREATE_NO_WINDOW)


def render(mode, output):
    if not bpy.app.background:
        raise RuntimeError('Use a background Blender process for export')
    movie = mode == 'movie'
    if mode not in {'still', 'movie', 'camera'} or output.suffix.lower() != ('.mp4' if movie else '.png'):
        raise ValueError('Expected still with a .png file, or movie with a .mp4 file')
    if output.exists():
        raise FileExistsError(output)
    if movie and not Path(os.environ['EV_FFMPEG']).is_file():
        raise FileNotFoundError(os.environ['EV_FFMPEG'])
    scene = bpy.context.scene
    device_type = os.environ['EV_RENDER_DEVICE']
    if device_type not in ('CPU','OPTIX'):
        raise ValueError('render_device must be CPU or OPTIX')
    if device_type == 'OPTIX':
        gpu = bpy.context.preferences.addons['cycles'].preferences
        gpu.compute_device_type = 'OPTIX'
        gpu.refresh_devices()
        for device in gpu.devices:
            device.use = device.type == 'OPTIX'
        if not any(device.use for device in gpu.devices):
            raise RuntimeError('No Cycles OptiX device available')
    count = FRAMES if movie else 1
    print('EV_PROGRESS', 0, count, flush=True)
    settings = scene.render
    settings.engine = 'CYCLES'
    scene.cycles.device = 'GPU' if device_type == 'OPTIX' else 'CPU'
    scene.cycles.samples = 4 if movie else 36
    scene.cycles.max_bounces = 3 if movie else 5
    scene.cycles.diffuse_bounces = 1 if movie else 2
    scene.cycles.glossy_bounces = 2 if movie else 3
    scene.cycles.use_denoising = True
    scene.cycles.denoising_use_gpu = device_type == 'OPTIX'
    scene.cycles.denoiser = 'OPTIX' if movie and device_type == 'OPTIX' else 'OPENIMAGEDENOISE'
    if movie:
        scene.cycles.use_auto_tile = False
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_animated_seed = False
    settings.resolution_x, settings.resolution_y = 3840, 2160
    settings.resolution_percentage = 100
    settings.pixel_aspect_x = settings.pixel_aspect_y = 1
    settings.use_file_extension = False
    settings.use_border = False
    settings.use_persistent_data = movie
    settings.image_settings.media_type = 'VIDEO' if movie else 'IMAGE'
    settings.image_settings.file_format = 'FFMPEG' if movie else 'PNG'
    if movie:
        scene.frame_start, scene.frame_end, scene.frame_step = 1, count, 1
        settings.fps, settings.fps_base = FPS, 1
        settings.ffmpeg.format = 'MPEG4'
        settings.ffmpeg.codec = 'H264'
        settings.ffmpeg.constant_rate_factor = 'PERC_LOSSLESS'
        settings.ffmpeg.ffmpeg_preset = 'REALTIME'
        settings.ffmpeg.audio_codec = 'NONE'
    else:
        settings.image_settings.color_mode = 'RGB'
        settings.image_settings.compression = 20
    if mode=='camera':
        if scene.camera is None:
            raise ValueError('同步镜头不可用')
    else:
        frame_subject(scene, count)

    def written(active, *args):
        print('EV_PROGRESS', active.frame_current if movie else 1, count, flush=True)

    with TemporaryDirectory(dir=ROOT / 'work', prefix='ev-render-') as cache:
        target = Path(cache) / output.name
        raw = Path(cache) / 'orbit.tmp.mp4' if movie else target
        settings.filepath = str(raw)
        bpy.app.handlers.render_write.append(written)
        try:
            status = bpy.ops.render.render(animation=movie, write_still=not movie)
        finally:
            bpy.app.handlers.render_write.remove(written)
        if status != {'FINISHED'} or raw.stat().st_size == 0:
            raise RuntimeError(f'Cycles render did not complete: {status}')
        if movie:
            encode(raw, target)
        target.rename(output)
    print('EV_EXPORTED', output, flush=True)


if __name__ == '__main__':
    kind, filename = sys.argv[sys.argv.index('--') + 1:]
    render(kind, Path(filename))
