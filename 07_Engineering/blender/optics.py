"""EV Live camera. The wire convention is Three.js Y-up, local -Z looking forward."""
import math

import bpy
from mathutils import Matrix, Quaternion, Vector

_to_blender = Quaternion((1, 0, 0), math.pi / 2)
_to_web = _to_blender.inverted()
_session = None
_last_camera = None
_last_view = None
_distance = None


def _camera():
    scene = bpy.context.scene
    cam = scene.camera
    if not cam or cam.data.type not in {'PERSP', 'ORTHO'}:
        raise ValueError('镜头联动需要活动的透视或正交摄影机')
    return cam


def _gate():
    render = bpy.context.scene.render
    return render.resolution_x * render.pixel_aspect_x / (render.resolution_y * render.pixel_aspect_y)


def _sensor(data, aspect):
    horizontal = data.sensor_fit == 'HORIZONTAL' or (data.sensor_fit == 'AUTO' and aspect >= 1)
    return (data.sensor_height if data.sensor_fit == 'VERTICAL' else data.sensor_width,
            aspect if horizontal else 1.0)


def _pose(eye, rotation, distance, ortho, angle, height, aspect, shift):
    q = _to_web @ rotation
    return dict(eye=list(_to_web @ eye), q=[q.x, q.y, q.z, q.w], distance=distance,
                ortho=ortho, fov=math.degrees(angle), height=height, aspect=aspect, shift=shift)


def _scene_pose(cam):
    data = cam.data
    aspect = _gate()
    sensor, fit = _sensor(data, aspect)
    angle = 2 * math.atan(sensor / (2 * fit * data.lens))
    shift = [data.shift_x * fit / aspect, -data.shift_y * fit]
    rv = _session[0].region_3d
    distance = rv.view_distance if rv.view_perspective == 'CAMERA' else _distance
    return _pose(cam.matrix_world.translation, cam.matrix_world.to_quaternion(), distance,
                 data.type == 'ORTHO', angle, data.ortho_scale / fit, aspect, shift)


def _view_pose(space, region):
    rv = space.region_3d
    distance = rv.view_distance
    if distance <= 0:
        raise ValueError('请在 Blender 视口设置正的观察距离后再联动')
    eye = rv.view_location + rv.view_rotation @ Vector((0, 0, distance))
    aspect = region.width / region.height
    # Blender's free view uses twice the 36 mm gate across its larger dimension.
    tangent = 36 / (space.lens * max(aspect, 1))
    return _pose(eye, rv.view_rotation, distance, rv.view_perspective == 'ORTHO',
                 2 * math.atan(tangent), 2 * distance * tangent, aspect, [0., 0.])


def _write(cam, packet):
    global _distance
    values = [*packet['eye'], *packet['q'], *packet['shift'], packet['distance'],
              packet['fov'], packet['height'], packet['aspect']]
    if not all(type(v) in (int, float) and math.isfinite(v) for v in values):
        raise ValueError('镜头参数含非数值或无穷值')
    if not (type(packet['ortho']) is bool and 0 < packet['fov'] < 180 and
            packet['height'] > 0 and packet['aspect'] > 0 and packet['distance'] > 0):
        raise ValueError('镜头画幅、投影、视角或距离无效')
    x, y, z, w = packet['q']
    q = Quaternion((w, x, y, z))
    if q.magnitude == 0 or len(packet['eye']) != 3:
        raise ValueError('镜头位置或旋转无效')
    rotation = _to_blender @ q.normalized()
    eye = _to_blender @ Vector(packet['eye'])
    data = cam.data
    aspect = _gate()
    sensor, fit = _sensor(data, aspect)
    lens = sensor / (2 * fit * math.tan(math.radians(packet['fov']) / 2))
    dx, dy = packet['shift']
    if not packet['ortho'] and lens < data.bl_rna.properties['lens'].hard_min:
        raise ValueError('当前视角超过 Blender 透视摄影机的焦距范围')
    cam.matrix_world = Matrix.LocRotScale(eye, rotation, cam.matrix_world.to_scale())
    data.type = 'ORTHO' if packet['ortho'] else 'PERSP'
    if packet['ortho']:
        data.ortho_scale = packet['height'] * fit
    else:
        data.lens = lens
    data.shift_x, data.shift_y = dx * aspect / fit, -dy / fit
    _distance = packet['distance']
    bpy.context.view_layer.update()


def _frame_view(cam):
    space, region, *_ = _session
    rv = space.region_3d
    if space.camera != cam:
        space.camera = cam
    if rv.view_perspective != 'CAMERA':
        rv.view_perspective = 'CAMERA'
    space.lock_camera = True
    # Set rotation and pivot as well so exiting camera view or dragging the
    # locked camera continues from the same pose instead of an old pivot.
    rot = cam.matrix_world.to_quaternion()
    rv.view_rotation = rot
    rv.view_location = cam.matrix_world.translation - rot @ Vector((0, 0, _distance))
    rv.view_distance = _distance
    region.tag_redraw()


def start():
    global _session, _distance, _last_camera, _last_view
    if _session:
        return
    cam = _camera()
    areas = [a for a in bpy.context.screen.areas if a.type == 'VIEW_3D']
    if not areas:
        raise ValueError('请打开 Blender 的三维视口')
    area = max(areas, key=lambda a: a.width * a.height)
    space = area.spaces.active
    region = next(r for r in area.regions if r.type == 'WINDOW')
    rv = space.region_3d
    _session = (space, region, space.lock_camera, rv.view_camera_zoom, tuple(rv.view_camera_offset),
                cam.data, cam.data.clip_start)
    cam.data.clip_start = .015
    _distance = rv.view_distance
    # Fit the camera gate inside the viewport with a narrow border.
    aspect = _gate()
    _, fit = _sensor(cam.data, aspect)
    fraction = min(region.width / aspect, region.height) * fit / max(region.width, region.height)
    rv.view_camera_zoom = 50 * (2 * math.sqrt(.95 * fraction) - math.sqrt(2))
    rv.view_camera_offset = (0, 0)
    _last_camera = _scene_pose(cam)
    _last_view = None


def stop():
    global _session
    if _session:
        space, _, lock, zoom, offset, data, near = _session
        _session = None
        data.clip_start = near
        space.lock_camera = lock
        space.region_3d.view_camera_zoom = zoom
        space.region_3d.view_camera_offset = offset


def apply(data):
    """Consume the browser pose and mark the *evaluated* camera as acknowledged."""
    global _last_camera, _last_view
    cam = _camera()
    _write(cam, data)
    _frame_view(cam)
    _last_camera = _scene_pose(cam)
    _last_view = None


def read():
    """Report camera edits or free viewport navigation, never echo a browser write."""
    global _last_camera, _last_view, _distance
    if not _session:
        return None
    cam = _camera()
    pose = _scene_pose(cam)
    space, region, *_ = _session
    if pose != _last_camera:
        _distance = pose['distance']
        _last_camera = pose
        _last_view = None
        _frame_view(cam)
        return pose
    if space.region_3d.view_perspective == 'CAMERA':
        _last_view = None
        return None
    view = _view_pose(space, region)
    if view == _last_view:
        return None
    _write(cam, view)
    _last_view = view
    _last_camera = _scene_pose(cam)
    return view
