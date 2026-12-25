# Pictures of the parts: the mount with the motor and the weight as they sit under the board,
# and each part as it lies on the print bed.  blender --background --python render_preview.py
import math
import os

import bpy
from mathutils import Vector

OUT = os.path.dirname(os.path.abspath(__file__))
AXIS_Z, MOTOR_LEN, GAP_FACE = 20.0, 25.0, 2.0


def clear():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()


def load(name, colour):
    bpy.ops.wm.stl_import(filepath=os.path.join(OUT, name))
    o = bpy.context.selected_objects[0]
    m = bpy.data.materials.new(name)
    m.diffuse_color = colour
    o.data.materials.append(m)
    return o


def solid(colour, alpha=1.0):
    m = bpy.data.materials.new("m")
    m.diffuse_color = (*colour, alpha)
    return m


def motor_body():
    # The motor: a 20 mm circle cut by two flats 15 mm apart, 25 mm long, and its shaft.
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=10, depth=MOTOR_LEN, location=(0, 0, AXIS_Z))
    body = bpy.context.active_object
    body.rotation_euler = (0, math.radians(90), 0)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, AXIS_Z))
    flats = bpy.context.active_object
    flats.scale = (40, 40, 15)
    mod = body.modifiers.new("i", "BOOLEAN")
    mod.operation, mod.object = "INTERSECT", flats
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.data.objects.remove(flats)
    body.data.materials.append(solid((0.75, 0.76, 0.78)))
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=1, depth=9, location=(MOTOR_LEN / 2 + 4.5, 0, AXIS_Z))
    shaft = bpy.context.active_object
    shaft.rotation_euler = (0, math.radians(90), 0)
    shaft.data.materials.append(solid((0.5, 0.5, 0.5)))


def board():
    bpy.ops.mesh.primitive_cube_add(size=1, location=(10, 0, -10))
    b = bpy.context.active_object
    b.scale = (110, 90, 20)
    b.data.materials.append(solid((0.80, 0.62, 0.40), 0.35))


def camera(target, direction, scale):
    d = Vector(direction).normalized()
    bpy.ops.object.camera_add(location=Vector(target) + d * 300)
    cam = bpy.context.active_object
    cam.rotation_euler = (-d).to_track_quat("-Z", "Z").to_euler()
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = scale
    cam.data.clip_start, cam.data.clip_end = 1, 2000
    bpy.context.scene.camera = cam


def render(name):
    s = bpy.context.scene
    s.render.engine = "BLENDER_WORKBENCH"
    s.display.shading.light = "STUDIO"
    s.display.shading.color_type = "MATERIAL"
    s.display.shading.show_cavity = True
    s.display.shading.show_object_outline = True
    s.render.resolution_x, s.render.resolution_y = 1200, 900
    s.render.film_transparent = False
    s.world = s.world or bpy.data.worlds.new("w")
    s.render.filepath = os.path.join(OUT, name)
    bpy.ops.render.render(write_still=True)
    print("wrote", s.render.filepath)


# 1. Under the board, seen from below and from the side of the weight.
clear()
load("motor_mount.stl", (0.24, 0.45, 0.85, 1))
w = load("eccentric_weight.stl", (0.92, 0.45, 0.20, 1))
w.rotation_euler = (0, math.radians(90), 0)
w.location = (MOTOR_LEN / 2 + GAP_FACE, 0, AXIS_Z)
motor_body()
board()
for o in bpy.data.objects:  # z grows away from the board: turn the scene so the board is on top
    if o.type == "MESH":
        o.rotation_euler[0] += math.pi
        o.location = (o.location.x, -o.location.y, -o.location.z)
camera((8, 0, -20), (1.0, -1.3, -0.9), 115)
render("preview_under_board.png")
camera((8, 0, -20), (0.0, -1.0, 0.0), 110)
render("preview_side.png")
camera((8, 0, -20), (0.0, 0.0, -1.0), 110)
render("preview_from_below.png")

# 2. The parts on the print bed.
clear()
m = load("motor_mount.stl", (0.24, 0.45, 0.85, 1))
w = load("eccentric_weight.stl", (0.92, 0.45, 0.20, 1))
w.location = (0, -60, 0)
camera((5, -25, 10), (0.9, -1.0, 1.1), 125)
render("preview_print_bed.png")
