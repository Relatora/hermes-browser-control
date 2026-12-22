/** Service worker entry point: connects the UI, the permission gate and the browser. */

import { Approvals } from './approvals.ts';
import { BridgeClient } from './bridge-client.ts';
import { BrowserController } from './browser-controller.ts';
import { PermissionGate } from './permission-gate.ts';
import { UiPorts } from './ui-ports.ts';

// Clicking the toolbar icon opens the side panel, with no popup in between.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

// API keys are in here. Without this, content scripts could read them.
chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });

/**
 * Runs tasks one at a time and in order. A tool must not start before the tab chosen just ahead of
 * it is set. The panel and Hermes each get a queue, so that neither waits for the other's approvals.
 */
function createQueue() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const result = last.then(task);
    last = result.catch(() => {});
    return result;
  };
}
const forPanel = createQueue();
const forHermes = createQueue();

const approvals = new Approvals();
const ui = new UiPorts();
const panel = new BrowserController('panel', new PermissionGate('panel', approvals));

const hermes = new BrowserController('hermes', new PermissionGate('hermes', approvals));
const bridge = new BridgeClient((name, args) => forHermes(() => hermes.run(name, args)));

bridge.onStatus = (status) => ui.broadcast({ type: 'bridge', status });
bridge.onInterrupted = () => approvals.cancel('hermes');
hermes.onCancelled = () => bridge.pause();

approvals.onChange = (questions) => ui.showQuestions(questions);
panel.onCancelled = () => ui.broadcast({ type: 'cancelled', client: 'panel' });

function finishPanelRun() {
  approvals.cancel('panel');
  panel.release();
}

ui.onConnect = (send) => {
  send({ type: 'questions', questions: approvals.questions });
  send({ type: 'bridge', status: bridge.status });
};
ui.onAllClosed = () => {
  finishPanelRun();
  // Closing the window that shows a question is an answer too, and it means no.
  approvals.cancel('hermes');
};
ui.onMessage = async (message, reply) => {
  switch (message.type) {
    case 'use-tab':
      return forPanel(() => panel.useTab(message.tabId));
    case 'run-tool': {
      const result = await forPanel(() => panel.run(message.name, message.args));
      return reply({ type: 'tool-result', id: message.id, result });
    }
    case 'answer':
      return approvals.answer(message.questionId, message.answer);
    case 'finish':
      return finishPanelRun();
    case 'pause-hermes':
      return bridge.pause();
    case 'resume-hermes':
      return bridge.resume();
  }
};
