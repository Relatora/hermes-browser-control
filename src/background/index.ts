/** Service worker entry point: connects the UI, the permission gate and the browser. */

import { Approvals } from './approvals.ts';
import { BrowserController } from './browser-controller.ts';
import { PermissionGate } from './permission-gate.ts';
import { UiPorts } from './ui-ports.ts';

// Clicking the toolbar icon opens the side panel, with no popup in between.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

// API keys are in here. Without this, content scripts could read them.
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

const approvals = new Approvals();
const ui = new UiPorts();
const panel = new BrowserController('panel', new PermissionGate('panel', approvals));

approvals.onChange = (questions) => ui.showQuestions(questions);
panel.onCancelled = () => ui.broadcast({ type: 'cancelled', client: 'panel' });

/** One at a time and in order. A tool must not start before the tab chosen just ahead of it is set. */
let queue: Promise<unknown> = Promise.resolve();
function inOrder<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task);
  queue = result.catch(() => {});
  return result;
}

function finishPanelRun() {
  approvals.cancel('panel');
  panel.release();
}

ui.onConnect = (send) => send({ type: 'questions', questions: approvals.questions });
ui.onAllClosed = () => {
  finishPanelRun();
  // Closing the window that shows a question is an answer too, and it means no.
  approvals.cancel('hermes');
};
ui.onMessage = async (message, reply) => {
  switch (message.type) {
    case 'use-tab':
      return inOrder(() => panel.useTab(message.tabId));
    case 'run-tool': {
      const result = await inOrder(() => panel.run(message.name, message.args));
      return reply({ type: 'tool-result', id: message.id, result });
    }
    case 'answer':
      return approvals.answer(message.questionId, message.answer);
    case 'finish':
      return finishPanelRun();
  }
};
