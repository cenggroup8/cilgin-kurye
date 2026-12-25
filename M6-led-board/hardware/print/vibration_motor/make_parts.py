# Deprem motoru: 3-6 V DC motoru (130 tipi) titreşim motoruna çeviren iki parça.
#
#   eccentric_weight.stl   mile takılan dengesiz ağırlık (isteğe bağlı M5 cıvata + somun ile ağırlaşır)
#   motor_mount.stl        motoru oyun tahtasının altına vidalayan yatak ve koruma
#
# Çalıştırma (Blender 4.2 veya yenisi):
#   blender --background --python make_parts.py
# Ölçüler aşağıda; birim mm. Dosyalar bu klasöre yazılır.
#
# Koordinatlar baskı yönünde: z = 0 yatak plakasının tahtaya değen yüzü (baskı tablası),
# z büyüdükçe tahtadan aşağı doğru. Motor ekseni x boyunca, mil +x yönüne bakar.

import math
import os

import bpy

# --- motor (Motorobit 3-6 V, 130 tipi) -------------------------------------------------
MOTOR_LEN = 25.0        # gövde boyu
MOTOR_ROUND = 20.0      # yuvarlak yanlar arası
MOTOR_FLAT = 15.0       # düz yanlar arası
SHAFT_D = 2.0
SHAFT_LEN = 9.0         # gövde yüzünden dışarı
BOSS_LEN = 1.8          # öndeki yatak çıkıntısı (ölçün; 130 motorlarda ~1.5-2)

# --- tahta ------------------------------------------------------------------------------
BOARD_THICK = 20.0      # vidalar en fazla BOARD_THICK - 4 mm tahtaya girer

# --- yatak ------------------------------------------------------------------------------
AXIS_Z = 20.0           # mil ekseninin tahtadan uzaklığı (ağırlık ile tahta arasında 5 mm)
PLATE_T = 4.0
WALL = 2.6              # motor tünelinin et kalınlığı
FIT_ROUND = 0.6         # tünel boşluğu, yuvarlak yanlar (toplam): motor 20,0-20,4 olabilir,
                        # yazıcı deliği ~0,2 dar basar; sıkıştırma yarığı ~0,5 kapatır
FIT_FLAT = 0.4          # tünel boşluğu, düz yanlar (toplam): motor 15,0-15,3 olabilir
SLIT = 1.6              # sıkıştırma yarığı
SCREW_D = 3.6           # ahşap vidası 3.5 x 16 için
SCREW_HEAD_D = 7.4      # havşa
CLAMP_D = 3.3           # M3 sıkıştırma vidası
M3_NUT_AF = 5.7

# --- dengesiz ağırlık -------------------------------------------------------------------
ECC_R = 15.0            # ağırlığın yarıçapı (AXIS_Z - ECC_R = tahta ile boşluk)
ECC_T = 7.0             # kalınlık
HUB_R = 5.0
SHAFT_HOLE = 2.0        # yazıcı ~1,8 basar: mile sıkı geçer; girmezse 2 mm matkapla açın.
                        # Asıl tutan M2 yan vida, gerekirse bir damla yapıştırıcı
BOSS_RECESS_D = 8.0     # ağırlığın motor yüzünde ön çıkıntı için cep (130 motorlarda çıkıntı ~6,2 mm)
BOSS_RECESS_T = 1.2     # cep derinliği: çıkıntı 3,2 mm uzunsa bile ağırlığa değmez
NUT_R = 8.5             # M5 cıvata + somun yeri, milden uzaklık
M5_NUT_AF = 8.2
M5_NUT_T = 4.2
M5_HOLE = 5.4
M2_HOLE = 2.0           # yandan sıkma vidası M2 x 4
M2_NUT_AF = 4.2
M2_NUT_T = 1.9

GAP_FACE = 2.0          # motor yüzü ile ağırlık arasında (yatak çıkıntısının üstünde)
SEGS = 96

OUT = os.path.dirname(os.path.abspath(__file__))


# --- small CAD helpers ------------------------------------------------------------------

def clear():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()


