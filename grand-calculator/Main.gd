extends Control

var BG := Color("080b1b")
var PANEL := Color("111832")
var PANEL_2 := Color("172344")
var CYAN := Color("29d9ff")
var PURPLE := Color("a855f7")
var WHITE := Color("f4f7ff")
var MUTED := Color("8d9bbd")

var expression_text := ""
var last_answer := 0.0
var history: Array[String] = []
var formula_label: Label
var result_label: Label
var history_label: Label
var display_panel: PanelContainer
var typing_token := 0
var alternate_theme := false

func _ready() -> void:
	_build_ui()
	_update_display()

func _build_ui() -> void:
	var background := ColorRect.new()
	background.color = BG
	background.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(background)

	var glow_a := ColorRect.new()
	glow_a.color = Color(0.12, 0.05, 0.32, 0.22)
	glow_a.position = Vector2(-110, -130)
	glow_a.size = Vector2(390, 390)
	glow_a.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(glow_a)

	var margin := MarginContainer.new()
	margin.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	margin.add_theme_constant_override("margin_left", 18)
	margin.add_theme_constant_override("margin_right", 18)
	margin.add_theme_constant_override("margin_top", 24)
	margin.add_theme_constant_override("margin_bottom", 18)
	add_child(margin)

	var root := VBoxContainer.new()
	root.add_theme_constant_override("separation", 12)
	margin.add_child(root)

	var header := HBoxContainer.new()
	header.alignment = BoxContainer.ALIGNMENT_CENTER
	root.add_child(header)

	var brand := VBoxContainer.new()
	brand.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	brand.add_theme_constant_override("separation", 1)
	header.add_child(brand)

	var title := Label.new()
	title.text = "GRAND CALCULATOR"
	title.add_theme_font_size_override("font_size", 22)
	title.add_theme_color_override("font_color", CYAN)
	brand.add_child(title)

	var subtitle := Label.new()
	subtitle.text = "SMART  •  SCIENTIFIC  •  FAST"
	subtitle.add_theme_font_size_override("font_size", 10)
	subtitle.add_theme_color_override("font_color", MUTED)
	brand.add_child(subtitle)

	var theme_button := _make_button("◐", PURPLE, 46)
	theme_button.pressed.connect(_toggle_theme)
	header.add_child(theme_button)

	display_panel = PanelContainer.new()
	display_panel.size_flags_vertical = Control.SIZE_EXPAND_FILL
	display_panel.custom_minimum_size = Vector2(0, 190)
	display_panel.add_theme_stylebox_override("panel", _panel_style(PANEL, CYAN, 2, 22))
	root.add_child(display_panel)

	var display_box := VBoxContainer.new()
	display_box.add_theme_constant_override("separation", 10)
	display_panel.add_child(display_box)

	var display_top := HBoxContainer.new()
	display_box.add_child(display_top)

	var mode := Label.new()
	mode.text = "LIVE EXPRESSION"
	mode.add_theme_font_size_override("font_size", 10)
	mode.add_theme_color_override("font_color", MUTED)
	display_top.add_child(mode)

	var spacer := Control.new()
	spacer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	display_top.add_child(spacer)

	var clear_hint := Label.new()
	clear_hint.text = "RAD  •  READY"
	clear_hint.add_theme_font_size_override("font_size", 10)
	clear_hint.add_theme_color_override("font_color", PURPLE)
	display_top.add_child(clear_hint)

	formula_label = Label.new()
	formula_label.text = "0"
	formula_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	formula_label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	formula_label.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	formula_label.add_theme_font_size_override("font_size", 25)
	formula_label.add_theme_color_override("font_color", WHITE)
	display_box.add_child(formula_label)

	var result_caption := Label.new()
	result_caption.text = "RESULT"
	result_caption.add_theme_font_size_override("font_size", 10)
	result_caption.add_theme_color_override("font_color", MUTED)
	display_box.add_child(result_caption)

	result_label = Label.new()
	result_label.text = "0"
	result_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	result_label.add_theme_font_size_override("font_size", 39)
	result_label.add_theme_color_override("font_color", CYAN)
	display_box.add_child(result_label)

	var history_panel := PanelContainer.new()
	history_panel.custom_minimum_size = Vector2(0, 58)
	history_panel.add_theme_stylebox_override("panel", _panel_style(Color("0d1429"), PURPLE, 1, 15))
	root.add_child(history_panel)

	var history_box := VBoxContainer.new()
	history_box.add_theme_constant_override("separation", 3)
	history_panel.add_child(history_box)

	var history_title := Label.new()
	history_title.text = "RECENT CALCULATIONS"
	history_title.add_theme_font_size_override("font_size", 9)
	history_title.add_theme_color_override("font_color", PURPLE)
	history_box.add_child(history_title)

	history_label = Label.new()
	history_label.text = "Your calculations will appear here"
	history_label.add_theme_font_size_override("font_size", 11)
	history_label.add_theme_color_override("font_color", MUTED)
	history_box.add_child(history_label)

	var keypad := GridContainer.new()
	keypad.columns = 5
	keypad.size_flags_vertical = Control.SIZE_EXPAND_FILL
	keypad.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	keypad.add_theme_constant_override("h_separation", 8)
	keypad.add_theme_constant_override("v_separation", 8)
	root.add_child(keypad)

	var keys := [
		"sin", "cos", "tan", "√", "log",
		"ln", "(", ")", "^", "%",
		"7", "8", "9", "DEL", "÷",
		"4", "5", "6", "C", "×",
		"1", "2", "3", "π", "−",
		"0", ".", "Ans", "=", "+"
	]
	for key in keys:
		var button_color := PANEL_2
		if key in ["÷", "×", "−", "+", "^"]:
			button_color = Color("26365d")
		elif key in ["=", "√"]:
			button_color = Color("174d72")
		elif key in ["C", "DEL"]:
			button_color = Color("42204f")
		elif key in ["sin", "cos", "tan", "log", "ln", "%", "π", "Ans"]:
			button_color = Color("202044")
		var button := _make_button(key, button_color, 56)
		button.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		button.size_flags_vertical = Control.SIZE_EXPAND_FILL
		button.pressed.connect(_on_key_pressed.bind(key))
		keypad.add_child(button)

