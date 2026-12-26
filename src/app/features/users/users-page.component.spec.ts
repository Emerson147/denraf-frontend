import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { UsersPageComponent } from './users-page.component';
import { BackendAuthService, UserDTO } from '../../core/services/backend-auth.service';
import { GamificationService } from '../../core/services/gamification.service';
import { ToastService } from '../../core/services/toast.service';
import { LeaderboardEntry } from '../../core/models';

describe('UsersPageComponent', () => {
  let fixture: ComponentFixture<UsersPageComponent>;
  let component: UsersPageComponent;

  const sampleUsers: UserDTO[] = [
    { id: 'u-vendor', nombre: 'Deyvi', email: 'deyvi@denraf.pe', rol: 'VENDOR', activo: true },
    { id: 'u-admin', nombre: 'Emerson Admin', email: 'admin@denraf.pe', rol: 'ADMIN', activo: true },
    { id: 'u-off', nombre: 'Inactivo', email: 'off@denraf.pe', rol: 'VENDOR', activo: false },
  ];

  let authMock: {
    currentUser: ReturnType<typeof signal<any>>;
    getUsers: ReturnType<typeof vi.fn>;
    registerUser: ReturnType<typeof vi.fn>;
    updateUser: ReturnType<typeof vi.fn>;
    deleteUser: ReturnType<typeof vi.fn>;
    reactivateUser: ReturnType<typeof vi.fn>;
    syncCurrentUserProfile: ReturnType<typeof vi.fn>;
  };

  let toastMock: {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    info: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    authMock = {
      currentUser: signal({ id: 'u-admin', nombre: 'Emerson Admin', email: 'admin@denraf.pe', rol: 'ADMIN' }),
      getUsers: vi.fn().mockReturnValue(of(sampleUsers)),
      registerUser: vi.fn().mockReturnValue(of({})),
      updateUser: vi.fn().mockReturnValue(of({})),
      deleteUser: vi.fn().mockReturnValue(of(undefined)),
      reactivateUser: vi.fn().mockReturnValue(of(undefined)),
      syncCurrentUserProfile: vi.fn(),
    };

    toastMock = {
      success: vi.fn(),
      error: vi.fn(),
      info: vi.fn(),
    };

    const gamificationMock = {
      allLeaderboard: signal<LeaderboardEntry[]>([
        { userId: 'u-admin', userName: 'Emerson Admin', totalSales: 15, totalRevenue: 3636, achievementsCount: 6, points: 650, rank: 1, streak: 2 },
      ]).asReadonly(),
      updateLeaderboard: vi.fn(),
    };

    await TestBed.configureTestingModule({
      imports: [UsersPageComponent],
      providers: [
        { provide: BackendAuthService, useValue: authMock },
        { provide: GamificationService, useValue: gamificationMock },
        { provide: ToastService, useValue: toastMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(UsersPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('places current session user first, counts VENDOR sellers, and renders 2 role panels', () => {
    expect(authMock.getUsers).toHaveBeenCalledWith(true);
    expect(component.filteredUsers().map((u) => u.id)).toEqual(['u-admin', 'u-vendor']);
    expect(component.summary().admins).toBe(1);
    expect(component.summary().vendors).toBe(1);
    expect(component.summary().inactive).toBe(1);
    expect(component.userActivity('u-admin').revenue).toBe(3636);
    expect(component.vendorPermissions.length).toBe(4);
    expect(component.adminExclusivePermissions.length).toBe(6);

    fixture.detectChanges();
    const cards = fixture.nativeElement.querySelectorAll('article.cred-card');
    const rolePanels = fixture.nativeElement.querySelectorAll('.role-panel');
    expect(cards.length).toBe(2);
    expect(rolePanels.length).toBe(2);
  });

  it('creates new seller using canonical VENDOR role and enforces 8+ char password', async () => {
    component.openCreateModal();
    component.formNombre.set('Carla Rojas');
    component.formEmail.set('carla@denraf.pe');
    component.formPassword.set('1234');
    component.formRole.set('VENDOR');

    await component.saveUser();
    expect(component.formError()).toContain('8 caracteres');
    expect(authMock.registerUser).not.toHaveBeenCalled();

    component.formPassword.set('Segura2026!');
    await component.saveUser();
    expect(authMock.registerUser).toHaveBeenCalledWith({
      nombre: 'Carla Rojas',
      email: 'carla@denraf.pe',
      password: 'Segura2026!',
      rol: 'VENDOR',
    });
  });

  it('blocks self-demotion and self-disable while supporting reactivating inactive accounts', async () => {
    // Self-disable blocked
    component.requestStatusToggle(sampleUsers[1], 'card-status-u-admin');
    expect(component.statusTarget()).toBeNull();
    expect(toastMock.error).toHaveBeenCalled();

    // Self-demotion blocked
    component.openEditModal(sampleUsers[1], 'card-edit-u-admin');
    component.selectFormRole('VENDOR');
    expect(component.formRole()).toBe('ADMIN');
    expect(component.formError()).toContain('degradar');

    // Reactivating inactive user calls PATCH endpoint
    component.closeFormModal();
    component.requestStatusToggle(sampleUsers[2], 'card-status-u-off');
    await component.confirmStatusToggle();
    expect(authMock.reactivateUser).toHaveBeenCalledWith('u-off');
  });
});
