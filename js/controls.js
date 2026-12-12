/**
 * Unified input controller for desktop keyboard, touch swipe gestures, and on-screen directional pad.
 */

const KEY_TO_DIRECTION = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
};

const SCROLL_GUARD_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
]);

const SWIPE_THRESHOLD_PX = 26;

export class ControlsManager {
  constructor({
    boardElement,
    dpadElement,
    isGameplayActive,
    isModalOpen,
    onDirection,
    onPauseToggle,
    onEscape,
    onEnter,
    onFirstInteraction,
  }) {
    this.boardElement = boardElement;
    this.dpadElement = dpadElement;
    this.isGameplayActive = isGameplayActive;
    this.isModalOpen = isModalOpen;
    this.onDirection = onDirection;
    this.onPauseToggle = onPauseToggle;
    this.onEscape = onEscape;
    this.onEnter = onEnter;
    this.onFirstInteraction = onFirstInteraction;

    this.touchStartX = null;
    this.touchStartY = null;
    this.activeTouchId = null;

    this.handleKeyDown = this.handleKeyDown.bind(this);
    this.handleTouchStart = this.handleTouchStart.bind(this);
    this.handleTouchMove = this.handleTouchMove.bind(this);
    this.handleTouchEnd = this.handleTouchEnd.bind(this);
    this.handleDpadPointerDown = this.handleDpadPointerDown.bind(this);
    this.handleDpadPointerUp = this.handleDpadPointerUp.bind(this);

    this.bind();
  }

  bind() {
    window.addEventListener('keydown', this.handleKeyDown);

    if (this.boardElement) {
      this.boardElement.addEventListener('touchstart', this.handleTouchStart, {
        passive: false,
      });
      this.boardElement.addEventListener('touchmove', this.handleTouchMove, {
        passive: false,
      });
      this.boardElement.addEventListener('touchend', this.handleTouchEnd, {
        passive: true,
      });
      this.boardElement.addEventListener('touchcancel', this.handleTouchEnd, {
        passive: true,
      });
    }

    if (this.dpadElement) {
      const buttons = this.dpadElement.querySelectorAll('[data-dir]');
      buttons.forEach((btn) => {
        btn.addEventListener('pointerdown', this.handleDpadPointerDown);
        btn.addEventListener('pointerup', this.handleDpadPointerUp);
        btn.addEventListener('pointercancel', this.handleDpadPointerUp);
        btn.addEventListener('pointerleave', this.handleDpadPointerUp);
      });
    }
  }

  destroy() {
    window.removeEventListener('keydown', this.handleKeyDown);

    if (this.boardElement) {
      this.boardElement.removeEventListener('touchstart', this.handleTouchStart);
      this.boardElement.removeEventListener('touchmove', this.handleTouchMove);
      this.boardElement.removeEventListener('touchend', this.handleTouchEnd);
      this.boardElement.removeEventListener('touchcancel', this.handleTouchEnd);
    }

    if (this.dpadElement) {
      const buttons = this.dpadElement.querySelectorAll('[data-dir]');
      buttons.forEach((btn) => {
        btn.removeEventListener('pointerdown', this.handleDpadPointerDown);
        btn.removeEventListener('pointerup', this.handleDpadPointerUp);
        btn.removeEventListener('pointercancel', this.handleDpadPointerUp);
        btn.removeEventListener('pointerleave', this.handleDpadPointerUp);
      });
    }
  }

