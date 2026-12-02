package com.sadra.neonsquad;

import android.app.Activity;
import android.os.Bundle;
import android.view.MotionEvent;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.content.pm.ActivityInfo;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.Random;

public class MainActivity extends Activity {
    private GameView game;

    @Override
    public void onCreate(Bundle state) {
        super.onCreate(state);
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
        game = new GameView();
        setContentView(game);
    }

    @Override protected void onResume() {
        super.onResume();
        if (game != null) game.resumeLoop();
    }

    @Override protected void onPause() {
        if (game != null) game.pauseLoop();
        super.onPause();
    }

    private final class GameView extends SurfaceView implements SurfaceHolder.Callback, Runnable {
        private final SurfaceHolder holder;
        private Thread thread;
        private volatile boolean running = false;
        private final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Random random = new Random();
        private final ArrayList<Enemy> enemies = new ArrayList<>();
        private final ArrayList<Bullet> bullets = new ArrayList<>();

        private float w = 1, h = 1;
        private float playerX, playerY;
        private float ally1X, ally1Y, ally2X, ally2Y;
        private float moveX, moveY, aimX, aimY;
        private float joystickX, joystickY;
        private boolean joystickActive, firing;
        private float fireTimer, ally1Timer, ally2Timer, spawnTimer;
        private float shield = 100;
        private int score = 0;
        private int kills = 0;
        private int wave = 1;
        private boolean started = false;

        GameView() {
            super(MainActivity.this);
            holder = getHolder();
            holder.addCallback(this);
            setFocusable(true);
            p.setTypeface(Typeface.create("sans-serif", Typeface.NORMAL));
        }

        @Override public void surfaceCreated(SurfaceHolder surfaceHolder) {
            resumeLoop();
        }

        @Override public void surfaceChanged(SurfaceHolder surfaceHolder, int format, int width, int height) {
            w = Math.max(1, width);
            h = Math.max(1, height);
            if (!started) {
                playerX = w * 0.5f;
                playerY = h * 0.54f;
                ally1X = playerX - 70;
                ally1Y = playerY + 45;
                ally2X = playerX + 70;
                ally2Y = playerY + 45;
                aimX = w * 0.72f;
                aimY = h * 0.5f;
                started = true;
            }
        }

        @Override public void surfaceDestroyed(SurfaceHolder surfaceHolder) {
            pauseLoop();
        }

        void resumeLoop() {
            if (running) return;
            running = true;
            thread = new Thread(this, "NeonSquadLoop");
            thread.start();
        }

        void pauseLoop() {
            running = false;
            if (thread != null) {
                try { thread.join(500); } catch (InterruptedException ignored) { }
                thread = null;
            }
        }

        @Override public void run() {
            long last = System.nanoTime();
            while (running) {
                long now = System.nanoTime();
                float dt = Math.min(0.04f, (now - last) / 1_000_000_000f);
                last = now;
                update(dt);
                Canvas c = null;
                try {
                    if (holder.getSurface().isValid()) {
                        c = holder.lockCanvas();
                        if (c != null) {
                            w = c.getWidth();
                            h = c.getHeight();
                            drawGame(c);
                        }
                    }
                } catch (Exception ignored) {
                } finally {
                    if (c != null) {
                        try { holder.unlockCanvasAndPost(c); } catch (Exception ignored) { }
                    }
                }
                try { Thread.sleep(12); } catch (InterruptedException ignored) { }
            }
        }

