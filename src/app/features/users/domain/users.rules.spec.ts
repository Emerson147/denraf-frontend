import { describe, it, expect } from 'vitest';
import { UserDTO } from '../../../core/services/backend-auth.service';
import {
  computePasswordStrength,
  computeUsersSummary,
  extractBackendErrorMessage,
  filterUsers,
  normalizeUserRole,
  sortUsersForDisplay,
  validateUserForm,
} from './users.rules';

const sampleUsers: UserDTO[] = [
  { id: 'u1', nombre: 'Emerson Admin', email: 'admin@denraf.pe', rol: 'ADMIN', activo: true },
  { id: 'u2', nombre: 'Deyvi Torres', email: 'deyvi@denraf.pe', rol: 'VENDOR', activo: true },
  { id: 'u3', nombre: 'Lucía Ex', email: 'lucia@denraf.pe', rol: 'VENDOR', activo: false },
];

describe('users.rules', () => {
  it('normalizes legacy VENDEDOR/VENDOR strings to canonical backend VENDOR role', () => {
    expect(normalizeUserRole('ADMIN')).toBe('ADMIN');
    expect(normalizeUserRole('VENDOR')).toBe('VENDOR');
    expect(normalizeUserRole('VENDEDOR')).toBe('VENDOR');
  });

  it('computes active/inactive, admin, and vendor counts accurately', () => {
    const summary = computeUsersSummary(sampleUsers);
    expect(summary.total).toBe(3);
    expect(summary.active).toBe(2);
    expect(summary.inactive).toBe(1);
    expect(summary.admins).toBe(1);
    expect(summary.vendors).toBe(1);
    expect(summary.adminSharePercent).toBe(50);
  });

  it('filters users by active/role/inactive tab and accent-insensitive search query', () => {
    expect(filterUsers(sampleUsers, '', 'all')).toHaveLength(2);
    expect(filterUsers(sampleUsers, '', 'VENDOR').map((u) => u.id)).toEqual(['u2']);
    expect(filterUsers(sampleUsers, '', 'inactive').map((u) => u.id)).toEqual(['u3']);
    expect(filterUsers(sampleUsers, 'lucia', 'inactive').map((u) => u.id)).toEqual(['u3']);
  });

  it('validates backend 8-72 char password rules on create and optional password on edit', () => {
    expect(
      validateUserForm({ nombre: 'Ana', email: 'ana@denraf.pe', password: '1234', rol: 'VENDOR' }, false)
    ).toContain('8 caracteres');

    expect(
      validateUserForm({ nombre: 'Ana', email: 'ana@denraf.pe', password: 'Password123', rol: 'VENDOR' }, false)
    ).toBeNull();

    // Edit with blank password is valid
    expect(
      validateUserForm({ nombre: 'Ana', email: 'ana@denraf.pe', password: '', rol: 'VENDOR' }, true)
    ).toBeNull();

    // Edit with short non-empty password fails
    expect(
      validateUserForm({ nombre: 'Ana', email: 'ana@denraf.pe', password: 'abc', rol: 'VENDOR' }, true)
    ).toContain('entre 8 y 72');
  });

  it('places the logged-in user first, then active admins, active vendors, and inactive accounts', () => {
    const unsorted: UserDTO[] = [
      { id: 'u3', nombre: 'Lucía Ex', email: 'lucia@denraf.pe', rol: 'ADMIN', activo: false },
      { id: 'u2', nombre: 'Deyvi Torres', email: 'deyvi@denraf.pe', rol: 'VENDOR', activo: true },
      { id: 'u1', nombre: 'Emerson Admin', email: 'admin@denraf.pe', rol: 'ADMIN', activo: true },
    ];
    expect(sortUsersForDisplay(unsorted, 'u2').map((u) => u.id)).toEqual(['u2', 'u1', 'u3']);
    expect(sortUsersForDisplay(unsorted, 'u1').map((u) => u.id)).toEqual(['u1', 'u2', 'u3']);
  });

  it('evaluates password strength and parses Spring Boot validation errors cleanly', () => {
    expect(computePasswordStrength('1234').tone).toBe('weak');
    expect(computePasswordStrength('DenRaf2026!').tone).toBe('strong');

    expect(
      extractBackendErrorMessage({ error: { errores: { email: 'Email duplicado' } } }, 'Fallback')
    ).toBe('Email duplicado');
    expect(
      extractBackendErrorMessage({ error: { mensaje: 'Cuenta bloqueada' } }, 'Fallback')
    ).toBe('Cuenta bloqueada');
  });
});
