import type { StateCreator } from 'zustand';
import type { AppStoreState } from './store';

export interface UiToast {
    id: string;
    type: 'success' | 'error' | 'notice';
    action?: () => void;
    description: string;
}

export interface UiFeedbackState {
    queue: UiToast[];
}

export interface UiFeedbackSlice extends UiFeedbackState {
    enqueueToast: (payload: Omit<UiToast, 'id'>) => void;
    dequeueToast: (toastId: string) => void;
}

export const createInitialUiFeedbackState = (): UiFeedbackState => {
    return {
        queue: [],
    };
};

// Queue toast payloads so the UI can render them in one place.
export const createUiFeedbackSlice: StateCreator<AppStoreState, [], [], UiFeedbackSlice> = (set) => {
    return {
        ...createInitialUiFeedbackState(),
        enqueueToast: (payload) => {
            set((state) => {
                return {
                    queue: [
                        ...state.queue,
                        {
                            id: crypto.randomUUID(),
                            ...payload,
                        },
                    ],
                };
            });
        },
        dequeueToast: (toastId) => {
            set((state) => {
                return {
                    queue: state.queue.filter((toast) => {
                        return toast.id !== toastId;
                    }),
                };
            });
        },
    };
};