        private void update(float dt) {
            if (!started || w < 2 || h < 2) return;

            float speed = Math.min(w, h) * 0.40f;
            playerX += moveX * speed * dt;
            playerY += moveY * speed * dt;
            playerX = clamp(playerX, 40, w - 40);
            playerY = clamp(playerY, 65, h - 55);

            ally1X += ((playerX - 78) - ally1X) * Math.min(1, dt * 3.2f);
            ally1Y += ((playerY + 46) - ally1Y) * Math.min(1, dt * 3.2f);
            ally2X += ((playerX + 78) - ally2X) * Math.min(1, dt * 3.2f);
            ally2Y += ((playerY + 46) - ally2Y) * Math.min(1, dt * 3.2f);

            spawnTimer -= dt;
            if (spawnTimer <= 0) {
                spawnEnemy();
                spawnTimer = Math.max(0.48f, 1.65f - wave * 0.055f);
            }

            fireTimer -= dt;
            ally1Timer -= dt;
            ally2Timer -= dt;
            if (firing && fireTimer <= 0) {
                float tx = aimX;
                float ty = aimY;
                Enemy target = nearestEnemy(playerX, playerY);
                if (target != null && distance(playerX, playerY, aimX, aimY) < Math.min(w, h) * 0.15f) {
                    tx = target.x; ty = target.y;
                }
                shoot(playerX, playerY, tx, ty, true);
                fireTimer = 0.16f;
            }

            Enemy t1 = nearestEnemy(ally1X, ally1Y);
            if (t1 != null && ally1Timer <= 0) {
                shoot(ally1X, ally1Y, t1.x, t1.y, false);
                ally1Timer = 0.48f;
            }
            Enemy t2 = nearestEnemy(ally2X, ally2Y);
            if (t2 != null && ally2Timer <= 0) {
                shoot(ally2X, ally2Y, t2.x, t2.y, false);
                ally2Timer = 0.52f;
            }

            for (Enemy e : enemies) {
                float tx = playerX, ty = playerY;
                float dPlayer = distance(e.x, e.y, playerX, playerY);
                float dA = distance(e.x, e.y, ally1X, ally1Y);
                float dB = distance(e.x, e.y, ally2X, ally2Y);
                if (dA < dPlayer && dA < dB) { tx = ally1X; ty = ally1Y; }
                else if (dB < dPlayer && dB < dA) { tx = ally2X; ty = ally2Y; }

                float dx = tx - e.x;
                float dy = ty - e.y;
                float len = Math.max(1, (float)Math.sqrt(dx * dx + dy * dy));
                float enemySpeed = Math.min(w, h) * (e.heavy ? 0.105f : 0.145f) * (1 + wave * 0.025f);
                e.x += dx / len * enemySpeed * dt;
                e.y += dy / len * enemySpeed * dt;
                e.phase += dt * 4.0f;

                if (len < 36) {
                    shield = Math.max(0, shield - dt * (e.heavy ? 10 : 6));
                }
            }

            Iterator<Bullet> bit = bullets.iterator();
            while (bit.hasNext()) {
                Bullet b = bit.next();
                b.x += b.vx * dt;
                b.y += b.vy * dt;
                b.life -= dt;
                boolean remove = b.life <= 0 || b.x < -30 || b.x > w + 30 || b.y < -30 || b.y > h + 30;
                if (!remove) {
                    Iterator<Enemy> eit = enemies.iterator();
                    while (eit.hasNext()) {
                        Enemy e = eit.next();
                        if (distance(b.x, b.y, e.x, e.y) < e.radius + 9) {
                            e.hp -= b.power;
                            remove = true;
                            if (e.hp <= 0) {
                                eit.remove();
                                kills++;
                                score += e.heavy ? 180 : 100;
                                wave = 1 + kills / 12;
                            }
                            break;
                        }
                    }
                }
                if (remove) bit.remove();
            }

            shield = Math.min(100, shield + dt * 1.8f);
        }

        private void spawnEnemy() {
            float edge = random.nextInt(4);
            float x, y;
            if (edge == 0) { x = random.nextFloat() * w; y = -24; }
            else if (edge == 1) { x = w + 24; y = random.nextFloat() * h; }
            else if (edge == 2) { x = random.nextFloat() * w; y = h + 24; }
            else { x = -24; y = random.nextFloat() * h; }
            boolean heavy = wave >= 4 && random.nextFloat() < Math.min(0.42f, 0.08f + wave * 0.012f);
            enemies.add(new Enemy(x, y, heavy ? 34 : 24, heavy ? 3 : 1, heavy));
        }

