import '@testing-library/jest-dom';

global.ResizeObserver = class ResizeObserver {
    // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
    observe() {}
    // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
    unobserve() {}
    // biome-ignore lint/suspicious/noEmptyBlockStatements: Intentional no-op implementation.
    disconnect() {}
};
