"""Renders the icon in 3D, with cut silver stars and a glossy cursor, with Cycles on the GPU:

- icon-display.png: the tile alone on transparency, 2048px.
- icon-avatar.png: for social media avatars, 1024px. The tile's surface fills the square
  and the stars and cursor are shrunk to fit inside the circle that sites crop it to.

    /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
        --python icons/render-display-icon.py [-- display|avatar]

Name one after `--` to render only that. The tile, stars and cursor are read from icon.svg
(see the comment at its top), so moving or resizing them there carries over. The 3D shapes,
materials, colours and lights are this script's own.

1 Blender unit = 100 tile units, seen from straight above by an orthographic camera.
"""

import math
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt

HERE = Path(__file__).resolve().parent
SIZE = 2048
AVATAR_SIZE = 1024
# How large the stars and cursor are in the avatar, against the tile filling the square.
AVATAR_SCALE = 0.8


# --- Reading icon.svg -------------------------------------------------------------


def read_icon():
    elements = {e.get("id"): e for e in ET.parse(HERE / "icon.svg").iter() if e.get("id")}
    star = parse_path(elements["star"].get("d"))
    stars = []
    for use in elements["stars"]:
        (x, y), (sx, sy) = (numbers(re.search(rf"{f}\(([^)]*)\)", use.get("transform")).group(1)) for f in ("translate", "scale"))
        stars.append(((x, y), [(seg[0], *[(x + px * sx, y + py * sy) for px, py in seg[1:]]) for seg in star]))
    cursor = elements["cursor"]
    rect = [float(cursor.get(k)) for k in ("x", "y", "width", "height", "rx")]
    return flatten(parse_path(elements["tile"].get("d"))), stars, capsule(*rect)


def numbers(text):
    return [float(n) for n in re.findall(r"-?\d*\.?\d+(?:e-?\d+)?", text)]


def parse_path(d):
    """Absolute M, L, C and Z only: a list of (command, point, ...)."""
    path = []
    for command, args in re.findall(r"([MLCZ])([^MLCZ]*)", d):
        values = numbers(args)
        path.append((command, *zip(values[::2], values[1::2])))
    return path


def flatten(path, spacing=2.0):
    """Points round a closed path, roughly `spacing` tile units apart."""
    points, current = [], None
    for command, *pts in path:
        if command in "ML":
            current = pts[0]
            points.append(current)
        elif command == "C":
            c1, c2, end = pts
            polygon = np.linalg.norm(np.diff([current, c1, c2, end], axis=0), axis=1).sum()
            steps = max(8, int(polygon / spacing))
            for t in np.linspace(0, 1, steps + 1)[1:]:
                u = 1 - t
                points.append(tuple(u**3 * current[k] + 3 * u * u * t * c1[k] + 3 * u * t * t * c2[k] + t**3 * end[k] for k in range(2)))
            current = end
    points = np.array(points)
    keep = np.linalg.norm(np.diff(points, axis=0, append=points[:1]), axis=1) > 0.2
    return points[keep]


def capsule(x, y, w, h, r):
    """The outline of a rounded rectangle, clockwise from the top left."""
    r = min(r, w / 2, h / 2)
    corners = [(x + w - r, y + r, -90), (x + w - r, y + h - r, 0), (x + r, y + h - r, 90), (x + r, y + r, 180)]
    points = []
    for cx, cy, start in corners:
        for a in np.radians(np.linspace(start, start + 90, 33)):
            points.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return np.array(points)


# --- Meshes ----------------------------------------------------------------------


def world(x, y, z=0.0):
    return ((x - 512) / 100, (512 - y) / 100, z / 100)


def distance_to(points, outline):
    a = outline
    b = np.roll(outline, -1, axis=0)
    ab = b - a
    length = np.maximum((ab**2).sum(1), 1e-9)
    out = np.empty(len(points))
    for start in range(0, len(points), 2000):
        p = points[start : start + 2000, None, :]
        t = np.clip(((p - a) * ab).sum(2) / length, 0, 1)
        out[start : start + 2000] = np.sqrt((((a + t[..., None] * ab) - p) ** 2).sum(2)).min(1)
    return out