        private void shoot(float x, float y, float tx, float ty, boolean strong) {
            float dx = tx - x, dy = ty - y;
            float len = Math.max(1, (float)Math.sqrt(dx * dx + dy * dy));
            float speed = Math.min(w, h) * (strong ? 1.12f : 0.92f);
            bullets.add(new Bullet(x, y, dx / len * speed, dy / len * speed, strong ? 1.3f : 1.0f));
        }

        private Enemy nearestEnemy(float x, float y) {
            Enemy best = null;
            float bestD = Float.MAX_VALUE;
            for (Enemy e : enemies) {
                float d = distance(x, y, e.x, e.y);
                if (d < bestD) { bestD = d; best = e; }
            }
            return best;
        }

        private void drawGame(Canvas c) {
            float sw = c.getWidth(), sh = c.getHeight();
            p.setShader(new LinearGradient(0, 0, sw, sh, Color.rgb(9, 17, 34), Color.rgb(18, 30, 48), Shader.TileMode.CLAMP));
            c.drawRect(0, 0, sw, sh, p);
            p.setShader(null);

            // Futuristic arena floor.
            p.setColor(Color.rgb(27, 45, 59));
            c.drawRect(sw * 0.08f, sh * 0.08f, sw * 0.92f, sh * 0.92f, p);
            p.setColor(Color.rgb(39, 61, 72));
            for (int i = 0; i < 13; i++) {
                float x = sw * 0.1f + i * sw * 0.066f;
                c.drawLine(x, sh * 0.1f, x, sh * 0.9f, p);
            }
            for (int i = 0; i < 8; i++) {
                float y = sh * 0.12f + i * sh * 0.108f;
                c.drawLine(sw * 0.08f, y, sw * 0.92f, y, p);
            }

            // Cover blocks and glowing lane markings.
            p.setColor(Color.rgb(20, 34, 48));
            c.drawRoundRect(sw * 0.29f, sh * 0.28f, sw * 0.39f, sh * 0.35f, 12, 12, p);
            c.drawRoundRect(sw * 0.62f, sh * 0.64f, sw * 0.72f, sh * 0.72f, 12, 12, p);
            p.setColor(Color.rgb(28, 211, 207));
            p.setStrokeWidth(3);
            c.drawLine(sw * 0.12f, sh * 0.5f, sw * 0.22f, sh * 0.5f, p);
            c.drawLine(sw * 0.78f, sh * 0.5f, sw * 0.88f, sh * 0.5f, p);
            p.setStrokeWidth(1);

            // Edge lighting.
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(3);
            p.setColor(Color.argb(150, 25, 208, 220));
            c.drawRoundRect(sw * 0.08f, sh * 0.08f, sw * 0.92f, sh * 0.92f, 20, 20, p);
            p.setStyle(Paint.Style.FILL);

            for (Enemy e : enemies) drawEnemy(c, e);
            for (Bullet b : bullets) {
                p.setColor(Color.argb(65, 50, 230, 255));
                c.drawCircle(b.x, b.y, 13, p);
                p.setColor(Color.rgb(162, 255, 255));
                c.drawCircle(b.x, b.y, 4.2f, p);
            }

            drawAgent(c, ally1X, ally1Y, 0, Color.rgb(63, 206, 255));
            drawAgent(c, ally2X, ally2Y, 1, Color.rgb(183, 116, 255));
            drawAgent(c, playerX, playerY, 2, Color.rgb(89, 255, 183));
            drawHud(c, sw, sh);
            drawControls(c, sw, sh);
        }

