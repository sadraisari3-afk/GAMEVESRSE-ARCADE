package com.sadra.grandcalculator

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.weight
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Calculate
import androidx.compose.material.icons.rounded.DarkMode
import androidx.compose.material.icons.rounded.History
import androidx.compose.material.icons.rounded.LightMode
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.util.Locale
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = android.graphics.Color.TRANSPARENT
        window.navigationBarColor = android.graphics.Color.TRANSPARENT
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }
        setContent { GrandCalculatorApp() }
    }
}

private data class CalcPalette(
    val background: Color,
    val backgroundTop: Color,
    val panel: Color,
    val panelBorder: Color,
    val text: Color,
    val muted: Color,
    val accent: Color,
    val accentSoft: Color,
    val key: Color,
    val function: Color,
    val operator: Color
)

@Composable
private fun GrandCalculatorApp() {
    var darkTheme by remember { mutableStateOf(true) }
    var expression by remember { mutableStateOf("") }
    var answer by remember { mutableStateOf(0.0) }
    var degrees by remember { mutableStateOf(true) }
    var historyOpen by remember { mutableStateOf(false) }
    val history = remember { mutableStateListOf<String>() }
    val haptics = LocalHapticFeedback.current

    val palette = if (darkTheme) {
        CalcPalette(
            background = Color(0xFF080B14),
            backgroundTop = Color(0xFF17132B),
            panel = Color(0xFF121A2B),
            panelBorder = Color(0xFF28334B),
            text = Color(0xFFF5F6FF),
            muted = Color(0xFF8792AA),
            accent = Color(0xFF9276FF),
            accentSoft = Color(0xFF30265C),
            key = Color(0xFF172237),
            function = Color(0xFF20203D),
            operator = Color(0xFF25334A)
        )
    } else {
        CalcPalette(
            background = Color(0xFFF2F4FB),
            backgroundTop = Color(0xFFE7E9FF),
            panel = Color(0xFFFFFFFF),
            panelBorder = Color(0xFFDDE1F0),
            text = Color(0xFF172039),
            muted = Color(0xFF7C8499),
            accent = Color(0xFF704FE8),
            accentSoft = Color(0xFFE9E2FF),
            key = Color(0xFFFFFFFF),
            function = Color(0xFFEDEAFF),
            operator = Color(0xFFE4E9F7)
        )
    }

    val preview = remember(expression, answer, degrees) {
        if (expression.isBlank()) null
        else runCatching { ExpressionParser(expression, answer, degrees).parse() }
            .getOrNull()?.takeIf { it.isFinite() }?.let(::formatNumber)
    }

    fun press(label: String) {
        haptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
        when (label) {
            "AC" -> expression = ""
            "DEL" -> if (expression.isNotEmpty()) expression = expression.dropLast(1)
            "=" -> {
                val value = preview?.replace(",", "")?.toDoubleOrNull()
                    ?: runCatching { ExpressionParser(expression, answer, degrees).parse() }.getOrNull()
                if (value != null && value.isFinite()) {
                    answer = value
                    val formatted = formatNumber(value)
                    history.add(0, "${expression}   =   $formatted")
                    if (history.size > 10) history.removeAt(history.lastIndex)
                }
            }
            "±" -> {
                expression = when {
                    expression.isBlank() -> "-"
                    expression.startsWith("-(") && expression.endsWith(")") ->
                        expression.substring(2, expression.length - 1)
                    else -> "-($expression)"
                }
            }
            else -> {
                val insert = when (label) {
                    "×" -> "*"
                    "÷" -> "/"
                    "−" -> "-"
                    "√" -> "sqrt("
                    "sin", "cos", "tan", "log", "ln" -> "$label("
                    "Ans" -> "ans"
                    else -> label
                }
                expression += insert
            }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.linearGradient(
                    listOf(palette.backgroundTop, palette.background, palette.background)
                )
            )
            .windowInsetsPadding(WindowInsets.safeDrawing)
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 18.dp, vertical = 10.dp)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(15.dp))
                        .background(Brush.linearGradient(listOf(palette.accent, Color(0xFF35CDBA))))
                        .padding(9.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Calculate,
                        contentDescription = "Calculator",
                        tint = Color.White
                    )
                }
                Column(
                    modifier = Modifier.padding(start = 11.dp),
                    verticalArrangement = Arrangement.Center
                ) {
                    Text(
                        "GRAND",
                        color = palette.text,
                        fontSize = 17.sp,
                        fontWeight = FontWeight.Black,
                        letterSpacing = 2.2.sp
                    )
                    Text(
                        "CALCULATOR",
                        color = palette.muted,
                        fontSize = 9.sp,
                        fontWeight = FontWeight.Bold,
                        letterSpacing = 2.8.sp
                    )
                }
                Box(modifier = Modifier.weight(1f))
                RoundHeaderButton(
                    icon = Icons.Rounded.History,
                    contentDescription = "History",
                    palette = palette
                ) { historyOpen = true }
                RoundHeaderButton(
                    icon = if (darkTheme) Icons.Rounded.LightMode else Icons.Rounded.DarkMode,
                    contentDescription = "Change theme",
                    palette = palette
                ) { darkTheme = !darkTheme }
            }

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .weight(1.12f)
                    .padding(top = 16.dp, bottom = 13.dp)
                    .clip(RoundedCornerShape(28.dp))
                    .background(
                        Brush.linearGradient(
                            if (darkTheme) listOf(Color(0xFF1C2941), Color(0xFF15172D), Color(0xFF211A3D))
                            else listOf(Color.White, Color(0xFFF9F8FF), Color(0xFFEDEAFF))
                        )
                    )
                    .border(1.dp, palette.panelBorder, RoundedCornerShape(28.dp))
                    .padding(horizontal = 20.dp, vertical = 17.dp)
            ) {
                Column(
                    modifier = Modifier.fillMaxSize(),
                    verticalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            if (expression.isBlank()) "READY" else "EXPRESSION",
                            color = palette.muted,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            letterSpacing = 2.sp
                        )
                        Box(modifier = Modifier.weight(1f))
                        MiniPill(
                            text = if (degrees) "DEG" else "RAD",
                            palette = palette,
                            selected = true
                        ) { degrees = !degrees }
                        MiniPill(text = "AC", palette = palette) { press("AC") }
                    }

                    Text(
                        text = expression.ifBlank { "0" },
                        modifier = Modifier.fillMaxWidth(),
                        color = palette.text,
                        fontSize = 27.sp,
                        fontWeight = FontWeight.Medium,
                        textAlign = TextAlign.End,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.Bottom
                    ) {
                        Text(
                            if (expression.isBlank()) "LIVE RESULT" else "PREVIEW",
                            color = palette.muted,
                            fontSize = 9.sp,
                            fontWeight = FontWeight.Bold,
                            letterSpacing = 1.8.sp
                        )
                        Box(modifier = Modifier.weight(1f))
                        AnimatedContent(
                            targetState = preview ?: if (expression.isBlank()) "0" else "—",
                            transitionSpec = { fadeIn() togetherWith fadeOut() },
                            label = "calculator-result"
                        ) { result ->
                            Text(
                                text = result,
                                color = palette.accent,
                                fontSize = 34.sp,
                                fontWeight = FontWeight.Bold,
                                textAlign = TextAlign.End,
                                maxLines = 1
                            )
                        }
                    }
                }
            }

            Column(
                modifier = Modifier.weight(3.38f),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                val rows = listOf(
                    listOf("sin", "cos", "tan", "√", "^"),
                    listOf("log", "ln", "(", ")", "÷"),
                    listOf("7", "8", "9", "DEL", "×"),
                    listOf("4", "5", "6", "%", "−"),
                    listOf("1", "2", "3", "π", "+"),
                    listOf("±", "0", ".", "Ans", "=")
                )
                rows.forEach { row ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(1f),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        row.forEach { key ->
                            val isFunction = key in setOf("sin", "cos", "tan", "√", "^", "log", "ln", "(", ")")
                            val isOperator = key in setOf("÷", "×", "−", "+", "%", "π", "±", "Ans")
                            val isSpecial = key == "DEL"
                            val isEquals = key == "="
                            val brush = when {
                                isEquals -> Brush.linearGradient(listOf(Color(0xFF9B7AFF), Color(0xFF6950E8), Color(0xFF3E9CBA)))
                                isSpecial -> Brush.linearGradient(listOf(Color(0xFF4A294E), Color(0xFF34243F)))
                                isFunction -> Brush.linearGradient(listOf(palette.function, palette.function))
                                isOperator -> Brush.linearGradient(listOf(palette.operator, palette.key))
                                else -> Brush.linearGradient(listOf(palette.key, palette.key))
                            }
                            val keyTextColor = when {
                                isEquals || isSpecial -> Color.White
                                isFunction -> palette.accent
                                isOperator -> palette.accent
                                else -> palette.text
                            }
                            CalcKey(
                                label = key,
                                modifier = Modifier.weight(1f),
                                brush = brush,
                                textColor = keyTextColor,
                                fontSize = if (isFunction) 14.sp else if (key == "Ans") 13.sp else 19.sp,
                                bold = isEquals || isOperator || isSpecial,
                                onClick = { press(key) },
                                palette = palette
                            )
                        }
                    }
                }
            }

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(25.dp)
                    .padding(top = 7.dp),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    "SMART SCIENTIFIC ENGINE",
                    color = palette.muted.copy(alpha = 0.75f),
                    fontSize = 8.sp,
                    fontWeight = FontWeight.Bold,
                    letterSpacing = 2.3.sp
                )
            }
        }
    }

    if (historyOpen) {
        AlertDialog(
            onDismissRequest = { historyOpen = false },
            containerColor = palette.panel,
            title = {
                Text("Recent calculations", color = palette.text, fontWeight = FontWeight.Bold)
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    if (history.isEmpty()) {
                        Text("Your calculations will appear here.", color = palette.muted)
                    } else {
                        history.take(10).forEach { item ->
                            Text(
                                item,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .clickable {
                                        val part = item.substringBefore("   =   ")
                                        expression = part
                                        historyOpen = false
                                    }
                                    .padding(vertical = 5.dp),
                                color = palette.text,
                                fontSize = 13.sp
                            )
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { historyOpen = false }) {
                    Text("Close", color = palette.accent)
                }
            },
            dismissButton = {
                if (history.isNotEmpty()) {
                    TextButton(onClick = { history.clear() }) {
                        Text("Clear", color = palette.muted)
                    }
                }
            }
        )
    }
}