func _make_button(caption: String, color: Color, min_height: float) -> Button:
	var button := Button.new()
	button.text = caption
	button.custom_minimum_size = Vector2(0, min_height)
	button.add_theme_font_size_override("font_size", 19 if caption.length() <= 2 else 14)
	button.add_theme_color_override("font_color", WHITE)
	button.add_theme_color_override("font_hover_color", Color.WHITE)
	button.add_theme_color_override("font_pressed_color", CYAN)
	button.add_theme_stylebox_override("normal", _panel_style(color, color.lightened(0.18), 1, 14))
	button.add_theme_stylebox_override("hover", _panel_style(color.lightened(0.18), CYAN, 2, 14))
	button.add_theme_stylebox_override("pressed", _panel_style(color.darkened(0.18), PURPLE, 2, 14))
	button.add_theme_stylebox_override("focus", StyleBoxEmpty.new())
	return button

func _panel_style(color: Color, border_color: Color, border_size: int, radius: int) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = color
	style.border_color = border_color
	style.set_border_width_all(border_size)
	style.set_corner_radius_all(radius)
	style.content_margin_left = 12
	style.content_margin_right = 12
	style.content_margin_top = 9
	style.content_margin_bottom = 9
	style.shadow_color = Color(border_color.r, border_color.g, border_color.b, 0.16)
	style.shadow_size = 8
	return style

func _on_key_pressed(key: String) -> void:
	if key == "C":
		expression_text = ""
		_update_display()
		return
	if key == "DEL":
		expression_text = expression_text.left(maxi(0, expression_text.length() - 1))
		_update_display()
		return
	if key == "=":
		_calculate()
		return

	var token := key
	match key:
		"×": token = "*"
		"÷": token = "/"
		"−": token = "-"
		"√": token = "sqrt("
		"π": token = "PI"
		"Ans": token = str(last_answer)
		"sin", "cos", "tan", "log", "ln": token += "("

	if expression_text == "0" and key.is_valid_int():
		expression_text = token
	else:
		expression_text += token
	_update_display()

func _calculate() -> void:
	if expression_text.strip_edges().is_empty():
		return

	var source := expression_text.replace("π", "PI").replace("×", "*").replace("÷", "/").replace("−", "-")
	source = source.replace("%", "/100")

	var parser := Expression.new()
	var parse_error := parser.parse(source)
	if parse_error != OK:
		_animate_text(result_label, "Syntax error", 0.012)
		return

	var value = parser.execute([], null, true)
	if parser.has_execute_failed() or typeof(value) not in [TYPE_INT, TYPE_FLOAT] or is_nan(float(value)) or is_inf(float(value)):
		_animate_text(result_label, "Math error", 0.012)
		return

	last_answer = float(value)
	var answer := _format_number(last_answer)
	history.push_front(expression_text + " = " + answer)
	if history.size() > 3:
		history.resize(3)
	history_label.text = "   •   ".join(PackedStringArray(history))

	var completed := expression_text
	expression_text = answer
	formula_label.text = completed
	_animate_text(result_label, answer, 0.018)

	var tween := create_tween()
	result_label.scale = Vector2(0.88, 0.88)
	tween.tween_property(result_label, "scale", Vector2.ONE, 0.22).set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)

func _format_number(value: float) -> String:
	if absf(value - round(value)) < 0.0000001:
		return str(int(round(value)))
	return ("%.8f" % value).rstrip("0").rstrip(".")

func _update_display() -> void:
	formula_label.text = expression_text if not expression_text.is_empty() else "0"
	if expression_text.is_empty():
		result_label.text = "0"
	else:
		result_label.text = "…"

func _animate_text(label: Label, value: String, delay: float) -> void:
	typing_token += 1
	var current_token := typing_token
	label.text = ""
	for i in range(value.length()):
		if current_token != typing_token:
			return
		label.text += value.substr(i, 1)
		await get_tree().create_timer(delay).timeout

func _toggle_theme() -> void:
	alternate_theme = not alternate_theme
	if alternate_theme:
		BG = Color("101020")
		CYAN = Color("ff75db")
		PURPLE = Color("39d7ff")
	else:
		BG = Color("080b1b")
		CYAN = Color("29d9ff")
		PURPLE = Color("a855f7")
	for child in get_children():
		if child is ColorRect:
			child.color = BG if child.position == Vector2.ZERO else child.color
	display_panel.add_theme_stylebox_override("panel", _panel_style(PANEL, CYAN, 2, 22))
	result_label.add_theme_color_override("font_color", CYAN)