        private void drawAgent(Canvas c, float x, float y, int type, int color) {
            p.setColor(Color.argb(65, 0, 0, 0));
            c.drawOval(x - 20, y + 15, x + 20, y + 24, p);
            p.setColor(Color.argb(90, Color.red(color), Color.green(color), Color.blue(color)));
            c.drawCircle(x, y, 27, p);
            p.setColor(Color.rgb(28, 44, 58));
            c.drawRoundRect(x - 14, y - 18, x + 14, y + 18, 8, 8, p);
            p.setColor(color);
            c.drawRoundRect(x - 13, y - 17, x + 13, y + 15, 7, 7, p);
            p.setColor(Color.rgb(15, 28, 42));
            c.drawRoundRect(x - 10, y - 12, x + 10, y - 4, 4, 4, p);
            p.setColor(Color.WHITE);
            c.drawCircle(x - 4, y - 8, 2, p);
            c.drawCircle(x + 4, y - 8, 2, p);
            p.setColor(Color.rgb(16, 29, 42));
            c.drawRoundRect(x - 19, y + 5, x + 19, y + 12, 3, 3, p);
            p.setColor(color);
            c.drawCircle(x, y + 22, 3, p);
            if (type == 2) {
                p.setStyle(Paint.Style.STROKE);
                p.setStrokeWidth(2);
                p.setColor(Color.argb(210, 115, 255, 203));
                c.drawCircle(x, y, 30, p);
                p.setStyle(Paint.Style.FILL);
            }
        }

        private void drawEnemy(Canvas c, Enemy e) {
            float bob = (float)Math.sin(e.phase) * 3;
            float r = e.radius;
            p.setColor(Color.argb(65, 255, 47, 86));
            c.drawCircle(e.x, e.y + bob, r + 10, p);
            p.setColor(e.heavy ? Color.rgb(91, 48, 77) : Color.rgb(54, 59, 83));
            c.drawRoundRect(e.x - r, e.y - r + bob, e.x + r, e.y + r + bob, 10, 10, p);
            p.setColor(e.heavy ? Color.rgb(255, 156, 74) : Color.rgb(255, 80, 119));
            c.drawRoundRect(e.x - r * 0.68f, e.y - r * 0.25f + bob, e.x + r * 0.68f, e.y + bob, 5, 5, p);
            p.setColor(Color.WHITE);
            c.drawCircle(e.x - 7, e.y - 5 + bob, 2.5f, p);
            c.drawCircle(e.x + 7, e.y - 5 + bob, 2.5f, p);
            if (e.heavy) {
                p.setColor(Color.argb(180, 255, 185, 87));
                c.drawCircle(e.x, e.y - r - 5 + bob, 5, p);
            }
        }

        private void drawHud(Canvas c, float sw, float sh) {
            p.setColor(Color.argb(205, 7, 13, 26));
            c.drawRoundRect(18, 14, 340, 82, 16, 16, p);
            p.setColor(Color.rgb(106, 255, 204));
            p.setTextSize(17);
            p.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
            c.drawText("NEON SQUAD", 34, 39, p);
            p.setColor(Color.WHITE);
            p.setTextSize(14);
            c.drawText("WAVE " + wave + "    SCORE " + score, 34, 64, p);

            float barX = sw - 236, barY = 26;
            p.setColor(Color.argb(205, 7, 13, 26));
            c.drawRoundRect(barX - 15, 14, sw - 18, 82, 14, 14, p);
            p.setColor(Color.rgb(178, 197, 211));
            p.setTextSize(12);
            c.drawText("SQUAD SHIELD", barX, 36, p);
            p.setColor(Color.rgb(33, 54, 69));
            c.drawRoundRect(barX, 47, sw - 36, 61, 7, 7, p);
            p.setColor(shield > 35 ? Color.rgb(47, 228, 166) : Color.rgb(255, 166, 68));
            c.drawRoundRect(barX, 47, barX + (sw - 36 - barX) * (shield / 100f), 61, 7, 7, p);
            p.setColor(Color.WHITE);
            p.setTextSize(10);
            c.drawText("TEAM  3/3", barX, 75, p);

            p.setTypeface(Typeface.create("sans-serif", Typeface.NORMAL));
            p.setColor(Color.argb(175, 221, 240, 248));
            p.setTextSize(11);
            c.drawText("MOVE  •  AIM & HOLD FIRE  •  SQUADMATES AUTO-COVER", sw * 0.31f, sh - 15, p);
        }

