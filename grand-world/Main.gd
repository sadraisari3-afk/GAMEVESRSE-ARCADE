extends Node3D

# GRAND WORLD - Android prototype built for Godot 4.3.
# Lightweight procedural town, third-person movement, roaming pedestrians,
# touch controls and a camera that can be rotated by dragging the right side.

const MOVE_SPEED := 7.0
const JUMP_SPEED := 8.0
const GRAVITY := 22.0

var player: CharacterBody3D
var camera_3d: Camera3D
var camera_yaw := 0.0
var camera_pitch := 0.55
var jump_requested := false
var touch := {"forward": false, "back": false, "left": false, "right": false}
var pedestrians: Array[Node3D] = []
var pedestrian_origins: Array[Vector3] = []
var game_time := 0.0
var status_label: Label

func _ready() -> void:
    _create_environment()
    _create_world()
    _create_player()
    _create_hud()

func _create_environment() -> void:
    var world_env := WorldEnvironment.new()
    var env := Environment.new()
    env.background_mode = Environment.BG_COLOR
    env.background_color = Color(0.48, 0.70, 0.88)
    env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
    env.ambient_light_color = Color(0.72, 0.78, 0.86)
    env.ambient_light_energy = 0.75
    world_env.environment = env
    add_child(world_env)

    var sun := DirectionalLight3D.new()
    sun.rotation_degrees = Vector3(-48.0, -28.0, 0.0)
    sun.light_energy = 1.15
    sun.shadow_enabled = true
    add_child(sun)

func _material(color: Color, roughness: float = 0.9) -> StandardMaterial3D:
    var mat := StandardMaterial3D.new()
    mat.albedo_color = color
    mat.roughness = roughness
    return mat

func _add_box(parent: Node3D, position: Vector3, size: Vector3, color: Color, solid: bool = true) -> Node3D:
    var holder: Node3D
    if solid:
        var body := StaticBody3D.new()
        body.position = position
        parent.add_child(body)
        var collision := CollisionShape3D.new()
        var box_shape := BoxShape3D.new()
        box_shape.size = size
        collision.shape = box_shape
        body.add_child(collision)
        holder = body
    else:
        holder = Node3D.new()
        holder.position = position
        parent.add_child(holder)

    var visual := MeshInstance3D.new()
    var box := BoxMesh.new()
    box.size = size
    visual.mesh = box
    visual.material_override = _material(color)
    holder.add_child(visual)
    return holder

