import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { StoreProvider } from '@/app/store-provider';
import { createMockAppDataSource } from '@/test/mock-app-data-source';
import { TaskResults } from './task-results';

const task = { id: crypto.randomUUID(), title: 'Prepare release', status: 'not_started' as const };
const result = { tasks: [task], requestId: crypto.randomUUID() };

it('links a match and lets the user select its exact ID', async () => {
    const choose = vi.fn();
    render(
        <StoreProvider appDataSource={createMockAppDataSource()}>
            <TaskResults result={result} onChoose={choose} onClose={vi.fn()} />
        </StoreProvider>,
    );
    expect(screen.getByRole('link')).toHaveAttribute('href', '/tasks?task=' + task.id);
    await userEvent.click(screen.getByRole('button', { name: 'Choose' }));
    expect(choose).toHaveBeenCalledWith(task.id);
});

it('previews the edit and offers a fresh review after conflict', async () => {
    const confirmReview = vi.fn().mockRejectedValue(new Error('Task changed'));
    render(
        <StoreProvider appDataSource={createMockAppDataSource({ task: { confirmReview: confirmReview } })}>
            <TaskResults
                result={{
                    ...result,
                    tasks: [{ ...task, description: 'Original instructions' }],
                    change: { title: 'Revised' },
                }}
                onChoose={vi.fn()}
                onClose={vi.fn()}
            />
        </StoreProvider>,
    );
    expect(screen.getByText('Revised')).toBeVisible();
    expect(screen.getByText('Original instructions')).not.toBeVisible();
    await userEvent.click(screen.getByText('Current instructions'));
    expect(screen.getByText('Original instructions')).toBeVisible();
    expect(confirmReview).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText(/request a fresh review/)).toBeVisible();
    expect(confirmReview).toHaveBeenCalledWith(result.requestId);
});