@Composable
private fun RoundHeaderButton(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    contentDescription: String,
    palette: CalcPalette,
    onClick: () -> Unit
) {
    Box(
        modifier = Modifier
            .padding(start = 8.dp)
            .clip(CircleShape)
            .background(palette.panel.copy(alpha = 0.9f))
            .border(1.dp, palette.panelBorder, CircleShape)
            .clickable(onClick = onClick)
            .padding(11.dp),
        contentAlignment = Alignment.Center
    ) {
        Icon(icon, contentDescription = contentDescription, tint = palette.text)
    }
}

@Composable
private fun MiniPill(
    text: String,
    palette: CalcPalette,
    selected: Boolean = false,
    onClick: () -> Unit
) {
    Box(
        modifier = Modifier
            .padding(start = 7.dp)
            .clip(CircleShape)
            .background(if (selected) palette.accentSoft else palette.panel.copy(alpha = 0.75f))
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 7.dp),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text,
            color = if (selected) palette.accent else palette.muted,
            fontSize = 9.sp,
            fontWeight = FontWeight.ExtraBold,
            letterSpacing = 1.sp
        )
    }
}

@Composable
private fun CalcKey(
    label: String,
    modifier: Modifier,
    brush: Brush,
    textColor: Color,
    fontSize: androidx.compose.ui.unit.TextUnit,
    bold: Boolean,
    onClick: () -> Unit,
    palette: CalcPalette
) {
    Box(
        modifier = modifier
            .fillMaxHeight()
            .clip(RoundedCornerShape(18.dp))
            .background(brush)
            .border(
                1.dp,
                if (label == "=") Color.White.copy(alpha = 0.18f) else palette.panelBorder.copy(alpha = 0.55f),
                RoundedCornerShape(18.dp)
            )
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center
    ) {
        Text(
            text = label,
            color = textColor,
            fontSize = fontSize,
            fontWeight = if (bold) FontWeight.Bold else FontWeight.SemiBold,
            textAlign = TextAlign.Center,
            maxLines = 1
        )
    }
}