func _create_world() -> void:
    var ground := StaticBody3D.new()
    add_child(ground)
    var ground_visual := MeshInstance3D.new()
    var plane := PlaneMesh.new()
    plane.size = Vector2(320.0, 320.0)
    ground_visual.mesh = plane
    ground_visual.material_override = _material(Color(0.22, 0.39, 0.24))
    ground.add_child(ground_visual)
    var ground_collision := CollisionShape3D.new()
    var ground_shape := BoxShape3D.new()
    ground_shape.size = Vector3(320.0, 0.3, 320.0)
    ground_collision.shape = ground_shape
    ground_collision.position.y = -0.18
    ground.add_child(ground_collision)

    # Main roads and simple lane markings.
    _add_box(self, Vector3(0.0, 0.015, 0.0), Vector3(13.0, 0.08, 230.0), Color(0.105, 0.115, 0.125), false)
    _add_box(self, Vector3(0.0, 0.02, 0.0), Vector3(230.0, 0.08, 13.0), Color(0.105, 0.115, 0.125), false)
    for i in range(-9, 10):
        _add_box(self, Vector3(0.0, 0.07, float(i) * 11.0), Vector3(0.22, 0.025, 4.0), Color(0.88, 0.82, 0.59), false)
        _add_box(self, Vector3(float(i) * 11.0, 0.07, 0.0), Vector3(4.0, 0.025, 0.22), Color(0.88, 0.82, 0.59), false)

    # Residential and commercial blocks around the crossroads.
    var building_colors := [
        Color(0.70, 0.54, 0.39), Color(0.75, 0.69, 0.56),
        Color(0.48, 0.59, 0.62), Color(0.66, 0.47, 0.39),
        Color(0.74, 0.73, 0.66), Color(0.43, 0.53, 0.43)
    ]
    var index := 0
    for z in [-42.0, -22.0, 22.0, 42.0]:
        for x in [-42.0, -22.0, 22.0, 42.0]:
            var h := 7.0 + float((index * 7) % 8)
            var w := 10.0 + float(index % 3)
            var d := 9.0 + float((index + 1) % 4)
            var pos := Vector3(x, h * 0.5, z)
            var color: Color = building_colors[index % building_colors.size()]
            _add_box(self, pos, Vector3(w, h, d), color, true)
            _add_box(self, Vector3(x, h + 0.18, z), Vector3(w + 0.5, 0.35, d + 0.5), Color(0.20, 0.24, 0.26), false)

            # Front-facing windows are inexpensive decorative meshes.
            for floor_index in range(1, int(h / 3.0)):
                for side in [-1.0, 1.0]:
                    _add_box(self,
                        Vector3(x + side * w * 0.23, float(floor_index) * 2.7, z - d * 0.5 - 0.045),
                        Vector3(1.25, 1.05, 0.07),
                        Color(0.16, 0.31, 0.39), false)
            index += 1

    # Park, trees and paths on the edge of town.
    _add_box(self, Vector3(-76.0, 0.04, 0.0), Vector3(43.0, 0.12, 72.0), Color(0.25, 0.46, 0.27), false)
    _add_box(self, Vector3(-76.0, 0.11, 0.0), Vector3(3.0, 0.08, 65.0), Color(0.64, 0.57, 0.43), false)
    for row in range(5):
        for col in range(4):
            _create_tree(Vector3(-92.0 + float(col) * 10.0, 0.0, -26.0 + float(row) * 13.0))

    # Additional trees around the outskirts create a green border.
    for i in range(46):
        var angle := float(i) * TAU / 46.0
        var radius := 92.0 + float(i % 4) * 5.0
        _create_tree(Vector3(cos(angle) * radius, 0.0, sin(angle) * radius))

    # Parked cars for scale and life.
    _create_car(Vector3(-10.0, 0.0, 17.0), Color(0.72, 0.13, 0.10))
    _create_car(Vector3(11.0, 0.0, -17.0), Color(0.12, 0.28, 0.62))
    _create_car(Vector3(17.0, 0.0, 10.0), Color(0.77, 0.70, 0.26))

    # Pedestrians stroll in small loops.
    for i in range(8):
        var start := Vector3(-17.0 + float(i % 4) * 11.0, 0.0, -12.0 + float(i / 4) * 24.0)
        _create_pedestrian(start, i)

func _create_tree(at: Vector3) -> void:
    var tree := Node3D.new()
    tree.position = at
    add_child(tree)

    var trunk := MeshInstance3D.new()
    var trunk_mesh := CylinderMesh.new()
    trunk_mesh.top_radius = 0.18
    trunk_mesh.bottom_radius = 0.30
    trunk_mesh.height = 2.4
    trunk.mesh = trunk_mesh
    trunk.position.y = 1.2
    trunk.material_override = _material(Color(0.31, 0.20, 0.12))
    tree.add_child(trunk)

    var crown := MeshInstance3D.new()
    var crown_mesh := SphereMesh.new()
    crown_mesh.radius = 1.25
    crown_mesh.height = 2.5
    crown.mesh = crown_mesh
    crown.position.y = 2.85
    crown.material_override = _material(Color(0.12, 0.32, 0.16))
    tree.add_child(crown)