def inside(points, outline):
    x, y = points[:, 0:1], points[:, 1:2]
    x1, y1 = outline[:, 0], outline[:, 1]
    x2, y2 = np.roll(x1, -1), np.roll(y1, -1)
    crosses = (y1 > y) != (y2 > y)
    at = (x2 - x1) * (y - y1) / np.where(y2 == y1, 1e-9, y2 - y1) + x1
    return (crosses & (x < at)).sum(1) % 2 == 1


def resample(outline, step):
    """Evenly spaced points round a closed outline; uneven ones shade as ragged edges."""
    closed = np.vstack([outline, outline[:1]])
    along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(closed, axis=0), axis=1))])
    at = np.linspace(0, along[-1], max(int(along[-1] / step), 32), endpoint=False)
    return np.stack([np.interp(at, along, closed[:, k]) for k in range(2)], 1)


def finish_mesh(name, vertices, faces, material, smooth_angle=50):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.validate()
    mesh.shade_smooth()
    mesh.set_sharp_from_angle(angle=math.radians(smooth_angle))
    mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def stitched(name, rings, heights, material, z0, apex=None, smooth_angle=50):
    """A closed solid from matching rings of points, listed from the edge inwards.

    The topology is regular, so highlights run cleanly. Without an apex the
    innermost ring is capped flat.
    """
    n = len(rings[0])
    vertices = [world(x, y, z0) for x, y in rings[0]]
    for ring, height in zip(rings, heights):
        vertices += [world(x, y, z0 + height) for x, y in ring]
    faces = [tuple(range(n))]
    for k in range(len(rings)):
        a, b = k * n, (k + 1) * n
        faces += [(a + i, b + i, b + (i + 1) % n, a + (i + 1) % n) for i in range(n)]
    last = len(rings) * n
    if apex is None:
        faces.append(tuple(range(last + n - 1, last - 1, -1)))
    else:
        tip = len(vertices)
        vertices.append(world(apex[0], apex[1], z0 + apex[2]))
        faces += [(last + i, tip, last + (i + 1) % n) for i in range(n)]
    return finish_mesh(name, vertices, faces, material, smooth_angle)


def bevelled(name, outline, material, z0, wall, radius, rise):
    """A convex slab whose top rounds over from the edge: the tile."""
    outline = resample(outline, 2.0)
    tangent = np.roll(outline, -3, axis=0) - np.roll(outline, 3, axis=0)
    tangent /= np.linalg.norm(tangent, axis=1, keepdims=True)
    normal = np.stack([-tangent[:, 1], tangent[:, 0]], 1)
    if ((outline.mean(0) - outline) * normal).sum() < 0:
        normal = -normal
    steps = [math.radians(a) for a in range(0, 91, 5)]
    rings = [outline + normal * radius * (1 - math.cos(a)) for a in steps]
    heights = [wall + rise * math.sin(a) for a in steps]
    return stitched(name, rings, heights, material, z0)


def faceted(name, outline, centre, material, z0, wall, rise):
    """A cut star: ridges run from the raised centre to each point."""
    return stitched(name, [outline], [wall], material, z0, apex=(*centre, wall + rise), smooth_angle=12)


