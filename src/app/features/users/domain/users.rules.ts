import { UserDTO } from '../../../core/services/backend-auth.service';

export type CanonicalUserRole = 'ADMIN' | 'VENDOR';
export type UserFilterTab = 'all' | 'ADMIN' | 'VENDOR' | 'inactive';

export interface RbacPermissionItem {
  readonly key: string;
  readonly label: string;
  readonly icon: string;
  readonly scope: 'Operación' | 'Gestión' | 'Administración';
  readonly vendorLevel: 'Operar' | 'Solo lectura' | 'Sin acceso';
  readonly adminLevel: 'Control total';
  readonly allowedForVendor: boolean;
  readonly allowedForAdmin: boolean;
}

export interface UsersSummary {
  readonly total: number;
  readonly active: number;
  readonly inactive: number;
  readonly admins: number;
  readonly vendors: number;
  readonly adminSharePercent: number;
}

export interface UserFormDraft {
  readonly nombre: string;
  readonly email: string;
  readonly password: string;
  readonly rol: CanonicalUserRole;
}

export interface PasswordStrength {
  readonly score: 0 | 1 | 2 | 3 | 4;
  readonly label: string;
  readonly tone: 'none' | 'weak' | 'fair' | 'good' | 'strong';
}

/**
 * 1:1 mirror of SecurityConfig.java + app.routes.ts RBAC enforcement.
 */
export const RBAC_PERMISSIONS_MATRIX: readonly RbacPermissionItem[] = [
  { key: 'pos', label: 'Punto de Venta (POS)', icon: 'point_of_sale', scope: 'Operación', vendorLevel: 'Operar', adminLevel: 'Control total', allowedForVendor: true, allowedForAdmin: true },
  { key: 'products_read', label: 'Catálogo de Prendas', icon: 'checkroom', scope: 'Operación', vendorLevel: 'Solo lectura', adminLevel: 'Control total', allowedForVendor: true, allowedForAdmin: true },
  { key: 'clients', label: 'Clientes CRM', icon: 'groups', scope: 'Operación', vendorLevel: 'Operar', adminLevel: 'Control total', allowedForVendor: true, allowedForAdmin: true },
  { key: 'notifications', label: 'Notificaciones', icon: 'notifications', scope: 'Operación', vendorLevel: 'Operar', adminLevel: 'Control total', allowedForVendor: true, allowedForAdmin: true },
  { key: 'dashboard', label: 'Dashboard Ejecutivo', icon: 'dashboard', scope: 'Gestión', vendorLevel: 'Sin acceso', adminLevel: 'Control total', allowedForVendor: false, allowedForAdmin: true },
  { key: 'sales_history', label: 'Historial y Anulaciones', icon: 'receipt_long', scope: 'Gestión', vendorLevel: 'Sin acceso', adminLevel: 'Control total', allowedForVendor: false, allowedForAdmin: true },
  { key: 'inventory_admin', label: 'Edición de Catálogo, Análisis y Compras', icon: 'inventory_2', scope: 'Gestión', vendorLevel: 'Sin acceso', adminLevel: 'Control total', allowedForVendor: false, allowedForAdmin: true },
  { key: 'reports', label: 'Reportes Financieros y Exportación', icon: 'query_stats', scope: 'Administración', vendorLevel: 'Sin acceso', adminLevel: 'Control total', allowedForVendor: false, allowedForAdmin: true },
  { key: 'goals', label: 'Metas, Logros y Asignación', icon: 'emoji_events', scope: 'Administración', vendorLevel: 'Sin acceso', adminLevel: 'Control total', allowedForVendor: false, allowedForAdmin: true },
  { key: 'users_settings', label: 'Usuarios, Roles y Ajustes', icon: 'admin_panel_settings', scope: 'Administración', vendorLevel: 'Sin acceso', adminLevel: 'Control total', allowedForVendor: false, allowedForAdmin: true },
];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeUserRole(raw: string | undefined | null): CanonicalUserRole {
  const upper = (raw || '').trim().toUpperCase();
  return upper === 'ADMIN' ? 'ADMIN' : 'VENDOR';
}

export function isUserActive(user: UserDTO): boolean {
  return user.activo !== false;
}

export function roleDisplayLabel(role: string | undefined | null): string {
  return normalizeUserRole(role) === 'ADMIN' ? 'Administrador' : 'Asesor de Venta';
}

export function roleShortLabel(role: string | undefined | null): string {
  return normalizeUserRole(role) === 'ADMIN' ? 'Admin' : 'Asesor';
}