private class ExpressionParser(
    private val source: String,
    private val answer: Double,
    private val degrees: Boolean
) {
    private var position = 0

    fun parse(): Double {
        val value = parseExpression()
        skipSpaces()
        require(position == source.length) { "Unexpected input" }
        require(value.isFinite()) { "Invalid result" }
        return value
    }

    private fun parseExpression(): Double {
        var value = parseTerm()
        while (true) {
            skipSpaces()
            value = when {
                eat('+') -> value + parseTerm()
                eat('-') -> value - parseTerm()
                else -> return value
            }
        }
    }

    private fun parseTerm(): Double {
        var value = parseUnary()
        while (true) {
            skipSpaces()
            when {
                eat('*') -> value *= parseUnary()
                eat('/') -> {
                    val divisor = parseUnary()
                    require(abs(divisor) > 1e-14) { "Division by zero" }
                    value /= divisor
                }
                startsPrimary() -> value *= parseUnary()
                else -> return value
            }
        }
    }

    private fun parseUnary(): Double {
        skipSpaces()
        return when {
            eat('+') -> parseUnary()
            eat('-') -> -parseUnary()
            else -> parsePower()
        }
    }

    private fun parsePower(): Double {
        val base = parsePostfix()
        skipSpaces()
        return if (eat('^')) base.pow(parseUnary()) else base
    }

    private fun parsePostfix(): Double {
        var value = parsePrimary()
        while (true) {
            skipSpaces()
            when {
                eat('%') -> value /= 100.0
                eat('!') -> {
                    require(value >= 0.0 && value <= 170.0 && value % 1.0 == 0.0) {
                        "Factorial is only defined here for whole numbers 0–170"
                    }
                    var result = 1.0
                    for (n in 2..value.toInt()) result *= n
                    value = result
                }
                else -> return value
            }
        }
    }

    private fun parsePrimary(): Double {
        skipSpaces()
        require(position < source.length) { "Incomplete expression" }

        if (eat('(')) {
            val value = parseExpression()
            skipSpaces()
            require(eat(')')) { "Missing closing parenthesis" }
            return value
        }

        val current = source[position]
        if (current.isDigit() || current == '.') return parseNumber()
        if (current == 'π') {
            position++
            return Math.PI
        }

        if (current.isLetter()) {
            val name = readIdentifier().lowercase(Locale.US)
            return when (name) {
                "pi" -> Math.PI
                "e" -> Math.E
                "ans" -> answer
                else -> parseFunction(name)
            }
        }
        throw IllegalArgumentException("Unexpected character")
    }

    private fun parseFunction(name: String): Double {
        skipSpaces()
        require(eat('(')) { "Function needs parentheses" }
        val value = parseExpression()
        skipSpaces()
        require(eat(')')) { "Missing function parenthesis" }
        val angle = if (degrees) value * Math.PI / 180.0 else value

        return when (name) {
            "sin" -> sin(angle)
            "cos" -> cos(angle)
            "tan" -> tan(angle)
            "sqrt" -> {
                require(value >= 0.0) { "Square root of a negative number" }
                sqrt(value)
            }
            "log" -> {
                require(value > 0.0) { "Logarithm needs a positive number" }
                log10(value)
            }
            "ln" -> {
                require(value > 0.0) { "Logarithm needs a positive number" }
                ln(value)
            }
            "abs" -> abs(value)
            else -> throw IllegalArgumentException("Unknown function")
        }
    }

    private fun parseNumber(): Double {
        val start = position
        var dotSeen = false
        while (position < source.length) {
            val c = source[position]
            if (c.isDigit()) {
                position++
            } else if (c == '.' && !dotSeen) {
                dotSeen = true
                position++
            } else {
                break
            }
        }
        return source.substring(start, position).toDoubleOrNull()
            ?: throw IllegalArgumentException("Invalid number")
    }

    private fun readIdentifier(): String {
        val start = position
        while (position < source.length &&
            (source[position].isLetter() || source[position] == 'π')
        ) {
            position++
        }
        return source.substring(start, position)
    }

    private fun startsPrimary(): Boolean {
        skipSpaces()
        if (position >= source.length) return false
        val c = source[position]
        return c == '(' || c == 'π' || c.isLetter() || c.isDigit() || c == '.'
    }

    private fun eat(char: Char): Boolean {
        if (position < source.length && source[position] == char) {
            position++
            return true
        }
        return false
    }

    private fun skipSpaces() {
        while (position < source.length && source[position].isWhitespace()) position++
    }
}

private fun formatNumber(value: Double): String {
    if (abs(value) < 1e-12) return "0"
    if (abs(value) >= 1e11 || abs(value) < 1e-8) {
        return String.format(Locale.US, "%.6g", value)
    }
    return String.format(Locale.US, "%.10f", value)
        .trimEnd('0')
        .trimEnd('.')
}