def pillow(name, outline, material, z0, wall, radius, rise, spacing=4.0):
    """A closed solid with vertical sides and a top that rounds over from the edge: the cursor."""
    outline = resample(outline, 1.6)
    lo, hi = outline.min(0), outline.max(0)
    gx, gy = np.meshgrid(np.arange(lo[0], hi[0], spacing), np.arange(lo[1], hi[1], spacing))
    grid = np.stack([gx.ravel(), gy.ravel()], 1)
    grid = grid[inside(grid, outline)]
    grid = grid[distance_to(grid, outline) > spacing * 0.8]

    # Extra rings close to the edge, where the profile curves fastest.
    tangent = np.roll(outline, -1, axis=0) - np.roll(outline, 1, axis=0)
    tangent /= np.maximum(np.linalg.norm(tangent, axis=1, keepdims=True), 1e-9)
    normal = np.stack([-tangent[:, 1], tangent[:, 0]], 1)
    if not inside(outline[::7] + normal[::7] * 0.5, outline).mean() > 0.5:
        normal = -normal
    rings = []
    for depth in (0.35, 1.1, 2.4, 4.2, 6.8, 10.0, 14.5, 20.0):
        ring = outline + normal * depth
        ring = ring[inside(ring, outline)]
        ring = ring[distance_to(ring, outline) > depth * 0.9]
        rings.append(ring)
    interior = np.concatenate([grid] + rings)
    interior = interior[np.unique(np.round(interior / 0.6), axis=0, return_index=True)[1]]

    n = len(outline)
    points = [Vector((float(p[0]), float(p[1]))) for p in np.concatenate([outline, interior])]
    edges = [(i, (i + 1) % n) for i in range(n)]
    verts2d, _, triangles, _, _, _ = delaunay_2d_cdt(points, edges, [list(range(n))], 1, 1e-5)
    verts2d = np.array([(v.x, v.y) for v in verts2d])

    t = np.clip(distance_to(verts2d, outline) / radius, 0, 1)
    top = wall + rise * np.sqrt(1 - (1 - t) ** 2)

    count = len(verts2d)
    vertices = [world(x, y, z0 + h) for (x, y), h in zip(verts2d, top)]
    vertices += [world(x, y, z0) for x, y in verts2d]
    faces, boundary = [], {}
    for a, b, c in triangles:
        # Image space is y-down, so flip the winding to face the camera.
        pa, pb, pc = verts2d[a], verts2d[b], verts2d[c]
        if (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]) > 0:
            b, c = c, b
        faces.append((a, b, c))
        faces.append((a + count, c + count, b + count))
        for e in ((a, b), (b, c), (c, a)):
            boundary[e] = boundary.get(e, 0) + 1
            boundary[e[::-1]] = boundary.get(e[::-1], 0) - 1
    for (a, b), used in boundary.items():
        if used == 1:
            faces.append((b, a, a + count, b + count))
    return finish_mesh(name, vertices, faces, material)


# --- Materials, lights and the scene ---------------------------------------------


def linear(hex_):
    def channel(v):
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4

    return tuple(channel(int(hex_[i : i + 2], 16) / 255) for i in (1, 3, 5)) + (1.0,)


def material(name, colour, roughness=0.4, metallic=0.0, coat=0.0, emission=None, strength=0.0):
    m = bpy.data.materials.new(name)
    bsdf = m.node_tree.nodes["Principled BSDF"]
    values = {"Base Color": linear(colour), "Roughness": roughness, "Metallic": metallic, "Coat Weight": coat, "Coat Roughness": 0.08}
    if emission:
        values["Emission Color"] = linear(emission)
        values["Emission Strength"] = strength
    for key, value in values.items():
        bsdf.inputs[key].default_value = value
    return m


def ramp(m, bottom, top, low, high, sockets=("Base Color",)):
    """Colour a material from bottom to top between two heights on the tile (y-down units)."""
    nodes, links = m.node_tree.nodes, m.node_tree.links
    geo = nodes.new("ShaderNodeNewGeometry")
    split = nodes.new("ShaderNodeSeparateXYZ")
    remap = nodes.new("ShaderNodeMapRange")
    colours = nodes.new("ShaderNodeValToRGB")
    links.new(geo.outputs["Position"], split.inputs[0])
    links.new(split.outputs["Y"], remap.inputs["Value"])
    remap.inputs["From Min"].default_value = (512 - low) / 100
    remap.inputs["From Max"].default_value = (512 - high) / 100
    colours.color_ramp.elements[0].color = linear(bottom)
    colours.color_ramp.elements[1].color = linear(top)
    links.new(remap.outputs["Result"], colours.inputs["Fac"])
    for socket in sockets:
        links.new(colours.outputs["Color"], nodes["Principled BSDF"].inputs[socket])
    return m


