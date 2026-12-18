import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ConversationSelector } from '../conversation-selector';

vi.mock('@/features/chat/chat-api', () => {
    return {
        useGetChatsQuery: () => {
            return { data: [{ id: 'a', title: 'Planning', pinned: true }] };
        },
        useCreateChatMutation: () => {
            return [vi.fn()];
        },
    };
});

it('explains unavailable chats and enables selection when the panel closes', async () => {
    const onSelect = vi.fn();
    const { rerender } = render(
        <ConversationSelector openIds={new Set(['a'])} autoFocus={false} onSelect={onSelect} />,
    );
    const row = screen.getByRole('button', { name: 'Planning' });
    expect(row).toHaveAttribute('aria-disabled', 'true');
    expect(row.tabIndex).toBe(0);
    fireEvent.focus(row);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Chat already opened');
    fireEvent.keyDown(row, { key: 'Enter' });
    fireEvent.keyDown(row, { key: ' ' });
    fireEvent.click(row);
    expect(onSelect).not.toHaveBeenCalled();
    rerender(<ConversationSelector openIds={new Set()} autoFocus={false} onSelect={onSelect} />);
    const available = screen.getByRole('button', { name: 'Planning' });
    expect(available).not.toHaveAttribute('aria-disabled');
    fireEvent.click(available);
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
});
