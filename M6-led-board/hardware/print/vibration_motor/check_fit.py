# Checks the printed parts against the motor and the board, on the STL files themselves:
# the volume where two solids overlap must be zero.  blender --background --python check_fit.py
import math
import os

import bmesh
import bpy

OUT = os.path.dirname(os.path.abspath(__file__))
AXIS_Z, MOTOR_LEN, GAP_FACE, ECC_T = 20.0, 25.0, 2.0, 7.0
X_FACE = MOTOR_LEN / 2


def clear():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()


def load(name):
    bpy.ops.wm.stl_import(filepath=os.path.join(OUT, name))
    return bpy.context.selected_objects[0]


def volume(o):
    bm = bmesh.new()
    bm.from_object(o, bpy.context.evaluated_depsgraph_get())
    v = abs(bm.calc_volume())
    bm.free()
    return v


def overlap(a, b):
    """Volume (mm3) where a and b overlap; both stay as they are."""
    bpy.ops.object.select_all(action="DESELECT")
    a.select_set(True)
    bpy.context.view_layer.objects.active = a
    bpy.ops.object.duplicate()
    c = bpy.context.active_object
    m = c.modifiers.new("x", "BOOLEAN")
    m.operation, m.object, m.solver = "INTERSECT", b, "EXACT"
    bpy.ops.object.modifier_apply(modifier=m.name)
    v = volume(c)
    bpy.data.objects.remove(c, do_unlink=True)
    return v


def motor(round_d, flat_d, boss_len):
    """The motor body (a circle cut by two flats), its bearing boss and its shaft."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=round_d / 2, depth=MOTOR_LEN, location=(0, 0, AXIS_Z))
    body = bpy.context.active_object
    body.rotation_euler = (0, math.radians(90), 0)
    bpy.ops.object.transform_apply(rotation=True)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, AXIS_Z))
    flats = bpy.context.active_object
    flats.scale = (60, 60, flat_d)
    bpy.ops.object.transform_apply(scale=True)
    m = body.modifiers.new("i", "BOOLEAN")
    m.operation, m.object, m.solver = "INTERSECT", flats, "EXACT"
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.data.objects.remove(flats)
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=6.2 / 2, depth=boss_len, location=(X_FACE + boss_len / 2, 0, AXIS_Z))
    boss = bpy.context.active_object
    boss.rotation_euler = (0, math.radians(90), 0)
    bpy.ops.object.transform_apply(rotation=True)
    return body, boss


def swept(radius, x0, x1):
    """The space a part takes while it turns around the shaft."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=radius, depth=x1 - x0, location=((x0 + x1) / 2, 0, AXIS_Z))
    o = bpy.context.active_object
    o.rotation_euler = (0, math.radians(90), 0)
    bpy.ops.object.transform_apply(rotation=True)
    return o


def board():
    bpy.ops.mesh.primitive_cube_add(size=1, location=(10, 0, -10))
    o = bpy.context.active_object
    o.scale = (200, 200, 20)
    bpy.ops.object.transform_apply(scale=True)
    return o


clear()
mount = load("motor_mount.stl")
results = []

for label, rd, fd in [("motor nominal 20.0 x 15.0", 20.0, 15.0), ("motor largest 20.4 x 15.3", 20.4, 15.3)]:
    body, boss = motor(rd, fd, 2.0)
    results.append((f"{label} in the tunnel", overlap(mount, body)))
    bpy.data.objects.remove(body)
    bpy.data.objects.remove(boss)

w0 = X_FACE + GAP_FACE
weight_space = swept(15.0, w0, w0 + ECC_T)           # the turning weight
head_space = swept(13.4, w0 + ECC_T, w0 + ECC_T + 4.0)   # M5 head on the outer face
results.append(("turning weight and the mount", overlap(mount, weight_space)))
results.append(("turning M5 head and the mount", overlap(mount, head_space)))
# Putting it together: the motor goes in from the back, the weight onto the shaft from the
# open front end. Both paths must be free.
slide = swept(15.0, w0, 90.0)
results.append(("weight pushed onto the shaft from the front", overlap(mount, slide)))
bpy.data.objects.remove(slide)
b = board()
results.append(("turning weight and the board", overlap(b, weight_space)))
results.append(("mount and the board (must touch only)", overlap(b, mount)))
bpy.data.objects.remove(b)

# The weight itself on the shaft: the boss (up to 3.2 mm long) must not reach it.
w = load("eccentric_weight.stl")
w.rotation_euler = (0, math.radians(90), 0)
w.location = (w0, 0, AXIS_Z)
bpy.context.view_layer.update()
bpy.ops.object.select_all(action="DESELECT")
w.select_set(True)
bpy.context.view_layer.objects.active = w
bpy.ops.object.transform_apply(location=True, rotation=True)
for boss_len in (2.0, 3.2):
    body, boss = motor(20.4, 15.3, boss_len)
    results.append((f"weight and the motor, boss {boss_len} mm", overlap(w, boss) + overlap(w, body)))
    bpy.data.objects.remove(body)
    bpy.data.objects.remove(boss)
results.append(("weight and the mount, standing still", overlap(w, mount)))

# Sizes measured on the parts.
def span(o, axis, lo, hi):
    vs = [v.co for v in o.data.vertices if lo <= v.co.x <= hi]
    return min(getattr(v, axis) for v in vs), max(getattr(v, axis) for v in vs)


print("\nFIT CHECK (overlap in mm3, 0 is good)")
for name, v in results:
    print(f"  {'OK ' if v < 0.5 else 'BAD'} {v:8.2f}  {name}")
