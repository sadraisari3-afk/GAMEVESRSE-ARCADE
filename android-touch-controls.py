from pathlib import Path
import sys

root = Path(sys.argv[1])
main_path = root / "Main.gd"
player_path = root / "Player.gd"
main = main_path.read_text(encoding="utf-8")
player = player_path.read_text(encoding="utf-8")

main = main.replace('func _ready() -> void:\n    randomize()', 'func _ready() -> void:\n    _setup_mobile_input_actions()\n    randomize()', 1)

insert = r"""
func _setup_mobile_input_actions() -> void:
    _ensure_key_action("gw_forward", KEY_W)
    _ensure_key_action("gw_back", KEY_S)
    _ensure_key_action("gw_left", KEY_A)
    _ensure_key_action("gw_right", KEY_D)
    _ensure_key_action("gw_sprint", KEY_SHIFT)
    _ensure_key_action("gw_jump", KEY_SPACE)


func _ensure_key_action(action_name: String, key_code: Key) -> void:
    if not InputMap.has_action(action_name):
        InputMap.add_action(action_name)
    var key_event := InputEventKey.new()
    key_event.keycode = key_code
    if not InputMap.action_has_event(action_name, key_event):
        InputMap.action_add_event(action_name, key_event)


func _is_mobile_platform() -> bool:
    return OS.has_feature("mobile") or OS.has_feature("android") or DisplayServer.is_touchscreen_available()


func _make_touch_button(parent: Control, button_text: String, right_side: bool, x_from_edge: float, y_from_bottom: float, button_size: Vector2, on_press: Callable = Callable(), hold_action: String = "") -> Button:
    var touch_button := Button.new()
    touch_button.text = button_text
    touch_button.focus_mode = Control.FOCUS_NONE
    touch_button.custom_minimum_size = button_size
    touch_button.size = button_size
    touch_button.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT if right_side else Control.PRESET_BOTTOM_LEFT)
    if right_side:
        touch_button.offset_left = -x_from_edge - button_size.x
        touch_button.offset_right = -x_from_edge
    else:
        touch_button.offset_left = x_from_edge
        touch_button.offset_right = x_from_edge + button_size.x
    touch_button.offset_top = -y_from_bottom - button_size.y
    touch_button.offset_bottom = -y_from_bottom
    touch_button.add_theme_font_size_override("font_size", 19)
    touch_button.add_theme_color_override("font_color", Color(0.94, 0.98, 1.0, 1.0))
    touch_button.add_theme_color_override("font_hover_color", Color.WHITE)
    var normal_style := StyleBoxFlat.new()
    normal_style.bg_color = Color(0.035, 0.075, 0.12, 0.76)
    normal_style.border_color = Color(0.48, 0.72, 0.92, 0.78)
    normal_style.set_border_width_all(2)
    normal_style.set_corner_radius_all(18)
    var pressed_style := StyleBoxFlat.new()
    pressed_style.bg_color = Color(0.12, 0.34, 0.52, 0.94)
    pressed_style.border_color = Color(0.72, 0.90, 1.0, 1.0)
    pressed_style.set_border_width_all(3)
    pressed_style.set_corner_radius_all(18)
    touch_button.add_theme_stylebox_override("normal", normal_style)
    touch_button.add_theme_stylebox_override("hover", pressed_style)
    touch_button.add_theme_stylebox_override("pressed", pressed_style)
    parent.add_child(touch_button)
    if hold_action != "":
        touch_button.button_down.connect(func(): Input.action_press(hold_action))
        touch_button.button_up.connect(func(): Input.action_release(hold_action))
        touch_button.tree_exiting.connect(func(): Input.action_release(hold_action))
    elif on_press.is_valid():
        touch_button.pressed.connect(on_press)
    return touch_button


func _setup_android_touch_controls(hud_layer: CanvasLayer) -> void:
    if not _is_mobile_platform():
        return
    var controls_root := Control.new()
    controls_root.name = "AndroidTouchControls"
    controls_root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    controls_root.mouse_filter = Control.MOUSE_FILTER_PASS
    hud_layer.add_child(controls_root)

    var pad_size := Vector2(68.0, 68.0)
    _make_touch_button(controls_root, "▲", false, 108.0, 176.0, pad_size, Callable(), "gw_forward")
    _make_touch_button(controls_root, "▼", false, 108.0, 32.0, pad_size, Callable(), "gw_back")
    _make_touch_button(controls_root, "◀", false, 36.0, 104.0, pad_size, Callable(), "gw_left")
    _make_touch_button(controls_root, "▶", false, 180.0, 104.0, pad_size, Callable(), "gw_right")

    _make_touch_button(controls_root, "پرش", true, 28.0, 38.0, Vector2(78.0, 66.0), Callable(_player_node, "request_jump") if _player_node != null else Callable())
    _make_touch_button(controls_root, "دویدن", true, 116.0, 38.0, Vector2(82.0, 66.0), Callable(), "gw_sprint")
    _make_touch_button(controls_root, "ماشین", true, 28.0, 116.0, Vector2(78.0, 62.0), Callable(self, "_toggle_player_vehicle"))
    _make_touch_button(controls_root, "تعامل", true, 116.0, 116.0, Vector2(82.0, 62.0), Callable(self, "_mobile_interact"))
    _make_touch_button(controls_root, "ابزار", true, 72.0, 190.0, Vector2(82.0, 58.0), Callable(self, "_mobile_toggle_tools"))
    _make_touch_button(controls_root, "استفاده", true, 164.0, 190.0, Vector2(82.0, 58.0), Callable(self, "_use_selected_tool"))


func _mobile_interact() -> void:
    if _player_near_home_door or _player_inside_home:
        _toggle_home_interior()


func _mobile_toggle_tools() -> void:
    _set_tool_menu_open(not _tool_menu_open)
"""
main = main.replace("func _ready() -> void:", insert + "\n\nfunc _ready() -> void:", 1)
needle = "    _hud_tool_panel.add_child(_hud_tool_label)\n"
if needle not in main:
    raise SystemExit("HUD insertion point not found")
