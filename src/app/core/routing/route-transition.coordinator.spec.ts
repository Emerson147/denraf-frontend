import { describe, expect, it } from 'vitest';
import { classifyRouteDirection } from './route-transition.coordinator';

describe('classifyRouteDirection (M3 View Transitions routing)', () => {
  it('classifies top-level module switches as top-level (Fade Through)', () => {
    expect(classifyRouteDirection('/dashboard', '/pos')).toBe('top-level');
    expect(classifyRouteDirection('/pos', '/sales')).toBe('top-level');
    expect(classifyRouteDirection('/sales?page=2', '/settings#appearance')).toBe('top-level');
  });

  it('classifies sequential inventory sibling navigation as forward / backward (Shared-Axis X)', () => {
    expect(classifyRouteDirection('/inventario/productos', '/inventario/analisis')).toBe('forward');
    expect(classifyRouteDirection('/inventario/analisis', '/inventario/compras')).toBe('forward');
    expect(classifyRouteDirection('/inventario/compras', '/inventario/productos')).toBe('backward');
    expect(classifyRouteDirection('/inventario/analisis', '/inventario/productos')).toBe('backward');
  });

  it('classifies transitions crossing /login as auth-boundary so root crossfade is preserved', () => {
    expect(classifyRouteDirection('/login', '/dashboard')).toBe('auth-boundary');
    expect(classifyRouteDirection('/pos', '/login')).toBe('auth-boundary');
  });
});
