import type { ChatImage, ToolDefinition } from './chat.ts';

/**
 * The browser tools, as offered to every model and, through the bridge, to Hermes.
 *
 * The set is small and the descriptions short because both cost context, and because small models
 * choose better between twelve plain verbs than between thirty precise ones.
 */

const ref = { type: 'integer', description: 'The number in brackets before the element' };

function tool(
  name: string,
  description: string,
  properties: Record<string, unknown> = {},
  required: string[] = [],
): ToolDefinition {
  return {
    name,
    description,
    parameters: { type: 'object', properties, required, additionalProperties: false },
  };
}

export const BROWSER_TOOLS = [
  tool(
    'read_page',
    'Read the current page. Interactive elements are listed with a number in brackets.',
    {
      part: { type: 'integer', description: 'Which part of a long page to read. Starts at 1.' },
    },
  ),
  tool('click', 'Click an element.', { ref }, ['ref']),
  tool(
    'type_text',
    'Type into a text field. Replaces what is there.',
    {
      ref,
      text: { type: 'string' },
      submit: { type: 'boolean', description: 'Press Enter afterwards. Default false.' },
      append: { type: 'boolean', description: 'Add to the existing text. Default false.' },
    },
    ['ref', 'text'],
  ),
  tool(
    'select_option',
    'Choose an option in a dropdown.',
    { ref, option: { type: 'string', description: 'The text of the option' } },
    ['ref', 'option'],
  ),
  tool(
    'press_key',
    'Press a key in the focused element, for example to close a dialog or move in a menu.',
    {
      key: {
        type: 'string',
        enum: [
          'Enter',
          'Escape',
          'Tab',
          'Space',
          'Backspace',
          'Delete',
          'ArrowUp',
          'ArrowDown',
          'ArrowLeft',
          'ArrowRight',
          'Home',
          'End',
          'PageUp',
          'PageDown',
        ],
      },
      modifier: { type: 'string', enum: ['Shift', 'Control'] },
    },
    ['key'],
  ),
  tool(
    'scroll',
    'Scroll the page, or the scrollable area around an element.',
    { direction: { type: 'string', enum: ['up', 'down', 'top', 'bottom'] }, ref },
    ['direction'],
  ),
  tool(
    'navigate',
    'Go to a web address in the current tab. Use "back" or "forward" to move in its history.',
    { url: { type: 'string' } },
    ['url'],
  ),
  tool('wait', 'Wait for the page to change.', {
    seconds: { type: 'number', description: 'At most 10. Default 2.' },
    text: { type: 'string', description: 'Stop waiting as soon as the page shows this text.' },
  }),
  tool('screenshot', 'See the visible part of the page as an image.'),
  tool('list_tabs', 'List the tabs you are working with.'),
  tool(
    'open_tab',
    'Open a web address in a new tab and switch to it.',
    { url: { type: 'string' } },
    ['url'],
  ),
  tool('switch_tab', 'Switch to another of your tabs.', { tab_id: { type: 'integer' } }, [
    'tab_id',
  ]),
] as const satisfies ToolDefinition[];

export interface ToolResult {
  text: string;
  image?: ChatImage;
  isError?: boolean;
  /** What to show the user, where the text is worded for the model. */
  summary?: string;
}

/** Tools for a model, leaving out screenshots when it cannot see. */
export function toolsFor({ vision }: { vision: boolean }): ToolDefinition[] {
  return BROWSER_TOOLS.filter((definition) => vision || definition.name !== 'screenshot');
}
