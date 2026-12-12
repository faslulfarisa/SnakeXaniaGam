/**
 * Core Snake Arcade Engine (State, Physics, Modes, Obstacles, Scoring, Fixed-Step Loop & Canvas Renderer).
 * Strictly separates logical game updates (20x20 grid) from screen-independent High-DPI canvas rendering.
 */

export const GRID_SIZE = 20;
export const NORMAL_FOOD_POINTS = 10;
export const BONUS_FOOD_POINTS = 30;
export const FOOD_PER_LEVEL = 5;
export const BONUS_DURATION_MS = 5000;
export const TIME_ATTACK_DURATION_MS = 60000;
export const MIN_INTERVAL_MS = 55;
export const MAX_FRAME_DELTA_MS = 100;

export const GAME_STATE = Object.freeze({
  HOME: 'HOME',
  READY: 'READY',
  RUNNING: 'RUNNING',
  PAUSED: 'PAUSED',
  GAME_OVER: 'GAME_OVER',
  VICTORY: 'VICTORY',
});

export const DIFFICULTY_CONFIG = Object.freeze({
  easy: { label: 'Easy', initialInterval: 180, stepReduction: 10 },
  normal: { label: 'Normal', initialInterval: 130, stepReduction: 8 },
  hard: { label: 'Hard', initialInterval: 85, stepReduction: 6 },
});

export const MODE_CONFIG = Object.freeze({
  classic: {
    label: 'Classic',
    description: 'Traditional arcade rules. Avoid walls and your own tail as speed rises.',
  },
  endless: {
    label: 'Endless',
    description: 'Pass through walls to wrap around to the opposite side. Only self-collision ends the run.',
  },
  challenge: {
    label: 'Challenge',
    description: 'Solid obstacles appear and intensify every level while guaranteeing playable routes.',
  },
  time_attack: {
    label: 'Time Attack',
    description: '60-second active countdown. Score as high as you can before time runs out.',
  },
});

const DIRECTION_VECTORS = Object.freeze({
  up: { x: 0, y: -1, name: 'up' },
  down: { x: 0, y: 1, name: 'down' },
  left: { x: -1, y: 0, name: 'left' },
  right: { x: 1, y: 0, name: 'right' },
});

function cellKey(x, y) {
  return `${x},${y}`;
}

export class SnakeGame {
  constructor({ canvas, callbacks = {} }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.callbacks = callbacks;

    this.state = GAME_STATE.HOME;
    this.mode = 'classic';
    this.difficulty = 'normal';
    this.theme = 'neon';
    this.showGrid = true;
    this.reducedMotion = false;

    // Logical game state (independent of canvas pixel dimensions)
    this.snake = [];
    this.direction = DIRECTION_VECTORS.right;
    this.directionQueue = [];
    this.normalFood = null;
    this.bonusFood = null;
    this.bonusTimeRemainingMs = 0;
    this.obstacles = [];

    this.score = 0;
    this.level = 1;
    this.normalFoodCount = 0;
    this.foodConsumed = 0;
    this.elapsedMs = 0;
    this.timeRemainingMs = TIME_ATTACK_DURATION_MS;
    this.currentIntervalMs = DIFFICULTY_CONFIG.normal.initialInterval;
    this.endReason = '';

    // Fixed-step animation loop state
    this.rafId = null;
    this.lastFrameTime = 0;
    this.moveAccumulator = 0;

    // Visual effects (purely cosmetic, never affect simulation timing)
    this.particles = [];
    this.floatingTexts = [];
    this.canvasCssSize = 320;
    this.palette = this.readPaletteFromCSS();

    this.loop = this.loop.bind(this);
  }

  setPresentationOptions({ theme, showGrid, reducedMotion }) {
    if (theme !== undefined) {
      this.theme = theme;
      this.palette = this.readPaletteFromCSS();
    }
    if (showGrid !== undefined) {
      this.showGrid = Boolean(showGrid);
    }
    if (reducedMotion !== undefined) {
      this.reducedMotion = Boolean(reducedMotion);
      if (this.reducedMotion) {
        this.particles = [];
        this.floatingTexts = [];
      }
    }
    this.render(performance.now());
  }

