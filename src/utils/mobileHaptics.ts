/**
 * Lightweight tactile haptic feedback helper for mobile touch interactions.
 * Safely no-ops on desktop browsers or devices without Vibration API.
 */
export type MobileHapticKind = 'tap' | 'add' | 'success' | 'error';

export function triggerMobileTapFeedback(kind: MobileHapticKind = 'tap'): void {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
      return;
    }
    switch (kind) {
      case 'tap':
        navigator.vibrate(10);
        break;
      case 'add':
        navigator.vibrate([16, 24, 16]);
        break;
      case 'success':
        navigator.vibrate([20, 35, 35]);
        break;
      case 'error':
        navigator.vibrate([35, 30, 35]);
        break;
    }
  } catch {
    // Ignore vibration errors on unsupported or restricted browsers
  }
}
