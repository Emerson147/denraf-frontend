import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UiTicketComponent } from './ui-ticket.component';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
  };
}

describe('UiTicketComponent (M3 Receipt & Checkout Guard)', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
    TestBed.configureTestingModule({
      imports: [UiTicketComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('emits cancelTicket (and NEVER closeTicket) when dismissed in checkout mode', () => {
    const fixture = TestBed.createComponent(UiTicketComponent);
    const component = fixture.componentInstance;
    component.mode = 'checkout';
    component.isOpen = true;

    const confirmSpy = vi.fn();
    const cancelSpy = vi.fn();
    component.closeTicket.subscribe(confirmSpy);
    component.cancelTicket.subscribe(cancelSpy);

    component.onDismissRequested();

    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('emits closeTicket when dismissed in reprint mode for SalesHistory compatibility', () => {
    const fixture = TestBed.createComponent(UiTicketComponent);
    const component = fixture.componentInstance;
    component.mode = 'reprint';
    component.isOpen = true;

    const confirmSpy = vi.fn();
    component.closeTicket.subscribe(confirmSpy);

    component.onDismissRequested();

    expect(confirmSpy).toHaveBeenCalledTimes(1);
  });

  it('blocks duplicate confirm emissions while submitting is true', () => {
    const fixture = TestBed.createComponent(UiTicketComponent);
    const component = fixture.componentInstance;
    component.mode = 'checkout';
    component.submitting = true;

    const confirmSpy = vi.fn();
    component.closeTicket.subscribe(confirmSpy);

    component.confirm();

    expect(confirmSpy).not.toHaveBeenCalled();
  });
});