  readPaletteFromCSS() {
    const styles = window.getComputedStyle(document.documentElement);
    const get = (prop, fallback) => styles.getPropertyValue(prop).trim() || fallback;
    return {
      board: get('--bg-board', '#101E29'),
      gridLine: get('--grid-line', 'rgba(147, 164, 184, 0.09)'),
      snakeHead: get('--snake-head', '#A3FFB4'),
      snakeBody: get('--snake-body', '#42CE79'),
      snakeBodyAlt: get('--snake-body-alt', '#34B567'),
      snakeEye: get('--snake-eye', '#0B111B'),
      foodNormal: get('--food-normal', '#FF5263'),
      foodNormalShine: get('--food-normal-shine', '#FFB3BC'),
      foodBonus: get('--food-bonus', '#F5C542'),
      foodBonusGlow: get('--food-bonus-glow', 'rgba(245, 197, 66, 0.35)'),
      obstacleFill: get('--obstacle-fill', '#2B4055'),
      obstacleStroke: get('--obstacle-stroke', '#587592'),
      textPrimary: get('--text-primary', '#F1F5F9'),
    };
  }

  resize(cssSize) {
    const safeSize = Math.max(200, Math.floor(cssSize));
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.canvasCssSize = safeSize;
    this.canvas.width = Math.round(safeSize * dpr);
    this.canvas.height = Math.round(safeSize * dpr);
    this.canvas.style.width = `${safeSize}px`;
    this.canvas.style.height = `${safeSize}px`;
    if (this.ctx) {
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    this.render(performance.now());
  }

  /**
   * Prepare a brand-new game session in READY state, cleanly resetting all state and pending inputs.
   */
  prepareNewGame({ mode, difficulty }) {
    this.stopLoop();
    this.mode = MODE_CONFIG[mode] ? mode : 'classic';
    this.difficulty = DIFFICULTY_CONFIG[difficulty] ? difficulty : 'normal';

    const diffCfg = DIFFICULTY_CONFIG[this.difficulty];
    this.currentIntervalMs = diffCfg.initialInterval;

    // 3-segment starting snake centered on the 20x20 grid, facing right
    this.snake = [
      { x: 10, y: 10 },
      { x: 9, y: 10 },
      { x: 8, y: 10 },
    ];
    this.direction = DIRECTION_VECTORS.right;
    this.directionQueue = [];

    this.score = 0;
    this.level = 1;
    this.normalFoodCount = 0;
    this.foodConsumed = 0;
    this.elapsedMs = 0;
    this.timeRemainingMs = TIME_ATTACK_DURATION_MS;
    this.moveAccumulator = 0;
    this.endReason = '';

    this.obstacles = [];
    this.normalFood = null;
    this.bonusFood = null;
    this.bonusTimeRemainingMs = 0;
    this.particles = [];
    this.floatingTexts = [];

    if (this.mode === 'challenge') {
      this.generateObstaclesForLevel(1);
    }
    this.normalFood = this.spawnFoodCell();

    this.palette = this.readPaletteFromCSS();
    this.setState(GAME_STATE.READY);
    this.emitHudUpdate();
    this.startLoop();
  }

  startRunning() {
    if (this.state !== GAME_STATE.READY) return;
    this.moveAccumulator = 0;
    this.lastFrameTime = performance.now();
    this.setState(GAME_STATE.RUNNING);
    if (this.callbacks.onStart) {
      this.callbacks.onStart();
    }
    this.startLoop();
  }

  pause() {
    if (this.state !== GAME_STATE.RUNNING) return;
    this.setState(GAME_STATE.PAUSED);
    this.render(performance.now());
  }

  resume() {
    if (this.state !== GAME_STATE.PAUSED) return;
    this.lastFrameTime = performance.now();
    this.setState(GAME_STATE.RUNNING);
    this.startLoop();
  }

  returnHome() {
    this.stopLoop();
    this.directionQueue = [];
    this.setState(GAME_STATE.HOME);
  }

  setState(nextState) {
    if (this.state === nextState) return;
    this.state = nextState;
    if (this.callbacks.onStateChange) {
      this.callbacks.onStateChange(nextState, this.getSnapshot());
    }
  }

  /**
   * Queue a validated direction input.
   * Buffers up to 2 turns and strictly blocks 180-degree reversal or duplicate spam.
   */
  queueDirection(dirName) {
    const vector = DIRECTION_VECTORS[dirName];
    if (!vector) return false;

    if (this.state === GAME_STATE.READY) {
      // Prevent starting directly backward into the neck (left when facing right)
      if (vector.x === -this.direction.x && vector.y === -this.direction.y) {
        return false;
      }
      this.directionQueue = [vector];
      this.startRunning();
      return true;
    }

    if (this.state !== GAME_STATE.RUNNING) return false;
    if (this.directionQueue.length >= 2) return false;

    const referenceDir =
      this.directionQueue.length > 0
        ? this.directionQueue[this.directionQueue.length - 1]
        : this.direction;

    // Ignore identical direction or direct opposite reversal
    if (vector.x === referenceDir.x && vector.y === referenceDir.y) {
      return false;
    }
    if (vector.x === -referenceDir.x && vector.y === -referenceDir.y) {
      return false;
    }

    this.directionQueue.push(vector);
    return true;
  }

  startLoop() {
    if (this.rafId !== null) return;
    this.lastFrameTime = performance.now();
    this.rafId = window.requestAnimationFrame(this.loop);
  }

  stopLoop() {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  loop(timestamp) {
    this.rafId = null;

    if (this.state === GAME_STATE.HOME) {
      return;
    }

    const rawDelta = this.lastFrameTime > 0 ? timestamp - this.lastFrameTime : 0;
    this.lastFrameTime = timestamp;
    const dt = Math.max(0, Math.min(rawDelta, MAX_FRAME_DELTA_MS));

    this.update(dt);
    this.render(timestamp);

    // Keep animating smoothly during READY, RUNNING, and brief finish effects
    const hasVisualEffects = this.particles.length > 0 || this.floatingTexts.length > 0;
    if (
      this.state === GAME_STATE.RUNNING ||
      this.state === GAME_STATE.READY ||
      hasVisualEffects
    ) {
      this.rafId = window.requestAnimationFrame(this.loop);
    }
  }

  update(dt) {
    // Update purely visual particles & floating score labels
    if (this.particles.length > 0) {
      for (let i = this.particles.length - 1; i >= 0; i -= 1) {
        const p = this.particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          this.particles.splice(i, 1);
        } else {
          p.x += p.vx * (dt / 1000);
          p.y += p.vy * (dt / 1000);
        }
      }
    }

    if (this.floatingTexts.length > 0) {
      for (let i = this.floatingTexts.length - 1; i >= 0; i -= 1) {
        const ft = this.floatingTexts[i];
        ft.life -= dt;
        if (ft.life <= 0) {
          this.floatingTexts.splice(i, 1);
        } else {
          ft.y -= 26 * (dt / 1000);
        }
      }
    }

    // Freeze simulation timers, countdown, bonus food expiration, and movement whenever not RUNNING
    if (this.state !== GAME_STATE.RUNNING) {
      return;
    }

    this.elapsedMs += dt;

    // Time Attack active countdown
    if (this.mode === 'time_attack') {
      this.timeRemainingMs = Math.max(0, this.timeRemainingMs - dt);
      if (this.timeRemainingMs <= 0) {
        this.finishGame('time');
        return;
      }
    }

    // Active-gameplay Golden Bonus Food expiration (5s)
    if (this.bonusFood) {
      this.bonusTimeRemainingMs -= dt;
      if (this.bonusTimeRemainingMs <= 0) {
        this.bonusFood = null;
        this.bonusTimeRemainingMs = 0;
      }
    }

    // Fixed-step movement accumulator (capped to 1 step per frame to avoid bursts)
    this.moveAccumulator += dt;
    if (this.moveAccumulator >= this.currentIntervalMs) {
      this.moveAccumulator = this.moveAccumulator % this.currentIntervalMs;
      this.stepSimulation();
    }

    this.emitHudUpdate();
  }

  stepSimulation() {
    if (this.directionQueue.length > 0) {
      this.direction = this.directionQueue.shift();
    }

    const head = this.snake[0];
    let nextX = head.x + this.direction.x;
    let nextY = head.y + this.direction.y;

    // Wall handling by game mode
    if (this.mode === 'endless') {
      nextX = (nextX + GRID_SIZE) % GRID_SIZE;
      nextY = (nextY + GRID_SIZE) % GRID_SIZE;
    } else if (nextX < 0 || nextX >= GRID_SIZE || nextY < 0 || nextY >= GRID_SIZE) {
      this.finishGame('wall');
      return;
    }

    // Obstacle collision (Challenge Mode)
    if (this.obstacles.some((obs) => obs.x === nextX && obs.y === nextY)) {
      this.finishGame('obstacle');
      return;
    }

    const willEatNormal =
      this.normalFood !== null &&
      this.normalFood.x === nextX &&
      this.normalFood.y === nextY;

    const willEatBonus =
      this.bonusFood !== null &&
      this.bonusFood.x === nextX &&
      this.bonusFood.y === nextY;

    // Self-collision: if NOT growing this tick, moving into the tail's vacated cell is legal
    const collisionSegments = willEatNormal
      ? this.snake
      : this.snake.slice(0, this.snake.length - 1);

    if (collisionSegments.some((seg) => seg.x === nextX && seg.y === nextY)) {
      this.finishGame('self');
      return;
    }

    // Advance snake
    this.snake.unshift({ x: nextX, y: nextY });
    if (!willEatNormal) {
      this.snake.pop();
    }

    // Handle golden bonus food consumption (+30 pts, does not replace normal food)
    if (willEatBonus) {
      this.score += BONUS_FOOD_POINTS;
      this.foodConsumed += 1;
      this.bonusFood = null;
      this.bonusTimeRemainingMs = 0;
      this.spawnConsumeEffect(nextX, nextY, this.palette.foodBonus, `+${BONUS_FOOD_POINTS}`);
      if (this.callbacks.onBonusEat) {
        this.callbacks.onBonusEat(this.getSnapshot());
      }
    }

    // Handle normal food consumption (+10 pts, +1 length)
    if (willEatNormal) {
      this.score += NORMAL_FOOD_POINTS;
      this.normalFoodCount += 1;
      this.foodConsumed += 1;
      this.spawnConsumeEffect(nextX, nextY, this.palette.foodNormal, `+${NORMAL_FOOD_POINTS}`);

      // Check victory condition: all playable cells occupied by snake
      const totalPlayableCells = GRID_SIZE * GRID_SIZE - this.obstacles.length;
      if (this.snake.length >= totalPlayableCells) {
        this.normalFood = null;
        this.bonusFood = null;
        this.bonusTimeRemainingMs = 0;
        this.emitHudUpdate();
        this.setState(GAME_STATE.VICTORY);
        if (this.callbacks.onVictory) {
          this.callbacks.onVictory(this.getSnapshot());
        }
        return;
      }

      // Level & speed progression after every 5 normal food items
      const previousLevel = this.level;
      const computedLevel = 1 + Math.floor(this.normalFoodCount / FOOD_PER_LEVEL);
      let leveledUp = false;

      if (computedLevel > previousLevel) {
        this.level = computedLevel;
        leveledUp = true;
        this.updateSpeedForLevel();

        if (this.mode === 'challenge') {
          this.generateObstaclesForLevel(this.level);
        }
      }

      // Respawn normal food (must never overlap snake, obstacles, or bonus food)
      this.normalFood = this.spawnFoodCell();
      if (!this.normalFood) {
        this.emitHudUpdate();
        this.setState(GAME_STATE.VICTORY);
        if (this.callbacks.onVictory) {
          this.callbacks.onVictory(this.getSnapshot());
        }
        return;
      }

      // Spawn Golden Bonus Food after every 5 normal food items (without replacing normal food)
      if (leveledUp) {
        const bonusCell = this.spawnFoodCell();
        if (bonusCell) {
          this.bonusFood = bonusCell;
          this.bonusTimeRemainingMs = BONUS_DURATION_MS;
        }
      }

      if (this.callbacks.onEat) {
        this.callbacks.onEat(this.getSnapshot(), leveledUp);
      }
      if (leveledUp && this.callbacks.onLevelUp) {
        this.callbacks.onLevelUp(this.level, this.getSnapshot());
      }
    }
  }

  updateSpeedForLevel() {
    const diffCfg = DIFFICULTY_CONFIG[this.difficulty];
    const reduction = (this.level - 1) * diffCfg.stepReduction;
    this.currentIntervalMs = Math.max(
      MIN_INTERVAL_MS,
      diffCfg.initialInterval - reduction
    );
  }

  finishGame(reason) {
    this.endReason = reason;
    this.emitHudUpdate();
    this.setState(GAME_STATE.GAME_OVER);
    if (this.callbacks.onGameOver) {
      this.callbacks.onGameOver(reason, this.getSnapshot());
    }
  }

  /**
   * Collects all empty cells that do not overlap snake, obstacles, normalFood, or bonusFood.
   */
  getAvailableCells() {
    const occupied = new Set();
    for (const seg of this.snake) occupied.add(cellKey(seg.x, seg.y));
    for (const obs of this.obstacles) occupied.add(cellKey(obs.x, obs.y));
    if (this.normalFood) occupied.add(cellKey(this.normalFood.x, this.normalFood.y));
    if (this.bonusFood) occupied.add(cellKey(this.bonusFood.x, this.bonusFood.y));

    const free = [];
    for (let y = 0; y < GRID_SIZE; y += 1) {
      for (let x = 0; x < GRID_SIZE; x += 1) {
        if (!occupied.has(cellKey(x, y))) {
          free.push({ x, y });
        }
      }
    }
    return free;
  }

  spawnFoodCell() {
    const free = this.getAvailableCells();
    if (free.length === 0) return null;
    const index = Math.floor(Math.random() * free.length);
    return free[index];
  }

  /**
   * Challenge Mode progressive obstacle placement.
   * Ensures obstacles never overlap snake/food, never block the snake's immediate forward path,
   * and preserves full connectivity (BFS flood-fill) with no dead-end 1-exit traps.
   */
  generateObstaclesForLevel(level) {
    const targetCount = Math.min(28, 4 + (level - 1) * 3);
    const needed = targetCount - this.obstacles.length;
    if (needed <= 0) return;

    const head = this.snake[0];
    const forbidden = new Set();

    // Protect entire snake & a 1-cell halo around the head
    for (const seg of this.snake) {
      forbidden.add(cellKey(seg.x, seg.y));
    }
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const fx = head.x + dx;
        const fy = head.y + dy;
        if (fx >= 0 && fx < GRID_SIZE && fy >= 0 && fy < GRID_SIZE) {
          forbidden.add(cellKey(fx, fy));
        }
      }
    }
    // Protect 5 cells directly ahead of the snake's current heading
    for (let step = 1; step <= 5; step += 1) {
      const fx = head.x + this.direction.x * step;
      const fy = head.y + this.direction.y * step;
      if (fx >= 0 && fx < GRID_SIZE && fy >= 0 && fy < GRID_SIZE) {
        forbidden.add(cellKey(fx, fy));
      }
    }