        private void drawControls(Canvas c, float sw, float sh) {
            float baseX = sw * 0.16f, baseY = sh * 0.77f;
            p.setColor(Color.argb(55, 180, 230, 255));
            c.drawCircle(baseX, baseY, 57, p);
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(2);
            p.setColor(Color.argb(140, 160, 230, 250));
            c.drawCircle(baseX, baseY, 57, p);
            p.setStyle(Paint.Style.FILL);
            float kx = baseX + moveX * 33, ky = baseY + moveY * 33;
            p.setColor(Color.argb(180, 67, 191, 212));
            c.drawCircle(kx, ky, 26, p);

            float bx = sw * 0.86f, by = sh * 0.76f;
            p.setColor(Color.argb(firing ? 120 : 65, 50, 235, 190));
            c.drawCircle(bx, by, 58, p);
            p.setStyle(Paint.Style.STROKE);
            p.setStrokeWidth(3);
            p.setColor(Color.argb(220, 92, 255, 207));
            c.drawCircle(bx, by, 58, p);
            p.setStyle(Paint.Style.FILL);
            p.setColor(Color.WHITE);
            p.setTextAlign(Paint.Align.CENTER);
            p.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
            p.setTextSize(15);
            c.drawText("FIRE", bx, by + 5, p);
            p.setTextAlign(Paint.Align.LEFT);
            p.setTypeface(Typeface.create("sans-serif", Typeface.NORMAL));
        }

        @Override public boolean onTouchEvent(MotionEvent event) {
            int action = event.getActionMasked();
            int index = event.getActionIndex();
            float x = event.getX(index), y = event.getY(index);
            float baseX = getWidth() * 0.16f, baseY = getHeight() * 0.77f;
            if (action == MotionEvent.ACTION_DOWN || action == MotionEvent.ACTION_POINTER_DOWN) {
                if (x < getWidth() * 0.43f && y > getHeight() * 0.45f) {
                    joystickActive = true;
                    updateJoystick(x, y, baseX, baseY);
                } else {
                    firing = true;
                    aimX = x;
                    aimY = y;
                }
                return true;
            }
            if (action == MotionEvent.ACTION_MOVE) {
                for (int i = 0; i < event.getPointerCount(); i++) {
                    float px = event.getX(i), py = event.getY(i);
                    if (joystickActive && px < getWidth() * 0.48f && py > getHeight() * 0.36f) {
                        updateJoystick(px, py, baseX, baseY);
                    } else if (px > getWidth() * 0.48f) {
                        aimX = px;
                        aimY = py;
                    }
                }
                return true;
            }
            if (action == MotionEvent.ACTION_UP || action == MotionEvent.ACTION_POINTER_UP || action == MotionEvent.ACTION_CANCEL) {
                if (x < getWidth() * 0.48f) {
                    joystickActive = false;
                    moveX = 0;
                    moveY = 0;
                } else {
                    firing = false;
                }
                return true;
            }
            return true;
        }

        private void updateJoystick(float x, float y, float bx, float by) {
            float dx = x - bx, dy = y - by;
            float len = Math.max(1, (float)Math.sqrt(dx * dx + dy * dy));
            float max = 54;
            moveX = dx / len * Math.min(1, len / max);
            moveY = dy / len * Math.min(1, len / max);
        }

        private float clamp(float v, float min, float max) { return Math.max(min, Math.min(max, v)); }
        private float distance(float x1, float y1, float x2, float y2) {
            float dx = x2 - x1, dy = y2 - y1;
            return (float)Math.sqrt(dx * dx + dy * dy);
        }

        private final class Enemy {
            float x, y, radius, hp, phase;
            boolean heavy;
            Enemy(float x, float y, float radius, float hp, boolean heavy) {
                this.x = x; this.y = y; this.radius = radius; this.hp = hp; this.heavy = heavy;
                phase = random.nextFloat() * 6.28f;
            }
        }

        private final class Bullet {
            float x, y, vx, vy, life = 1.35f, power;
            Bullet(float x, float y, float vx, float vy, float power) {
                this.x = x; this.y = y; this.vx = vx; this.vy = vy; this.power = power;
            }
        }
    }
}
