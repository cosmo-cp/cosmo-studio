# Power Mode canvas and Add Chat styling

The workspace canvas uses a low-saturation gradient to distinguish the gutters and open space from the solid chat surfaces. Light mode blends cool blue with pale sage. Dark mode uses deeper slate and muted teal so the gutters stay visible without drawing attention away from the conversation.

Add Chat uses a soft teal surface, a visible border, and a high-contrast plus icon. The hover state deepens the tint. Keep the existing keyboard focus indicator, accessible name, and disabled state at the four-panel limit.

Extend the Electron smoke test to compare the canvas, chat, and Add Chat surfaces in both themes and capture screenshots of each.

![Power Mode canvas in light theme](power-mode-canvas-light.png)

![Power Mode canvas in dark theme](power-mode-canvas-dark.png)