    if (this.normalFood) forbidden.add(cellKey(this.normalFood.x, this.normalFood.y));
    if (this.bonusFood) forbidden.add(cellKey(this.bonusFood.x, this.bonusFood.y));

    const existingSet = new Set(this.obstacles.map((o) => cellKey(o.x, o.y)));

    // Candidate cells (keep border edges mostly open so players always have escape lanes)
    const candidates = [];
    for (let y = 1; y < GRID_SIZE - 1; y += 1) {
      for (let x = 1; x < GRID_SIZE - 1; x += 1) {
        const k = cellKey(x, y);
        if (!forbidden.has(k) && !existingSet.has(k)) {
          candidates.push({ x, y });
        }
      }
    }

    // Fisher-Yates shuffle
    for (let i = candidates.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = candidates[i];
      candidates[i] = candidates[j];
      candidates[j] = tmp;
    }

    let added = 0;
    for (const cell of candidates) {
      if (added >= needed) break;
      const key = cellKey(cell.x, cell.y);
      existingSet.add(key);

      if (this.isBoardPlayable(existingSet, head)) {
        this.obstacles.push(cell);
        added += 1;
      } else {
        existingSet.delete(key);
      }
    }
  }

  /**
   * Validates via BFS that all non-obstacle cells remain connected from the snake head
   * and that no playable cell becomes a 1-exit dead end.
   */
  isBoardPlayable(obstacleSet, startCell) {
    const totalOpen = GRID_SIZE * GRID_SIZE - obstacleSet.size;
    if (totalOpen <= this.snake.length + 4) return false;

    const visited = new Set();
    const queue = [startCell];
    visited.add(cellKey(startCell.x, startCell.y));

    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];

    let headIdx = 0;
    while (headIdx < queue.length) {
      const curr = queue[headIdx];
      headIdx += 1;

      let openNeighbors = 0;
      for (const [dx, dy] of dirs) {
        const nx = curr.x + dx;
        const ny = curr.y + dy;
        if (nx < 0 || nx >= GRID_SIZE || ny < 0 || ny >= GRID_SIZE) continue;
        const nk = cellKey(nx, ny);
        if (obstacleSet.has(nk)) continue;
        openNeighbors += 1;
        if (!visited.has(nk)) {
          visited.add(nk);
          queue.push({ x: nx, y: ny });
        }
      }

      // Reject layouts that introduce 1-exit cul-de-sacs
      if (openNeighbors < 2) {
        return false;
      }
    }

    return visited.size === totalOpen;
  }

  spawnConsumeEffect(gridX, gridY, color, label) {
    if (this.reducedMotion) return;
    const cellSize = this.canvasCssSize / GRID_SIZE;
    const cx = (gridX + 0.5) * cellSize;
    const cy = (gridY + 0.5) * cellSize;

    const count = 8;
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.35;
      const speed = 42 + Math.random() * 58;
      this.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: 2 + Math.random() * 2,
        color,
        life: 320,
        maxLife: 320,
      });
    }

    this.floatingTexts.push({
      x: cx,
      y: cy - 4,
      text: label,
      color,
      life: 520,
      maxLife: 520,
    });
  }

  getSnapshot() {
    return {
      state: this.state,
      mode: this.mode,
      difficulty: this.difficulty,
      score: this.score,
      level: this.level,
      foodConsumed: this.foodConsumed,
      normalFoodCount: this.normalFoodCount,
      elapsedMs: this.elapsedMs,
      timeRemainingMs: this.timeRemainingMs,
      bonusActive: this.bonusFood !== null,
      bonusTimeRemainingMs: this.bonusTimeRemainingMs,
      bonusDurationMs: BONUS_DURATION_MS,
      currentIntervalMs: this.currentIntervalMs,
      endReason: this.endReason,
    };
  }

  emitHudUpdate() {
    if (this.callbacks.onHudUpdate) {
      this.callbacks.onHudUpdate(this.getSnapshot());
    }
  }

  /* ========================================================================
     Canvas Rendering (Decoupled from Simulation Updates)
     ======================================================================== */

  render(now = performance.now()) {
    const ctx = this.ctx;
    if (!ctx) return;

    const size = this.canvasCssSize;
    const cell = size / GRID_SIZE;
    const isRetro = this.theme === 'retro';
    const pal = this.palette;

    // 1. Clear & fill game board
    ctx.fillStyle = pal.board;
    ctx.fillRect(0, 0, size, size);

    // 2. Subtle grid lines (when enabled)
    if (this.showGrid) {
      ctx.strokeStyle = pal.gridLine;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 1; i < GRID_SIZE; i += 1) {
        const pos = Math.round(i * cell) + 0.5;
        ctx.moveTo(pos, 0);
        ctx.lineTo(pos, size);
        ctx.moveTo(0, pos);
        ctx.lineTo(size, pos);
      }
      ctx.stroke();
    }

    // 3. Challenge Mode obstacles (chamfered cross-hatched blocks for non-hue distinction)
    for (const obs of this.obstacles) {
      this.drawObstacle(ctx, obs.x * cell, obs.y * cell, cell, isRetro, pal);
    }

    // 4. Normal Food (apple/circle with highlight + stem, or pixel diamond in Retro)
    if (this.normalFood) {
      this.drawNormalFood(
        ctx,
        this.normalFood.x * cell,
        this.normalFood.y * cell,
        cell,
        isRetro,
        pal
      );
    }

    // 5. Golden Bonus Food (pulsing 4-point star + radial countdown arc)
    if (this.bonusFood) {
      this.drawBonusFood(
        ctx,
        this.bonusFood.x * cell,
        this.bonusFood.y * cell,
        cell,
        isRetro,
        pal,
        now
      );
    }

    // 6. Snake body & head
    this.drawSnake(ctx, cell, isRetro, pal);

    // 7. Lightweight consume particles & floating score popups
    if (!this.reducedMotion) {
      this.drawEffects(ctx);
    }
  }

  drawObstacle(ctx, x, y, cell, isRetro, pal) {
    const pad = Math.max(1.5, cell * 0.08);
    const w = cell - pad * 2;
    const ox = x + pad;
    const oy = y + pad;

    ctx.fillStyle = pal.obstacleFill;
    ctx.strokeStyle = pal.obstacleStroke;
    ctx.lineWidth = Math.max(1.2, cell * 0.07);

    if (isRetro) {
      ctx.fillRect(ox, oy, w, w);
      ctx.strokeRect(ox, oy, w, w);
    } else {
      this.fillRoundedRect(ctx, ox, oy, w, w, Math.max(3, cell * 0.16));
      ctx.stroke();
    }

    // Diagonal hatch mark so obstacles are clearly identifiable without relying on color alone
    ctx.beginPath();
    ctx.moveTo(ox + w * 0.25, oy + w * 0.25);
    ctx.lineTo(ox + w * 0.75, oy + w * 0.75);
    ctx.moveTo(ox + w * 0.75, oy + w * 0.25);
    ctx.lineTo(ox + w * 0.25, oy + w * 0.75);
    ctx.stroke();
  }

  drawNormalFood(ctx, x, y, cell, isRetro, pal) {
    const cx = x + cell / 2;
    const cy = y + cell / 2;

    if (isRetro) {
      // Classic LCD pixel diamond food
      const r = cell * 0.34;
      ctx.fillStyle = pal.foodNormal;
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r, cy);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = pal.board;
      const inner = r * 0.36;
      ctx.fillRect(cx - inner / 2, cy - inner / 2, inner, inner);
      return;
    }

    const r = cell * 0.34;
    ctx.save();
    if (this.theme === 'neon') {
      ctx.shadowColor = pal.foodNormal;
      ctx.shadowBlur = 8;
    }
    ctx.fillStyle = pal.foodNormal;
    ctx.beginPath();
    ctx.arc(cx, cy + cell * 0.03, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Highlight dot & crisp stem leaf
    ctx.fillStyle = pal.foodNormalShine;
    ctx.beginPath();
    ctx.arc(cx - r * 0.32, cy - r * 0.22, Math.max(1.5, r * 0.24), 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = pal.snakeBody;
    ctx.beginPath();
    ctx.ellipse(
      cx + r * 0.15,
      cy - r * 0.92,
      r * 0.32,
      r * 0.16,
      -0.45,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  drawBonusFood(ctx, x, y, cell, isRetro, pal, now) {
    const cx = x + cell / 2;
    const cy = y + cell / 2;
    const pulse = this.reducedMotion ? 1 : 0.92 + 0.14 * Math.sin(now / 130);
    const outerR = cell * 0.38 * pulse;
    const innerR = outerR * 0.44;
    const progress = Math.max(0, this.bonusTimeRemainingMs / BONUS_DURATION_MS);

    // Radial countdown ring around golden bonus food
    ctx.save();
    ctx.strokeStyle = pal.foodBonus;
    ctx.lineWidth = Math.max(1.5, cell * 0.08);
    ctx.beginPath();
    ctx.arc(
      cx,
      cy,
      cell * 0.44,
      -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * progress
    );
    ctx.stroke();

    // 4-point star shape (distinct silhouette from round normal food)
    if (this.theme === 'neon') {
      ctx.shadowColor = pal.foodBonus;
      ctx.shadowBlur = 10;
    }
    ctx.fillStyle = pal.foodBonus;
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = (Math.PI / 4) * i - Math.PI / 2;
      const px = cx + Math.cos(angle) * r;
      const py = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();

    if (isRetro) {
      ctx.strokeStyle = pal.snakeHead;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.restore();
  }

  drawSnake(ctx, cell, isRetro, pal) {
    const len = this.snake.length;
    if (len === 0) return;

    // Draw tail to head so head renders cleanly on top
    for (let i = len - 1; i >= 0; i -= 1) {
      const seg = this.snake[i];
      const isHead = i === 0;
      const isTail = i === len - 1;

      const inset = isHead
        ? Math.max(1, cell * 0.06)
        : isTail
          ? Math.max(2, cell * 0.15)
          : Math.max(1.2, cell * 0.09);

      const x = seg.x * cell + inset;
      const y = seg.y * cell + inset;
      const w = cell - inset * 2;
      const radius = isRetro ? 0 : Math.max(3, cell * (isHead ? 0.28 : 0.22));

      ctx.save();
      if (isHead) {
        if (this.theme === 'neon') {
          ctx.shadowColor = pal.snakeHead;
          ctx.shadowBlur = 8;
        }
        ctx.fillStyle = pal.snakeHead;
      } else {
        ctx.fillStyle = i % 2 === 0 ? pal.snakeBody : pal.snakeBodyAlt;
      }

      if (isRetro) {
        ctx.fillRect(x, y, w, w);
        if (!isHead) {
          ctx.strokeStyle = pal.board;
          ctx.lineWidth = 1;
          ctx.strokeRect(x, y, w, w);
        }
      } else {
        this.fillRoundedRect(ctx, x, y, w, w, radius);
      }
      ctx.restore();

      if (isHead) {
        this.drawSnakeEyes(ctx, seg.x * cell, seg.y * cell, cell, pal);
      }
    }
  }

  drawSnakeEyes(ctx, cellX, cellY, cell, pal) {
    const dir = this.direction;
    const eyeRadius = Math.max(1.4, cell * 0.085);
    const forward = cell * 0.22;
    const spread = cell * 0.19;
    const cx = cellX + cell / 2;
    const cy = cellY + cell / 2;

    let e1x;
    let e1y;
    let e2x;
    let e2y;

    if (dir.x !== 0) {
      e1x = cx + dir.x * forward;
      e2x = cx + dir.x * forward;
      e1y = cy - spread;
      e2y = cy + spread;
    } else {
      e1x = cx - spread;
      e2x = cx + spread;
      e1y = cy + dir.y * forward;
      e2y = cy + dir.y * forward;
    }

    ctx.fillStyle = pal.snakeEye;
    ctx.beginPath();
    ctx.arc(e1x, e1y, eyeRadius, 0, Math.PI * 2);
    ctx.arc(e2x, e2y, eyeRadius, 0, Math.PI * 2);
    ctx.fill();
  }

  drawEffects(ctx) {
    for (const p of this.particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    for (const ft of this.floatingTexts) {
      const alpha = Math.max(0, ft.life / ft.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = ft.color;
      ctx.font = '700 13px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }
  }

  fillRoundedRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
    ctx.fill();
  }

  destroy() {
    this.stopLoop();
  }
}