  isEditableTarget(target) {
    if (!target || !(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return (
      tag === 'INPUT' ||
      tag === 'TEXTAREA' ||
      tag === 'SELECT' ||
      target.isContentEditable
    );
  }

  handleKeyDown(event) {
    if (this.onFirstInteraction) {
      this.onFirstInteraction();
    }

    const code = event.code;

    // Escape always handles closing active overlays or pausing gameplay
    if (code === 'Escape') {
      event.preventDefault();
      if (this.onEscape) this.onEscape();
      return;
    }

    // Do not hijack keys while a modal/menu is open or typing in an input
    if (this.isModalOpen && this.isModalOpen()) {
      return;
    }
    if (this.isEditableTarget(event.target)) {
      return;
    }

    const gameplayActive = this.isGameplayActive ? this.isGameplayActive() : false;

    if (gameplayActive && SCROLL_GUARD_KEYS.has(code)) {
      event.preventDefault();
    }

    const direction = KEY_TO_DIRECTION[code];
    if (direction && gameplayActive) {
      if (this.onDirection) {
        this.onDirection(direction);
      }
      return;
    }

    if (code === 'Space' && gameplayActive) {
      if (event.repeat) return;
      if (this.onPauseToggle) {
        this.onPauseToggle();
      }
      return;
    }

    if (code === 'Enter') {
      if (event.repeat) return;
      // If user explicitly focused a different button (e.g., Settings or Return to Home),
      // let native button activation handle it so we don't double-fire.
      const activeEl = document.activeElement;
      if (activeEl instanceof HTMLButtonElement) {
        return;
      }
      if (this.onEnter) {
        const handled = this.onEnter();
        if (handled) {
          event.preventDefault();
        }
      }
    }
  }

  handleTouchStart(event) {
    if (this.onFirstInteraction) {
      this.onFirstInteraction();
    }
    if (this.isModalOpen && this.isModalOpen()) return;
    if (!this.isGameplayActive || !this.isGameplayActive()) return;
    if (event.changedTouches.length === 0) return;

    // Don't swallow taps on overlay buttons inside board frame
    if (event.target instanceof Element && event.target.closest('button')) {
      return;
    }

    const touch = event.changedTouches[0];
    this.activeTouchId = touch.identifier;
    this.touchStartX = touch.clientX;
    this.touchStartY = touch.clientY;
    event.preventDefault();
  }

  handleTouchMove(event) {
    if (this.activeTouchId === null) return;
    if (!this.isGameplayActive || !this.isGameplayActive()) return;

    let trackedTouch = null;
    for (let i = 0; i < event.changedTouches.length; i += 1) {
      if (event.changedTouches[i].identifier === this.activeTouchId) {
        trackedTouch = event.changedTouches[i];
        break;
      }
    }
    if (!trackedTouch || this.touchStartX === null || this.touchStartY === null) {
      return;
    }

    // Prevent browser scrolling & pull-to-refresh inside the board during gameplay
    event.preventDefault();

    const dx = trackedTouch.clientX - this.touchStartX;
    const dy = trackedTouch.clientY - this.touchStartY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (Math.max(absX, absY) < SWIPE_THRESHOLD_PX) {
      return;
    }

    let direction;
    if (absX > absY) {
      direction = dx > 0 ? 'right' : 'left';
    } else {
      direction = dy > 0 ? 'down' : 'up';
    }

    // Reset origin for responsive continuous multi-turn swipes
    this.touchStartX = trackedTouch.clientX;
    this.touchStartY = trackedTouch.clientY;

    if (this.onDirection) {
      this.onDirection(direction);
    }
  }

  handleTouchEnd(event) {
    if (this.activeTouchId === null) return;
    for (let i = 0; i < event.changedTouches.length; i += 1) {
      if (event.changedTouches[i].identifier === this.activeTouchId) {
        this.activeTouchId = null;
        this.touchStartX = null;
        this.touchStartY = null;
        break;
      }
    }
  }

  handleDpadPointerDown(event) {
    event.preventDefault();
    if (this.onFirstInteraction) {
      this.onFirstInteraction();
    }
    const btn = event.currentTarget;
    if (!(btn instanceof HTMLElement)) return;
    const dir = btn.dataset.dir;
    if (!dir) return;

    btn.classList.add('is-pressed');
    if (this.onDirection) {
      this.onDirection(dir);
    }
  }

  handleDpadPointerUp(event) {
    const btn = event.currentTarget;
    if (btn instanceof HTMLElement) {
      btn.classList.remove('is-pressed');
    }
  }
}
