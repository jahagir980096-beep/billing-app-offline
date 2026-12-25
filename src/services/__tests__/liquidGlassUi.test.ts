import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_USER_PREFERENCES } from '../security';

const ROOT = process.cwd();
const CSS_PATH = path.join(ROOT, 'src', 'index.css');
const PKG_PATH = path.join(ROOT, 'package.json');
const APP_PATH = path.join(ROOT, 'src', 'App.tsx');
const SETTINGS_PATH = path.join(ROOT, 'src', 'components', 'SettingsView.tsx');

describe('MY ERP SHOP — Apple iOS 26 Liquid Glass UI & Fast GPU Animation Safety', () => {
  const css = fs.readFileSync(CSS_PATH, 'utf8');
  const liquidStart = css.indexOf('APPLE iOS 26 LIQUID GLASS DESIGN SYSTEM');
  const printStart = css.indexOf('@media print');
  const liquidSection = liquidStart >= 0 && printStart > liquidStart ? css.slice(liquidStart, printStart) : '';
  const printSection = printStart >= 0 ? css.slice(printStart) : '';

  it('defines all Liquid Glass surface classes, Light & Dark mode tokens, and keyframes', () => {
    expect(liquidStart).toBeGreaterThan(-1);
    const requiredSelectors = [
      '.liquid-glass-surface',
      '.liquid-glass-card',
      '.liquid-glass-subcard',
      '.liquid-glass-sidebar',
      '.liquid-glass-topbar',
      '.liquid-glass-control',
      '.liquid-glass-dropdown',
      '.liquid-glass-backdrop',
      '.liquid-glass-modal',
      '.liquid-glass-toast',
      '.liquid-glass-fab',
      '.liquid-glass-btn-press',
      '.liquid-page-enter',
      '.liquid-card-reveal',
      '.liquid-sidebar-drawer',
      '@keyframes liquidPageEnter',
      '@keyframes liquidCardReveal',
      '@keyframes liquidModalPop',
      '@keyframes liquidBackdropFade',
      '@keyframes liquidDropdownIn',
      '@keyframes liquidToastIn',
    ];
    for (const sel of requiredSelectors) {
      expect(liquidSection, `Missing CSS rule: ${sel}`).toContain(sel);
    }
    expect(liquidSection).toContain('html.dark');
  });

  it('keeps every Liquid Glass animation and transition strictly within the 120–200ms performance budget', () => {
    const msMatches = Array.from(liquidSection.matchAll(/(\d+)ms/g)).map((m) => Number(m[1]));
    expect(msMatches.length).toBeGreaterThan(8);
    for (const ms of msMatches) {
      expect(ms, `Duration ${ms}ms exceeds 200ms speed budget`).toBeLessThanOrEqual(200);
    }
  });

  it('provides low-spec PC blur reduction, classic solid fallback, and reduced-motion/animation-off overrides', () => {
    expect(liquidSection).toContain('html[data-liquid-glass="reduced"]');
    expect(liquidSection).toContain('html[data-liquid-glass="off"]');
    expect(liquidSection).toContain('html[data-ui-animations="off"]');
    expect(liquidSection).toContain('@media (prefers-reduced-motion: reduce)');
  });

  it('strips backdrop-filter, animations, and transitions inside @media print so receipt/barcode/A4 printing stays crisp', () => {
    expect(printSection).toContain('backdrop-filter: none !important');
    expect(printSection).toContain('animation: none !important');
    expect(printSection).toContain('transition: none !important');
  });

  it('exposes user-accessible defaults and Settings Appearance controls without adding heavy animation libraries', () => {
    expect(DEFAULT_USER_PREFERENCES.uiAnimations).toBe('smooth');
    expect(DEFAULT_USER_PREFERENCES.liquidGlassEffect).toBe('on');

    const pkg = JSON.parse(fs.readFileSync(PKG_PATH, 'utf8'));
    const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    for (const heavyLib of ['framer-motion', 'gsap', 'animejs', 'lottie-web', '@react-spring/web']) {
      expect(allDeps[heavyLib]).toBeUndefined();
    }

    const settingsSrc = fs.readFileSync(SETTINGS_PATH, 'utf8');
    expect(settingsSrc).toContain('liquidGlassEffect');
    expect(settingsSrc).toContain('uiAnimations');
  });

  it('bypasses page-enter animation on full-screen POS/Purchase workspaces so Billing opens instantaneously', () => {
    const appSrc = fs.readFileSync(APP_PATH, 'utf8');
    expect(appSrc).toContain("key={isFullScreenWorkspace ? 'fullscreen-workspace' : `module-${activeModule}`}");
    expect(appSrc).toContain("document.documentElement.dataset.uiAnimations = activePrefs.uiAnimations || 'smooth'");
    expect(appSrc).toContain("document.documentElement.dataset.liquidGlass = activePrefs.liquidGlassEffect || 'on'");
  });
});
