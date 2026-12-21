import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import NotificationsPage from '../(main)/personalization/notifications/page';

vi.mock('@/features/experimental/flags', () => {
    return {
        useExperimentalFlag: () => {
            return true;
        },
    };
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

// Simulate the browser events independently of the host's notification settings.
function setup() {
    const events = { onshow: null as null | (() => void), onerror: null as null | (() => void) };
    const api = Object.assign(
        vi.fn(function create() {
            return events;
        }),
        { permission: 'granted' },
    );
    vi.stubGlobal('Notification', api);
    const view = render(<NotificationsPage />);
    const button = screen.getByRole('button', { name: 'Send test notification' });
    return { events: events, api: api, button: button, view: view };
}

it('reports async failure and allows a successful retry', () => {
    const { button, events, api } = setup();
    fireEvent.click(button);
    expect(api).toHaveBeenCalledWith('Cosmo', { body: 'This is a test notification.' });
    expect(button).toBeDisabled();
    act(() => {
        events.onerror?.();
    });
    expect(screen.getByRole('status')).toHaveTextContent('Could not send');
    fireEvent.click(button);
    act(() => {
        events.onshow?.();
    });
    expect(screen.getByRole('status')).toHaveTextContent('Test notification sent');
    expect(button).toBeEnabled();
});
it('handles silent hosts and removes listeners on navigation', () => {
    vi.useFakeTimers();
    const { button, events, view } = setup();
    fireEvent.click(button);
    act(() => {
        vi.advanceTimersByTime(5000);
    });
    expect(screen.getByRole('status')).toHaveTextContent('could not be confirmed');
    expect(events.onshow).toBeNull();
    fireEvent.click(button);
    view.unmount();
    expect(events.onerror).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
});
it('handles constructor failures and permission revocation', () => {
    const { button, api } = setup();
    api.mockImplementationOnce(function rejectNotification() {
        throw new Error('unsupported');
    });
    fireEvent.click(button);
    expect(screen.getByRole('status')).toHaveTextContent('Could not send');
    api.permission = 'denied';
    fireEvent.click(button);
    expect(api).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Allow notifications/)).toBeVisible();
});