def area(position, power, size, colour="#ffffff"):
    light = bpy.data.lights.new("area", "AREA")
    light.energy = power
    light.size = size
    light.color = linear(colour)[:3]
    obj = bpy.data.objects.new("area", light)
    obj.location = position
    obj.rotation_euler = (-Vector(position)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(obj)


def setup():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for device in prefs.devices:
        device.use = True
    scene.cycles.device = "GPU"
    scene.cycles.samples = 160
    scene.cycles.use_denoising = True
    # Standard keeps the brand colours; AgX would grey them.
    scene.view_settings.view_transform = "Standard"

    camera = bpy.data.cameras.new("camera")
    camera.type = "ORTHO"
    obj = bpy.data.objects.new("camera", camera)
    obj.location = (0, 0, 30)
    bpy.context.collection.objects.link(obj)
    scene.camera = obj

    # The sky the glossy surfaces reflect. The camera doesn't see it.
    scene.world = bpy.data.worlds.new("world")
    background = scene.world.node_tree.nodes["Background"]
    background.inputs["Color"].default_value = linear("#93a8d6")
    background.inputs["Strength"].default_value = 0.5


def navy(bottom, top):
    """The tile's material, shading from `bottom` to `top` (y-down units)."""
    return ramp(material("tile", "#14244d", roughness=0.5), "#040c2b", "#243672", bottom, top)


def render(filename, size, scale, transparent):
    """Render the scene to `filename`, with the tile at `scale` against the frame."""
    scene = bpy.context.scene
    scene.render.resolution_x = scene.render.resolution_y = size
    scene.render.film_transparent = transparent
    scene.render.image_settings.color_mode = "RGBA" if transparent else "RGB"
    scene.camera.data.ortho_scale = 10.24 / scale
    scene.render.filepath = str(HERE / filename)
    bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    tile, stars, cursor = read_icon()
    wanted = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else ["display", "avatar"]
    setup()

    silver = material("silver", "#f4f7ff", roughness=0.24, metallic=0.5, coat=0.6, emission="#dbe5ff", strength=0.18)
    for i, (centre, path) in enumerate(stars):
        faceted(f"star{i}", flatten(path, 1.5), centre, silver, z0=4, wall=8, rise=52)

    blue = material("glass", "#19a8ff", roughness=0.06, coat=1.0, emission="#0a8cff", strength=0.38)
    ramp(blue, "#0062ee", "#18c8ff", 860, 180, ("Base Color", "Emission Color"))
    width = cursor[:, 0].max() - cursor[:, 0].min()
    pillow("cursor", cursor, blue, z0=8, wall=22, radius=width / 2, rise=30)

    area((-6, 5, 5), 700, 2.5)
    area((6, -5, 4), 200, 3.0, "#7fa4ff")
    area((3, 7, 8), 120, 6.0)

    if "display" in wanted:
        slab = bevelled("tile", tile, navy(1024, 0), z0=-80, wall=56, radius=30, rise=24)
        render("icon-display.png", SIZE, 1, transparent=True)
        bpy.data.objects.remove(slab)

    if "avatar" in wanted:
        # A flat square at the height of the tile's top, filling the frame.
        half = 512 / AVATAR_SCALE
        lo, hi = 512 - half - 10, 512 + half + 10
        corners = [world(x, y) for x, y in ((lo, lo), (lo, hi), (hi, hi), (hi, lo))]
        finish_mesh("tile", corners, [(0, 1, 2, 3)], navy(512 + half, 512 - half))
        render("icon-avatar.png", AVATAR_SIZE, AVATAR_SCALE, transparent=False)
