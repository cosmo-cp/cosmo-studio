import { StoreContext } from '@/app/store-provider';
import { UiFeedbackHost } from '@/components/ui-feedback-host';
import { createAppStore } from '@/lib/store/store';
import { createMockAppDataSource } from '@/test/mock-app-data-source';
import { render } from '@testing-library/react';
import { toast } from 'sonner';
import { expect, it, vi } from 'vitest';

vi.mock('sonner', () => {
    return { toast: vi.fn() };
});

it('shows an actionable notification at the top right and removes it from the queue', () => {
    const store = createAppStore(createMockAppDataSource());
    const action = vi.fn();
    store.getState().enqueueToast({ type: 'notice', description: 'Task completed', action: action });
    render(
        <StoreContext.Provider value={store}>
            <UiFeedbackHost />
        </StoreContext.Provider>,
    );

    expect(toast).toHaveBeenCalledWith('Task completed', {
        position: 'top-right',
        action: { label: 'Open', onClick: action },
    });
    expect(store.getState().queue).toEqual([]);
});
