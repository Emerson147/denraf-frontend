import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { vi, describe, it, expect, beforeEach } from 'vitest';
import { ClientsPageComponent } from './clients-page.component';
import { ClientService } from '../../core/services/client.service';
import { SalesService } from '../../core/services/sales.service';
import { StageOverlayService } from '../../core/dialog/stage-overlay.service';
import { Client, Sale } from '../../core/models';

describe('ClientsPageComponent', () => {
  let fixture: ComponentFixture<ClientsPageComponent>;
  let component: ClientsPageComponent;

  const sampleClient: Client = {
    id: 'c1',
    name: 'María Pérez',
    phone: '987654321',
    email: 'maria@denraf.pe',
    sizeTop: 'M',
    sizeBottom: '30',
    stylePreference: 'Urbano',
    totalSpent: 2400,
    totalPurchases: 0,
    tier: 'gold',
  };

  let clientServiceMock: {
    clients: ReturnType<typeof signal<Client[]>>;
    isLoading: ReturnType<typeof signal<boolean>>;
    isSaving: ReturnType<typeof signal<boolean>>;
    forceSync: ReturnType<typeof vi.fn>;
    createClientAsync: ReturnType<typeof vi.fn>;
    updateClientAsync: ReturnType<typeof vi.fn>;
    deleteClientAsync: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    clientServiceMock = {
      clients: signal<Client[]>([sampleClient]),
      isLoading: signal(false),
      isSaving: signal(false),
      forceSync: vi.fn().mockResolvedValue(undefined),
      createClientAsync: vi.fn().mockResolvedValue({ ...sampleClient, id: 'c2', name: 'Luis Gómez' }),
      updateClientAsync: vi.fn().mockResolvedValue(sampleClient),
      deleteClientAsync: vi.fn().mockResolvedValue(true),
    };

    await TestBed.configureTestingModule({
      imports: [ClientsPageComponent],
      providers: [
        { provide: ClientService, useValue: clientServiceMock },
        { provide: SalesService, useValue: { allSales: signal<Sale[]>([]) } },
        {
          provide: StageOverlayService,
          useValue: {
            runViewTransition: (mutate: () => void, done?: () => void) => {
              mutate();
              done?.();
            },
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ClientsPageComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('opens the create wizard when clicking Nuevo Cliente in the DOM', () => {
    const buttons = Array.from(
      fixture.nativeElement.querySelectorAll('button')
    ) as HTMLButtonElement[];
    const createBtn = buttons.find((b) => b.textContent?.includes('Nuevo Cliente'));

    expect(createBtn).toBeTruthy();
    createBtn!.click();
    fixture.detectChanges();

    expect(component.isFormDialogOpen()).toBe(true);
    expect(component.activeModalStep()).toBe('CONTACT');
  });

  it('keeps form dialog open and preserves input when backend creation fails', async () => {
    clientServiceMock.createClientAsync.mockRejectedValueOnce(new Error('HTTP 500'));

    component.openCreate();
    component.formName.set('Lucía Mendoza');
    component.formPhone.set('987111222');

    await component.saveClient();

    expect(clientServiceMock.createClientAsync).toHaveBeenCalledTimes(1);
    expect(component.isFormDialogOpen()).toBe(true);
    expect(component.formName()).toBe('Lucía Mendoza');
    expect(component.formError()).toContain('No se pudo guardar');
  });

  it('closes form dialog cleanly after backend confirms createClientAsync', async () => {
    component.openCreate();
    component.formName.set('Luis Gómez');
    component.formPhone.set('987333444');

    await component.saveClient();

    expect(clientServiceMock.createClientAsync).toHaveBeenCalledTimes(1);
    expect(component.isFormDialogOpen()).toBe(false);
  });

  it('opens CRM detail dialog and deletes client only after deleteClientAsync confirms', async () => {
    const enriched = component.enrichedClients()[0];
    component.openDetail(enriched);
    expect(component.detailClient()?.id).toBe('c1');
    component.closeDetail();
    expect(component.detailClient()).toBeNull();

    component.openDelete(enriched);
    expect(component.deleteTarget()?.id).toBe('c1');
    await component.executeDelete();

    expect(clientServiceMock.deleteClientAsync).toHaveBeenCalledWith('c1');
    expect(component.deleteTarget()).toBeNull();
  });
});