func _create_car(at: Vector3, color: Color) -> void:
    var car := Node3D.new()
    car.position = at
    add_child(car)
    _add_box(car, Vector3(0.0, 0.72, 0.0), Vector3(2.1, 0.85, 4.0), color, false)
    _add_box(car, Vector3(0.0, 1.34, -0.15), Vector3(1.65, 0.62, 1.9), Color(0.13, 0.23, 0.30), false)
    for side in [-1.0, 1.0]:
        for z in [-1.25, 1.25]:
            var wheel := MeshInstance3D.new()
            var wheel_mesh := CylinderMesh.new()
            wheel_mesh.top_radius = 0.38
            wheel_mesh.bottom_radius = 0.38
            wheel_mesh.height = 0.22
            wheel.mesh = wheel_mesh
            wheel.rotation_degrees.z = 90.0
            wheel.position = Vector3(side * 1.0, 0.38, z)
            wheel.material_override = _material(Color(0.055, 0.06, 0.065))
            car.add_child(wheel)

func _create_pedestrian(at: Vector3, index: int) -> void:
    var npc := Node3D.new()
    npc.position = at
    npc.set_meta("phase", float(index) * 0.8)
    npc.set_meta("origin", at)
    add_child(npc)

    var body := MeshInstance3D.new()
    var capsule := CapsuleMesh.new()
    capsule.radius = 0.34
    capsule.height = 1.65
    body.mesh = capsule
    body.position.y = 0.83
    body.material_override = _material(Color.from_hsv(float(index) / 8.0, 0.48, 0.82))
    npc.add_child(body)

    var head := MeshInstance3D.new()
    var head_mesh := SphereMesh.new()
    head_mesh.radius = 0.25
    head_mesh.height = 0.5
    head.mesh = head_mesh
    head.position.y = 1.72
    head.material_override = _material(Color(0.78, 0.62, 0.48))
    npc.add_child(head)

    pedestrians.append(npc)
    pedestrian_origins.append(at)

func _create_player() -> void:
    player = CharacterBody3D.new()
    player.name = "Player"
    player.position = Vector3(0.0, 1.0, 12.0)
    add_child(player)

    var collision := CollisionShape3D.new()
    var capsule_shape := CapsuleShape3D.new()
    capsule_shape.radius = 0.42
    capsule_shape.height = 1.8
    collision.shape = capsule_shape
    player.add_child(collision)

    var visual := MeshInstance3D.new()
    var capsule_mesh := CapsuleMesh.new()
    capsule_mesh.radius = 0.42
    capsule_mesh.height = 1.8
    visual.mesh = capsule_mesh
    visual.position.y = 0.9
    visual.material_override = _material(Color(0.12, 0.32, 0.75))
    player.add_child(visual)

    camera_3d = Camera3D.new()
    camera_3d.current = true
    camera_3d.fov = 72.0
    add_child(camera_3d)
    _update_camera()

func _update_camera() -> void:
    if player == null or camera_3d == null:
        return
    var behind := Vector3(sin(camera_yaw), 0.0, cos(camera_yaw)) * 7.5
    camera_3d.global_position = player.global_position + behind + Vector3(0.0, 2.8 + camera_pitch * 1.6, 0.0)
    camera_3d.look_at(player.global_position + Vector3(0.0, 1.2, 0.0), Vector3.UP)

func _create_hud() -> void:
    var layer := CanvasLayer.new()
    add_child(layer)
    var root := Control.new()
    root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    layer.add_child(root)

    status_label = Label.new()
    status_label.text = "GRAND WORLD  |  Touch controls"
    status_label.position = Vector2(18.0, 16.0)
    status_label.add_theme_font_size_override("font_size", 22)
    status_label.add_theme_color_override("font_color", Color.WHITE)
    root.add_child(status_label)

    _make_move_button(root, "↑", "forward", 76.0, -210.0)
    _make_move_button(root, "←", "left", 8.0, -142.0)
    _make_move_button(root, "↓", "back", 76.0, -142.0)
    _make_move_button(root, "→", "right", 144.0, -142.0)

    var jump := Button.new()
    jump.text = "JUMP"
    jump.custom_minimum_size = Vector2(92.0, 72.0)
    jump.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
    jump.offset_left = -116.0
    jump.offset_top = -112.0
    jump.offset_right = -20.0
    jump.offset_bottom = -28.0
    jump.add_theme_font_size_override("font_size", 18)
    root.add_child(jump)
    jump.pressed.connect(func() -> void: jump_requested = true)

    var hint := Label.new()
    hint.text = "Drag right side to look around"
    hint.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
    hint.offset_left = -265.0
    hint.offset_top = -42.0
    hint.offset_right = -18.0
    hint.offset_bottom = -16.0
    hint.add_theme_color_override("font_color", Color(1.0, 1.0, 1.0, 0.85))
    root.add_child(hint)