def box(x0, x1, y0, y1, z0, z1):
    bpy.ops.mesh.primitive_cube_add(size=1, location=((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
    o = bpy.context.active_object
    o.scale = (x1 - x0, y1 - y0, z1 - z0)
    bpy.ops.object.transform_apply(scale=True)
    return o


def cyl(r, length, center, axis="z", verts=SEGS, rot=0.0):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=length, location=center)
    o = bpy.context.active_object
    if axis == "x":
        o.rotation_euler = (0, math.radians(90), 0)
    elif axis == "y":
        o.rotation_euler = (math.radians(90), 0, 0)
    o.rotation_euler[2] += rot
    bpy.ops.object.transform_apply(rotation=True)
    return o


def hexagon(af, length, center, axis="z"):
    # A hexagon pocket by its width across flats.
    return cyl(af / math.sqrt(3), length, center, axis, verts=6, rot=math.radians(30) if axis == "z" else 0)


def cone(r1, r2, length, center):
    bpy.ops.mesh.primitive_cone_add(vertices=SEGS, radius1=r1, radius2=r2, depth=length, location=center)
    return bpy.context.active_object


def apply(target, tool, op):
    m = target.modifiers.new(name=op, type="BOOLEAN")
    m.operation = op
    m.object = tool
    m.solver = "EXACT"
    bpy.context.view_layer.objects.active = target
    bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.data.objects.remove(tool, do_unlink=True)
    return target


def union(target, *tools):
    for t in tools:
        apply(target, t, "UNION")
    return target


def cut(target, *tools):
    for t in tools:
        apply(target, t, "DIFFERENCE")
    return target


def export(obj, name):
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)  # the boolean leaves a few twin points
    bm.to_mesh(obj.data)
    bm.free()
    report(obj)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    path = os.path.join(OUT, name)
    bpy.ops.wm.stl_export(filepath=path, export_selected_objects=True, ascii_format=False)
    print("wrote", path)


# --- motor mount ------------------------------------------------------------------------

def motor_mount():
    half_round = (MOTOR_ROUND + FIT_ROUND) / 2
    half_flat = (MOTOR_FLAT + FIT_FLAT) / 2
    x_back, x_face = -MOTOR_LEN / 2, MOTOR_LEN / 2
    bolt_head_x = x_face + GAP_FACE + ECC_T + 4.0          # M5 cıvata başının ucu (baş ~3.5 mm)
    guard_x0, guard_x1 = x_face, bolt_head_x + 1.5 + 2.4   # baş ile uç duvar arasında 1.5 mm
    guard_in = ECC_R + 3.0                                  # ağırlık ile koruma arasında 3 mm
    guard_out = guard_in + 2.4
    far_z = AXIS_Z + half_flat + WALL                       # tünelin tahtadan uzak dış yüzü

    # Plate against the board.
    plate = box(x_back - 11, guard_x1 + 12, -guard_out - 4, guard_out + 4, 0, PLATE_T)

    # Block around the motor, from the plate down.
    block = box(x_back + 0.5, x_face, -(half_round + WALL), half_round + WALL, 0, far_z)
    union(plate, block)

    # Guard: two side walls, open at the end and on the far side. The motor goes into the tunnel
    # from the back, then the weight is pushed onto the shaft from the open end (an end wall
    # would leave only 5.5 mm in front of the shaft, less than the 7 mm weight).
    gz1 = AXIS_Z + ECC_R + 3.0
    union(plate,
          box(guard_x0, guard_x1, guard_in, guard_out, 0, gz1),
          box(guard_x0, guard_x1, -guard_out, -guard_in, 0, gz1))

    # Clamp ears on the far side, across the slit.
    ear_z1 = far_z + 9.0
    union(plate, box(x_back + 4, x_face - 4, -(SLIT / 2 + 6), SLIT / 2 + 6, far_z - 1, ear_z1))

    # Motor tunnel: a circle cut by two flats, as the motor body.
    tunnel = cyl(half_round, MOTOR_LEN + 20, (0, 0, AXIS_Z), axis="x")
    flats = box(-40, 40, -30, 30, AXIS_Z - half_flat, AXIS_Z + half_flat)
    apply(tunnel, flats, "INTERSECT")
    cut(plate, tunnel)

    # Room for the weight: the plate is open above it, so the board is 5 mm away.
    cut(plate, box(guard_x0 - 0.01, guard_x1 + 0.01, -guard_in, guard_in, -1, gz1 + 1))
    cut(plate, cyl(4.5, 6, (x_face + 0.5, 0, AXIS_Z), axis="x"))     # front bearing boss

    # Slit and the M3 clamp screw with a nut pocket.
    cut(plate, box(x_back - 1, x_face + 1, -SLIT / 2, SLIT / 2, AXIS_Z, ear_z1 + 1))
    clamp_z = far_z + 4.5
    for x in (x_back + 8.5, x_face - 8.5):
        cut(plate, cyl(CLAMP_D / 2, 40, (x, 0, clamp_z), axis="y"))
        cut(plate, hexagon(M3_NUT_AF, 3.0, (x, SLIT / 2 + 6 - 1.2, clamp_z), axis="y"))

    # Wood screws: four countersunk holes, heads on the far side of the plate.
    holes = [(x_back - 6, guard_out - 3), (x_back - 6, -(guard_out - 3)),
             (guard_x1 + 7, guard_out - 3), (guard_x1 + 7, -(guard_out - 3))]
    for x, y in holes:
        cut(plate, cyl(SCREW_D / 2, 20, (x, y, PLATE_T / 2)))
        # The cone starts a little inside the hole, so the two never share a surface.
        cut(plate, cone(SCREW_D / 2 - 0.1, SCREW_HEAD_D / 2 + 0.2, 2.3, (x, y, PLATE_T - 1.15 + 0.01)))

    # Cable way out of the back of the tunnel.
    cut(plate, box(x_back - 12, x_back + 1, -5, 5, AXIS_Z - 3, AXIS_Z + 3))
    plate.name = "motor_mount"
    return plate


# --- eccentric weight -------------------------------------------------------------------

def eccentric_weight():
    # Printed flat: z = 0 is the face toward the motor.
    hub = cyl(HUB_R, ECC_T, (0, 0, ECC_T / 2))
    disc = cyl(ECC_R, ECC_T, (0, 0, ECC_T / 2))
    apply(disc, box(-ECC_R - 1, ECC_R + 1, 0, ECC_R + 1, -1, ECC_T + 1), "INTERSECT")  # half disc, +y
    union(hub, disc)

    cut(hub, cyl(SHAFT_HOLE / 2, ECC_T + 2, (0, 0, ECC_T / 2), verts=32))
    # A pocket for the bearing boss on the motor face, so a longer boss never touches the weight.
    cut(hub, cyl(BOSS_RECESS_D / 2, BOSS_RECESS_T * 2, (0, 0, 0)))
    cut(hub, cone(SHAFT_HOLE / 2 + 0.5, SHAFT_HOLE / 2, 0.6, (0, 0, BOSS_RECESS_T + 0.3 - 0.01)))  # lead-in

    # M5 bolt from the outer face, nut in a pocket on the motor face: the bolt keeps the nut in.
    cut(hub, cyl(M5_HOLE / 2, ECC_T + 2, (0, NUT_R, ECC_T / 2), verts=48))
    cut(hub, hexagon(M5_NUT_AF, M5_NUT_T, (0, NUT_R, M5_NUT_T / 2 - 0.01)))

    # M2 set screw on the light side, nut dropped in from the outer face.
    sz = ECC_T / 2
    cut(hub, cyl(M2_HOLE / 2, HUB_R + 1, (0, -(HUB_R + 1) / 2, sz), axis="y", verts=32))
    cut(hub, box(-M2_NUT_AF / 2, M2_NUT_AF / 2, -3.0 - M2_NUT_T / 2, -3.0 + M2_NUT_T / 2, sz - M2_NUT_AF * 0.58, ECC_T + 1))
    hub.name = "eccentric_weight"
    return hub


def fit_test():
    # A thin piece to print first (about 10 minutes): the motor tunnel, the shaft hole and
    # the screw and nut holes, with the same sizes as the real parts.
    half_round = (MOTOR_ROUND + FIT_ROUND) / 2
    half_flat = (MOTOR_FLAT + FIT_FLAT) / 2
    t = 5.0
    body = box(-half_round - WALL, half_round + WALL + 26, -half_flat - WALL, half_flat + WALL, 0, t)
    hole = cyl(half_round, t + 2, (0, 0, t / 2))
    apply(hole, box(-30, 30, -half_flat, half_flat, -1, t + 2), "INTERSECT")
    cut(body, hole)
    x = half_round + WALL + 7
    cut(body, cyl(SHAFT_HOLE / 2, t + 2, (x, 4, t / 2), verts=32))       # weight on the shaft
    cut(body, cyl(M2_HOLE / 2, t + 2, (x, -4, t / 2), verts=32))         # M2 screw
    x += 10
    cut(body, cyl(CLAMP_D / 2, t + 2, (x, 4, t / 2), verts=48))          # M3 clamp screw
    cut(body, hexagon(M3_NUT_AF, 3.0, (x, 4, t - 1.5 + 0.01)))
    cut(body, cyl(M5_HOLE / 2, t + 2, (x, -4.5, t / 2), verts=48))        # M5 bolt (nut: see the weight)
    body.name = "fit_test"
    return body


def report(obj):
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    vol = bm.calc_volume()
    manifold = all(e.is_manifold for e in bm.edges)
    xs = [v.co.x for v in bm.verts]; ys = [v.co.y for v in bm.verts]; zs = [v.co.z for v in bm.verts]
    print(f"{obj.name}: {max(xs)-min(xs):.1f} x {max(ys)-min(ys):.1f} x {max(zs)-min(zs):.1f} mm, "
          f"volume {vol/1000:.2f} cm3, manifold {manifold}")
    bm.free()


clear()
mount = motor_mount()
export(mount, "motor_mount.stl")
clear()
weight = eccentric_weight()
export(weight, "eccentric_weight.stl")

clear()
test = fit_test()
export(test, "fit_test.stl")
