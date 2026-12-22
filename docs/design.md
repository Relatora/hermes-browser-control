# Design

Status: accepted for v0.1.0 (2026-12-22)

## Goal

Let any capable model, including an 8B model running on a laptop, operate the browser you already
use, with you in control of where it may act and what it may finish without asking.

Two ways in, one set of browser tools:

1. **Side panel.** Chat in Chrome. The extension talks straight to the model server.
2. **Hermes bridge.** Hermes Agent, running in a terminal or its own app, drives Chrome through a
   local MCP server.

### Out of scope for v0.1.0

- Edge and Brave (planned for v0.2; nothing here is knowingly Chrome-only)
- Chrome Web Store listing
- Cross-origin iframes, file uploads and downloads
- Recording and replaying workflows

## Architecture

```
 side panel (chat UI + agent loop) ──────► Ollama / LM Studio / OpenAI-compatible / Hermes API
        │  tool calls
        ▼
 service worker ── permission gate ── browser controller ──► page (chrome.debugger + page agent)
        ▲
        │  WebSocket on 127.0.0.1, mutual token handshake
 bridge (Node, MCP over stdio) ◄──── Hermes Agent
```

| Unit          | Does                                                                   | Depends on                           |
| ------------- | ---------------------------------------------------------------------- | ------------------------------------ |
| `shared/`     | Tool schemas, message types, settings, site identity                   | nothing                              |
| `providers/`  | One streaming `chat()` contract per kind of model server               | `fetch`                              |
| `agent/`      | Turns a goal into model calls and tool calls; bounds and trims history | a provider and an `execute` function |
| `page/`       | Runs in the page: numbered snapshot, element lookup, hit testing       | the DOM                              |
| `background/` | Tab tracking, trusted input, permission gate, bridge client            | Chrome APIs                          |
| `sidepanel/`  | Chat, approvals, settings                                              | the above                            |
| `bridge/`     | MCP server for Hermes                                                  | Node                                 |

## Decisions

### The agent loop runs in the side panel, not the service worker

Chrome ends a service worker when a `fetch` takes more than 30 seconds to respond. A local model
reading a long page on a modest GPU regularly takes longer. The side panel is an ordinary page
with no such limit. It also gives a useful guarantee: closing the panel stops the agent.

### Input goes through `chrome.debugger`

Events dispatched by a content script are marked untrusted, and many editors, menus and payment
widgets ignore them. The DevTools protocol produces real input. The cost is a visible "started
debugging this browser" bar, which doubles as an honest signal that something is in control.
Cancelling that bar stops the agent.

### Pages are read as a numbered text outline

```
heading "Results"
[12] link "Wireless keyboard"
[13] button "Add to cart"
```

This is far smaller than HTML or a screenshot, works with models that cannot see, and leaves little
room for a wrong selector. Numbers stay attached to their element between reads. Each action
returns a fresh outline, which halves the number of model calls. Older outlines are dropped from
the history so that a small context window lasts. Screenshots are optional, for vision models.

### Permission is enforced in the extension

Hermes can run with its own approvals switched off, and a model can be talked into anything by the
page it is reading. So neither is trusted to ask. Every tool call, from either entrance, passes the
same gate in the service worker:

- **Site access.** Approved once per origin, for this session or permanently. An unapproved page
  is not read, including one reached by a redirect.
- **Consequential actions.** Submitting, sending and deleting ask each time, unless switched to
  automatic _for that site_. All three switches are off by default.
- **Always ask.** Purchases, passwords, one-time codes and card fields. These have no switch.

After you approve, the element is checked again. If it changed while the question was open, the
action is dropped. Classification relies on labels, form structure and field types. It is a safety
net and can be fooled by a page that mislabels its buttons.

### Local servers and the `Origin` header

Ollama answers a `POST` from a browser extension with 403 unless the user sets `OLLAMA_ORIGINS`.
A session rule removes the `Origin` header, only on requests made by this extension and only to
the configured model server, so it works with no setup.

### Hermes as a model in the side panel

The Hermes API server runs its own tools and does not hand tool calls to its client. In the panel
Hermes therefore answers chat directly, and reaches the page through the bridge when that is
connected. The panel says which of the two is active.

### Bridge security

- Listens on `127.0.0.1` only, and accepts browsers only from this extension's pinned ID.
- Both sides prove knowledge of a shared token with an HMAC challenge, so neither a web page nor
  another program holding the port can pose as the other. The token itself is never sent.
- Hermes may start several copies (gateway and terminal). The first owns the port. The others
  forward through it.

## Errors

Every failure is returned to the model as text it can act on ("element 12 is gone; read the page
again"), and to the user as a sentence with a fix ("Ollama isn't running. Start it, then retry").
The loop stops after a step limit or when the model repeats an identical call.

## Testing

- **Unit:** providers against recorded streams, the loop against a scripted model, page code
  against a DOM, the permission gate as pure functions.
- **End to end:** the built extension in real Chrome, a local test site and a scripted model
  server, including denial paths.
- **By hand:** a real local model before each release, with results in the release notes.