func _make_move_button(root: Control, caption: String, action: String, x: float, y: float) -> void:
    var button := Button.new()
    button.text = caption
    button.custom_minimum_size = Vector2(62.0, 62.0)
    button.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
    button.offset_left = x
    button.offset_top = y
    button.offset_right = x + 62.0
    button.offset_bottom = y + 62.0
    button.add_theme_font_size_override("font_size", 25)
    root.add_child(button)
    button.button_down.connect(_set_touch.bind(action, true))
    button.button_up.connect(_set_touch.bind(action, false))

func _set_touch(action: String, pressed: bool) -> void:
    touch[action] = pressed

func _input(event: InputEvent) -> void:
    if event is InputEventScreenDrag:
        var width := get_viewport().get_visible_rect().size.x
        if event.position.x > width * 0.38:
            camera_yaw -= event.relative.x * 0.006
            camera_pitch = clamp(camera_pitch - event.relative.y * 0.0025, 0.15, 0.95)
    elif event is InputEventMouseMotion and Input.is_mouse_button_pressed(MOUSE_BUTTON_RIGHT):
        camera_yaw -= event.relative.x * 0.004
        camera_pitch = clamp(camera_pitch - event.relative.y * 0.002, 0.15, 0.95)

func _physics_process(delta: float) -> void:
    if player == null:
        return
    game_time += delta

    var input_vector := Vector2.ZERO
    if Input.is_key_pressed(KEY_W) or Input.is_key_pressed(KEY_UP) or touch["forward"]:
        input_vector.y += 1.0
    if Input.is_key_pressed(KEY_S) or Input.is_key_pressed(KEY_DOWN) or touch["back"]:
        input_vector.y -= 1.0
    if Input.is_key_pressed(KEY_A) or Input.is_key_pressed(KEY_LEFT) or touch["left"]:
        input_vector.x -= 1.0
    if Input.is_key_pressed(KEY_D) or Input.is_key_pressed(KEY_RIGHT) or touch["right"]:
        input_vector.x += 1.0

    input_vector = input_vector.normalized()
    var forward := Vector3(-sin(camera_yaw), 0.0, -cos(camera_yaw))
    var right := Vector3(cos(camera_yaw), 0.0, -sin(camera_yaw))
    var direction := (forward * input_vector.y + right * input_vector.x).normalized()

    player.velocity.x = direction.x * MOVE_SPEED
    player.velocity.z = direction.z * MOVE_SPEED

    if not player.is_on_floor():
        player.velocity.y -= GRAVITY * delta
    elif jump_requested or Input.is_key_pressed(KEY_SPACE):
        player.velocity.y = JUMP_SPEED
    jump_requested = false

    if direction.length() > 0.05:
        player.rotation.y = atan2(-direction.x, -direction.z)

    player.move_and_slide()
    _update_camera()
    _update_pedestrians(delta)

func _update_pedestrians(delta: float) -> void:
    for i in range(pedestrians.size()):
        var npc := pedestrians[i]
        var origin := pedestrian_origins[i]
        var phase := float(npc.get_meta("phase")) + delta * (0.65 + float(i % 3) * 0.12)
        npc.set_meta("phase", phase)
        npc.position.x = origin.x + sin(phase) * 2.4
        npc.position.z = origin.z + cos(phase * 0.7) * 1.8
        npc.rotation.y = atan2(cos(phase) * 1.8, cos(phase * 0.7) * 2.4)

    if status_label != null:
        status_label.text = "GRAND WORLD  |  Citizens: %d" % pedestrians.size()
