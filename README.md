# Hermes Browser Control

A Chrome extension that lets an AI model of your choice work in your browser: read pages, click,
type, and move between tabs. It runs with local models in **Ollama** and **LM Studio**, with any
OpenAI-compatible service, and with **Hermes Agent**, which can also control Chrome from its own
terminal or app.

![A shop page with the side panel beside it. The agent has put a fern in the basket and asks before buying it.](docs/images/overview.png)

<sub>Pictures show the real extension on a made-up shop, with a scripted demo model.</sub>

- **Your model, your computer.** With a local model, page content never leaves your machine. There
  is no account, no server of ours, and no tracking.
- **You decide where it may go.** It asks once for each site. It asks again before it submits,
  sends or deletes, unless you switch that off for a site.
- **Some things always ask:** buying, passwords and card details.
- **Real input.** Clicks and typing go through Chrome itself, so sites that ignore scripted events
  work as well.

## Install

You need Chrome 120 or newer. It is tested with Chrome 159 on Windows.

1. Download `hermes-browser-control-<version>-chrome.zip` from the
   [latest release](https://github.com/Relatora/hermes-browser-control/releases/latest) and unpack
   it somewhere it can stay.
2. Open `chrome://extensions` and switch on **Developer mode**, at the top right.
3. Choose **Load unpacked** and pick the unpacked folder.
4. Click the extension's icon in the toolbar to open the side panel. It may be under the puzzle
   piece, where you can pin it.

While the agent works, Chrome shows a bar that says the extension "started debugging this browser".
That is how it clicks and types. Cancelling the bar stops the agent.

## Connect a model

The panel looks for Ollama and LM Studio when you first open it, and lists the models that can use
tools. Everything else is in **Settings**.

| Service            | What to do                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------ |
| Ollama             | Have it running, with a model that supports tools, such as `qwen3:8b`. No CORS settings needed.        |
| LM Studio          | Start the server under **Developer** and load a model that supports tools.                             |
| Hermes Agent       | Set `API_SERVER_ENABLED=true` and an `API_SERVER_KEY` in its `.env`, and use the same key in Settings. |
| OpenAI, OpenRouter | Add your API key. Page content is sent to that service.                                                |
| Anything else      | Choose **Other** and enter its OpenAI-compatible address.                                              |

Small models make mistakes. Give one short tasks, and a context length of at least 16,000 tokens.

Hermes runs its own tools and does not hand them to the panel. To let it act on pages, connect the
bridge as well. Chatting with Hermes in the panel is built from its source code and has not been tried
against a running Hermes server yet. The bridge has.

## Let Hermes use your browser

A small program connects Hermes to Chrome, so you can ask for browser work in the Hermes terminal
or app. See the [setup guide](docs/hermes.md).

## What the agent may do

|                                    | Default               | Can you switch the question off? |
| ---------------------------------- | --------------------- | -------------------------------- |
| Read and use a site                | Asks once per session | Yes, per site                    |
| Submit a form, save                | Asks every time       | Yes, per site                    |
| Send, post, publish                | Asks every time       | Yes, per site                    |
| Delete, remove                     | Asks every time       | Yes, per site                    |
| Buy, pay                           | Asks every time       | No                               |
| Fill in passwords and card details | Asks every time       | No                               |

These rules are enforced by the extension, whatever the model or Hermes says.

**Know the limits.** The extension tells what a button does from its label, its form and the kind of
field. It can miss one that is labelled unusually, or in a language other than English. Text on a
page can also try to mislead a model. Keep the agent away from accounts where a wrong click would
hurt, and keep an eye on it.

## Known limits

- **Early release.** Its Chrome tests use a scripted model. It finds and lists real Ollama and LM Studio
  models, but no real model has completed a task in a recorded test yet. `npm run try-model` runs one.
- Tested in Chrome only. [Edge and Brave](https://github.com/Relatora/hermes-browser-control/issues/9) are next.
- It cannot see into [frames from other sites](https://github.com/Relatora/hermes-browser-control/issues/10), such as embedded payment forms.
- It does not upload or download files.
- The conversation is gone when you close the panel.

## Develop

```
npm install
npm run build        # builds into dist/
npm run check        # lint, types, unit tests and build
npm run test:e2e     # drives the built extension in real Chrome
npm run try-model -- ollama qwen3:8b
```

Load `dist/extension` as an unpacked extension. The [design](docs/design.md) explains how the parts
fit together and why.

## License

[MIT](LICENSE). This is an independent project, not affiliated with Nous Research, Ollama,
LM Studio or Google.
