import type { DebuggerSession } from './debugger-session.ts';

/** Trusted mouse and keyboard input, plus screenshots. */

/** Windows virtual key codes, which pages still read from `event.keyCode`. */
const KEYS: Record<string, { code: string; keyCode: number; key?: string; text?: string }> = {
  Enter: { code: 'Enter', keyCode: 13, text: '\r' },
  Escape: { code: 'Escape', keyCode: 27 },
  Tab: { code: 'Tab', keyCode: 9 },
  Space: { code: 'Space', keyCode: 32, key: ' ', text: ' ' },
  Backspace: { code: 'Backspace', keyCode: 8 },
  Delete: { code: 'Delete', keyCode: 46 },
  ArrowUp: { code: 'ArrowUp', keyCode: 38 },
  ArrowDown: { code: 'ArrowDown', keyCode: 40 },
  ArrowLeft: { code: 'ArrowLeft', keyCode: 37 },
  ArrowRight: { code: 'ArrowRight', keyCode: 39 },
  Home: { code: 'Home', keyCode: 36 },
  End: { code: 'End', keyCode: 35 },
  PageUp: { code: 'PageUp', keyCode: 33 },
  PageDown: { code: 'PageDown', keyCode: 34 },
};

export const KEY_NAMES = Object.keys(KEYS);
export const MODIFIERS = { Control: 2, Shift: 8 } as const;

export async function clickAt(session: DebuggerSession, x: number, y: number): Promise<void> {
  const mouse = (type: string, extra: object = {}) =>
    session.send('Input.dispatchMouseEvent', { type, x, y, ...extra });
  await mouse('mouseMoved');
  const left = { button: 'left', buttons: 1, clickCount: 1 };
  await mouse('mousePressed', left);
  await mouse('mouseReleased', { ...left, buttons: 0 });
}

export async function pressKey(
  session: DebuggerSession,
  name: string,
  modifier?: keyof typeof MODIFIERS,
): Promise<void> {
  const definition = KEYS[name];
  if (!definition) throw new Error(`Unknown key ${name}`);
  const { code, keyCode, key = name, text } = definition;
  const event = {
    key,
    code,
    windowsVirtualKeyCode: keyCode,
    nativeVirtualKeyCode: keyCode,
    modifiers: modifier ? MODIFIERS[modifier] : 0,
  };
  const types = text && modifier !== 'Control';
  await session.send('Input.dispatchKeyEvent', {
    ...event,
    type: types ? 'keyDown' : 'rawKeyDown',
    ...(types && { text }),
  });
  await session.send('Input.dispatchKeyEvent', { ...event, type: 'keyUp' });
}

export async function insertText(session: DebuggerSession, text: string): Promise<void> {
  await session.send('Input.insertText', { text });
}

/** Wide enough to read, small enough for a vision model's budget. */
const SCREENSHOT_WIDTH = 1024;

export async function takeScreenshot(session: DebuggerSession): Promise<string> {
  const { cssVisualViewport: view } = await session.send<{
    cssVisualViewport: { pageX: number; pageY: number; clientWidth: number; clientHeight: number };
  }>('Page.getLayoutMetrics');
  const { data } = await session.send<{ data: string }>('Page.captureScreenshot', {
    format: 'jpeg',
    quality: 70,
    clip: {
      x: view.pageX,
      y: view.pageY,
      width: view.clientWidth,
      height: view.clientHeight,
      scale: Math.min(1, SCREENSHOT_WIDTH / view.clientWidth),
    },
  });
  return data;
}