export function getUserInitials(name: string | undefined | null): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'US';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function formatAccountCreatedDate(raw: unknown): string | null {
  if (!raw) return null;
  let dt: Date | null = null;
  if (raw instanceof Date) {
    dt = raw;
  } else if (Array.isArray(raw) && raw.length >= 3) {
    const [y, m, d, h = 0, min = 0] = raw.map(Number);
    dt = new Date(y, m - 1, d, h, min);
  } else if (typeof raw === 'string') {
    dt = new Date(raw);
  }
  if (!dt || Number.isNaN(dt.getTime())) return null;
  return new Intl.DateTimeFormat('es-PE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(dt);
}

export function computeUsersSummary(users: readonly UserDTO[]): UsersSummary {
  const activeUsers = users.filter((u) => isUserActive(u));
  const inactive = users.length - activeUsers.length;
  const admins = activeUsers.filter((u) => normalizeUserRole(u.rol) === 'ADMIN').length;
  const vendors = activeUsers.length - admins;
  const adminSharePercent =
    activeUsers.length > 0 ? Math.round((admins / activeUsers.length) * 100) : 0;

  return {
    total: users.length,
    active: activeUsers.length,
    inactive,
    admins,
    vendors,
    adminSharePercent,
  };
}

export function filterUsers(
  users: readonly UserDTO[],
  query: string,
  tab: UserFilterTab
): UserDTO[] {
  const cleanQuery = (query || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  return users.filter((user) => {
    const active = isUserActive(user);
    const role = normalizeUserRole(user.rol);

    if (tab === 'inactive' && active) return false;
    if (tab === 'all' && !active) return false;
    if (tab === 'ADMIN' && (!active || role !== 'ADMIN')) return false;
    if (tab === 'VENDOR' && (!active || role !== 'VENDOR')) return false;

    if (!cleanQuery) return true;

    const haystack = `${user.nombre || ''} ${user.email || ''} ${roleDisplayLabel(role)}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    return haystack.includes(cleanQuery);
  });
}

export function sortUsersForDisplay(
  users: readonly UserDTO[],
  currentUserId?: string | null
): UserDTO[] {
  return [...users].sort((a, b) => {
    const aSelf = Boolean(currentUserId && a.id === currentUserId);
    const bSelf = Boolean(currentUserId && b.id === currentUserId);
    if (aSelf !== bSelf) return aSelf ? -1 : 1;

    const aActive = isUserActive(a);
    const bActive = isUserActive(b);
    if (aActive !== bActive) return aActive ? -1 : 1;

    const aAdmin = normalizeUserRole(a.rol) === 'ADMIN';
    const bAdmin = normalizeUserRole(b.rol) === 'ADMIN';
    if (aAdmin !== bAdmin) return aAdmin ? -1 : 1;

    return (a.nombre || '').localeCompare(b.nombre || '', 'es', { sensitivity: 'base' });
  });
}

export function validateUserForm(
  draft: UserFormDraft,
  isEditing: boolean
): string | null {
  const nombre = draft.nombre.trim();
  const email = draft.email.trim();
  const password = draft.password;

  if (!nombre) return 'El nombre completo es obligatorio.';
  if (nombre.length > 120) return 'El nombre no puede superar 120 caracteres.';
  if (!email || !EMAIL_PATTERN.test(email)) return 'Ingresa un correo electrónico válido.';
  if (email.length > 150) return 'El correo no puede superar 150 caracteres.';

  if (!isEditing) {
    if (!password || password.length < 8) {
      return 'La contraseña debe tener al menos 8 caracteres.';
    }
    if (password.length > 72) {
      return 'La contraseña no puede superar 72 caracteres.';
    }
  } else if (password.length > 0 && (password.length < 8 || password.length > 72)) {
    return 'Si cambias la contraseña, debe tener entre 8 y 72 caracteres.';
  }

  return null;
}

export function computePasswordStrength(password: string): PasswordStrength {
  if (!password) return { score: 0, label: '', tone: 'none' };
  let score = 0;
  if (password.length >= 8) score++;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score++;
  if (/\d/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password) || password.length >= 12) score++;

  const clamped = Math.min(4, Math.max(1, score)) as 1 | 2 | 3 | 4;
  if (password.length < 8) return { score: 1, label: 'Mínimo 8 caracteres', tone: 'weak' };
  if (clamped <= 1) return { score: 1, label: 'Débil', tone: 'weak' };
  if (clamped === 2) return { score: 2, label: 'Aceptable', tone: 'fair' };
  if (clamped === 3) return { score: 3, label: 'Buena', tone: 'good' };
  return { score: 4, label: 'Segura', tone: 'strong' };
}

export function extractBackendErrorMessage(err: unknown, fallback: string): string {
  const errorObj = (err as { error?: Record<string, unknown> })?.error;
  if (!errorObj || typeof errorObj !== 'object') return fallback;

  const fieldErrors = errorObj['errores'];
  if (fieldErrors && typeof fieldErrors === 'object') {
    const firstMsg = Object.values(fieldErrors as Record<string, unknown>).find(
      (v) => typeof v === 'string' && v.trim().length > 0
    );
    if (typeof firstMsg === 'string') return firstMsg;
  }

  for (const key of ['mensaje', 'message', 'error']) {
    const val = errorObj[key];
    if (typeof val === 'string' && val.trim().length > 0) return val;
  }

  return fallback;
}