main = main.replace(needle, needle + "\n    _setup_android_touch_controls(hud_layer)\n", 1)
main = main.replace('if Input.is_key_pressed(KEY_W):\n        target_speed = 23.0\n    elif Input.is_key_pressed(KEY_S):', 'if Input.is_action_pressed("gw_forward"):\n        target_speed = 23.0\n    elif Input.is_action_pressed("gw_back"):', 1)
main = main.replace('if Input.is_key_pressed(KEY_A):\n        steering -= 1.0\n    if Input.is_key_pressed(KEY_D):', 'if Input.is_action_pressed("gw_left"):\n        steering -= 1.0\n    if Input.is_action_pressed("gw_right"):', 1)

player = player.replace('elif event is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:\n        rotate_y(-event.relative.x * mouse_sensitivity)\n        pitch = clampf(pitch - event.relative.y * mouse_sensitivity, -1.05, 0.52)\n        spring.rotation.x = pitch', '''elif event is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
        rotate_y(-event.relative.x * mouse_sensitivity)
        pitch = clampf(pitch - event.relative.y * mouse_sensitivity, -1.05, 0.52)
        spring.rotation.x = pitch
    elif event is InputEventScreenDrag:
        var screen_size := get_viewport().get_visible_rect().size
        if event.position.x > screen_size.x * 0.38 and event.position.y < screen_size.y - 205.0:
            rotate_y(-event.relative.x * mouse_sensitivity * 1.8)
            pitch = clampf(pitch - event.relative.y * mouse_sensitivity * 1.8, -1.05, 0.52)
            spring.rotation.x = pitch''', 1)
player = player.replace('''    var move_input := Vector2.ZERO
    if Input.is_key_pressed(KEY_A):
        move_input.x -= 1.0
    if Input.is_key_pressed(KEY_D):
        move_input.x += 1.0
    if Input.is_key_pressed(KEY_W):
        move_input.y += 1.0
    if Input.is_key_pressed(KEY_S):
        move_input.y -= 1.0
    move_input = move_input.normalized()''', '''    var move_input := Vector2.ZERO
    if Input.is_action_pressed("gw_left"):
        move_input.x -= 1.0
    if Input.is_action_pressed("gw_right"):
        move_input.x += 1.0
    if Input.is_action_pressed("gw_forward"):
        move_input.y += 1.0
    if Input.is_action_pressed("gw_back"):
        move_input.y -= 1.0
    move_input = move_input.normalized()''', 1)
player = player.replace('var sprinting: bool = Input.is_key_pressed(KEY_SHIFT)', 'var sprinting: bool = Input.is_action_pressed("gw_sprint")', 1)
player = player.replace('func stop_footsteps() -> void:', 'func request_jump() -> void:\n    _jump_requested = true\n\n\nfunc stop_footsteps() -> void:', 1)

main_path.write_text(main, encoding="utf-8")
player_path.write_text(player, encoding="utf-8")
print("Android touch controls patched successfully")
